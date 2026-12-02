"""Per-review observations, separate from immutable source evidence."""

import time
from uuid import uuid4

from .models import ensure_capacity
from .window_policy import check_action
from . import window_tools
from .workers import run_worker
from .window_visual import image_size
from .window_reading import text_evidence, read_window_page

WINDOW_TOOLS = {
    "read_window",
    "scroll_window",
    "observe_window",
    "interact_window",
    "visual_window",
    "follow_window",
    "read_window_page",
}


class WindowSession:
    def __init__(self, sources, emit, read):
        self.sources, self.emit, self.read = sources, emit, read
        self.observations = {}
        self.navigation = {}

    def reset(self):
        self.observations.clear()
        self.navigation.clear()

    async def destinations(self, key, target, result=None):
        record = self.navigation.get(key)
        if not target.get("allow_follow") or not record:
            return []
        if time.monotonic() - record["time"] > 120:
            self.navigation.pop(key, None)
            return []
        found = await run_worker(
            "engine.window_worker",
            "--window-operation",
            {
                "discover_navigation": True,
                "target": target,
                "baseline": record["baseline"],
            },
            timeout=10,
        )
        existing = record["candidates"]
        record["candidates"] = {
            next(
                (cid for cid, old in existing.items() if old == binding), uuid4().hex
            ): binding
            for binding in found["candidates"]
        }
        return [
            {"candidate_id": cid, "title": binding["title"]}
            for cid, binding in record["candidates"].items()
        ]

    async def follow(self, key, target, args):
        record = self.navigation.get(key)
        candidate = record and record["candidates"].get(args.get("candidate_id"))
        if not candidate or not target.get("allow_follow"):
            raise ValueError("只能接续已授权点击后发现的协议窗口，请先重新观察原窗口。")
        # Refresh metadata before reading: never trust a recycled handle or a stale browser tab.
        await self.destinations(key, target)
        if candidate not in self.navigation.get(key, {}).get("candidates", {}).values():
            raise ValueError("协议目标窗口已变化或不在前台，请重新观察原窗口。")
        return {**target, **candidate}

    async def execute(self, name, args):
        source = self.sources[args["source_id"]]
        if not source.window_target:
            raise ValueError("只能操作用户已经选择并绑定的窗口。")
        if name == "read_window_page":
            return await read_window_page(source, self.sources, self.emit)
        target = source.window_target
        key = (target["pid"], target["handle"])
        previous = self.observations.get(key)
        screenshot = args.get("screenshot", False)
        if name in {"read_window", "scroll_window"} and previous:
            screenshot = previous["screenshot"]
        if type(screenshot) is not bool:
            raise ValueError("screenshot 必须为布尔值。")
        options = {}
        if name == "follow_window":
            origin_key = key
            target = await self.follow(key, target, args)
            key = (target["pid"], target["handle"])
            previous = self.observations.get(key)
            options = {"expected_title": target["title"]}
            description = f"正在接续读取《{target['title']}》协议窗口"
        elif name in {"interact_window", "visual_window"}:
            record = self.observations.get(key)
            if (
                not record
                or args.get("observation_id") != record["id"]
                or time.monotonic() - record["time"] > 120
            ):
                raise ValueError("观察记录已过期，请先 observe_window。")
            action = args.get("action")
            check_action(target, action)
            control = next(
                (c for c in record["controls"] if c["id"] == args.get("element_id")),
                None,
            )
            if name == "visual_window":
                image = self.sources[record["source_id"]].image
                if not record["screenshot"] or not image:
                    raise ValueError("请先取得最新窗口截图，再按截图定位。")
                options = {
                    "visual": {k: args[k] for k in ("x", "y", "label", "action")},
                    "expected_image": image,
                    "expected": record["fingerprint"],
                }
                label = args["label"]
            else:
                if not control or action not in control["actions"]:
                    raise ValueError("该控件不在已观察的可操作列表中。")
                options = {
                    "action": action,
                    "element_id": control["id"],
                    "expected": record["fingerprint"],
                }
                label = control["label"] or "滚动区域"
            screenshot = record["screenshot"]
            description = f"正在对《{source.title}》执行 {action}：{label}"
        elif name == "scroll_window":
            check_action(target, "scroll_down")
            options = {"scroll": True}
            description = f"正在向下滚动《{source.title}》的协议区域"
        else:
            description = f"正在观察《{source.title}》窗口"
        if screenshot and target.get("allow_capture") is not True:
            raise ValueError("用户未允许继续截图，请使用文字与控件方式观察。")
        if options:
            # Consume the observation even if the post-action read fails; never replay it.
            self.observations.pop(key, None)
        if (
            options.get("action") == "click"
            or options.get("visual", {}).get("action") == "click"
        ) and target.get("allow_follow"):
            listed = await run_worker(
                "engine.window_worker", "--window-operation", {"list": True}, timeout=10
            )
            self.navigation[key] = {
                "baseline": {x["id"]: x["name"] for x in listed["windows"]},
                "time": time.monotonic(),
                "candidates": {},
            }
        await self.emit("progress", {"message": description})
        try:
            result = await window_tools.window_operation(
                target,
                screenshot=screenshot,
                focus_window=name == "observe_window" and key not in self.navigation,
                **options,
            )
        except ValueError:
            # The originating dialog may have closed after opening a browser.
            candidates = await self.destinations(key, target)
            if name == "observe_window" and candidates:
                return {
                    "window_candidates": candidates,
                    "note": "原窗口不可读取，可用 follow_window 接续协议窗口。",
                }, None
            raise
        try:
            candidates = await self.destinations(key, target, result)
        except (ValueError, TimeoutError):
            candidates = []  # Discovery failure must not hide an already performed action.
        if result.get("read_error"):
            return {
                "acted": True,
                "error": result["read_error"],
                "next": "observe_window",
                "window_candidates": candidates,
            }, None
        snapshot = window_tools.window_source(result)
        snapshot.window_target = {**target, **result["binding"]}
        previous_source = self.sources.get(previous["source_id"]) if previous else None
        existing = next(
            (
                s
                for s in self.sources.values()
                if s.kind == "window"
                and s.sha256 == snapshot.sha256
                and s.origin == snapshot.origin
                and s.window_target == snapshot.window_target
            ),
            None,
        )
        if existing:
            snapshot = existing
        else:
            ensure_capacity(self.sources, snapshot)
            self.sources[snapshot.id] = snapshot
            await self.emit("source", snapshot.model_dump())
        reading = text_evidence(snapshot, self.sources, self.read, previous_source)
        if name == "follow_window":
            self.navigation.pop(origin_key, None)
        observation_id = uuid4().hex
        controls = []
        for c in result.get("controls", []):
            actions = [
                a
                for a in c["actions"]
                if (a.startswith("scroll_") and target.get("allow_scroll"))
                or (not a.startswith("scroll_") and target.get("allow_interact"))
            ]
            if actions:
                controls.append({**c, "actions": actions})
        self.observations[key] = {
            "id": observation_id,
            "source_id": snapshot.id,
            "time": time.monotonic(),
            "controls": controls,
            "fingerprint": result.get("fingerprint"),
            "screenshot": screenshot,
        }
        value = {
            "source": snapshot.overview(),
            "unchanged": bool(previous and previous["source_id"] == snapshot.id),
            "text": reading,
            "image_changed": (
                snapshot.image != previous_source.image
                if screenshot and previous_source
                else None
            ),
            "text_truncated": bool(result.get("text_limited", result.get("limited"))),
            "page_url": snapshot.origin,
            "observation_id": observation_id,
            "controls": controls,
            "window_bounds": result.get("bounds"),
            "window_candidates": candidates,
            "note": "先利用 text 指向的已有正文；page_url 非空可用 read_window_page 取得网页及链接。文字足够时无需继续截图或翻页。需操作时优先控件；截图坐标见 screenshot_size。协议新窗口用候选 follow_window；尚未出现时再次观察，不重复点击。",
        }
        if result.get("image_error"):
            value["image_error"] = result["image_error"]
        if snapshot.image and screenshot:
            value["screenshot_size"] = image_size(snapshot.image)
            self.read.add((snapshot.id, "image"))
            value["image_reference"] = {
                "block_id": "image",
                "quote": "",
                "warning": "图像文字未经逐字校验",
            }
            return value, (snapshot.id, snapshot.image)
        return value, None
