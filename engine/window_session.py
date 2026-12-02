"""Per-review observations, separate from immutable source evidence."""

import time
from uuid import uuid4

from .models import ensure_capacity
from .window_policy import check_action
from . import window_tools

WINDOW_TOOLS = {"read_window", "scroll_window", "observe_window", "interact_window"}


class WindowSession:
    def __init__(self, sources, emit, read):
        self.sources, self.emit, self.read = sources, emit, read
        self.observations = {}

    async def execute(self, name, args):
        source = self.sources[args["source_id"]]
        if not source.window_target:
            raise ValueError("只能操作用户已经选择并绑定的窗口。")
        target = source.window_target
        key = (target["pid"], target["handle"])
        previous = self.observations.get(key)
        screenshot = args.get("screenshot", False)
        if name in {"read_window", "scroll_window"} and previous:
            screenshot = previous["screenshot"]
        if type(screenshot) is not bool:
            raise ValueError("screenshot 必须为布尔值。")
        options = {}
        if name == "interact_window":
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
            if not control or action not in control["actions"]:
                raise ValueError("该控件不在已观察的可操作列表中。")
            options = {
                "action": action,
                "element_id": control["id"],
                "expected": record["fingerprint"],
            }
            screenshot = record["screenshot"]
            description = f"正在对《{source.title}》执行 {action}：{control['label'] or '滚动区域'}"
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
        await self.emit("progress", {"message": description})
        result = await window_tools.window_operation(
            target, screenshot=screenshot, **options
        )
        if result.get("read_error"):
            return {
                "acted": True,
                "error": result["read_error"],
                "next": "observe_window",
            }, None
        snapshot = window_tools.window_source(result)
        snapshot.window_target = {**target, **result["binding"]}
        existing = next(
            (
                s
                for s in self.sources.values()
                if s.kind == "window"
                and s.sha256 == snapshot.sha256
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
            "observation_id": observation_id,
            "controls": controls,
            "window_bounds": result.get("bounds"),
            "note": "控件坐标是屏幕逻辑坐标，仅供定位说明；点击使用控件编号。新正文须 read_source 后引用，文字未变不代表协议完整。",
        }
        if result.get("image_error"):
            value["image_error"] = result["image_error"]
        if snapshot.image and screenshot:
            self.read.add((snapshot.id, "image"))
            value["image_reference"] = {
                "block_id": "image",
                "quote": "",
                "warning": "图像文字未经逐字校验",
            }
            return value, (snapshot.id, snapshot.image)
        return value, None
