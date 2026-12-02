"""Line-delimited JSON IPC. Stdout is protocol only; requests run concurrently."""

from __future__ import annotations

import asyncio
import base64
from copy import deepcopy
import json
from pathlib import Path
import sys
from uuid import uuid4

from .agent import Agent
from .provider import ModelConfig, Provider, ProviderError
from .models import text_source, ensure_capacity
from .sources import MAX_BYTES, fetch_url, parse_file
from .workers import run_worker


class Server:
    def __init__(self):
        self.sources = {}
        self.history = []
        self.conversation = []
        self.active: dict[str, asyncio.Task] = {}
        self.mutations = asyncio.Lock()
        self.review_id = None
        self.sequence = 0
        self.pending_review = None
        self.last_agent = None
        self.last_question = ""
        self.last_result = None
        self.runs = []

    async def send(self, value):
        sys.stdout.write(json.dumps(value, ensure_ascii=False) + "\n")
        sys.stdout.flush()

    async def event(self, request_id, event, data):
        self.sequence += 1
        await self.send(
            {
                "event": event,
                "request_id": request_id,
                "seq": self.sequence,
                "data": data,
            }
        )

    async def record(self, request_id, kind, **content):
        entry = deepcopy({"id": uuid4().hex, "kind": kind, **content})
        self.conversation.append(entry)
        await self.event(request_id, "conversation", entry)

    async def process(self, request):
        request_id = request["id"]
        method = request.get("method")
        params = request.get("params") or {}
        try:
            if method == "ping":
                result = {"version": "0.1.0", "platform": sys.platform}
            elif method == "list_windows":
                result = await run_worker(
                    "engine.window_worker",
                    "--window-operation",
                    {"list": True},
                    timeout=15,
                )
            elif method == "window_permissions":
                result = await run_worker(
                    "engine.window_worker",
                    "--window-operation",
                    {"permissions": True},
                    timeout=15,
                )
            elif method == "cancel":
                target = self.active.get(params.get("request_id"))
                if target and target is not asyncio.current_task():
                    target.cancel()
                result = {"cancelled": bool(target)}
            elif method in {"save_session", "load_session"}:
                if self.review_id or self.mutations.locked():
                    raise ValueError("请先停止或等待当前任务完成，再保存或导入会话。")
                from .session_archive import save_archive, load_archive
                from .session_state import snapshot, restore

                async with self.mutations:
                    if method == "save_session":
                        await asyncio.to_thread(
                            save_archive,
                            params["path"],
                            snapshot(self, params.get("view", {})),
                        )
                        result = {"saved": True}
                    else:
                        try:
                            state = await asyncio.to_thread(
                                load_archive, params["path"]
                            )
                            restored = restore(state, None)
                        except (KeyError, TypeError, AttributeError, IndexError) as exc:
                            raise ValueError(
                                "会话归档结构不完整，当前会话未更改。"
                            ) from exc
                        (
                            self.sources,
                            self.last_agent,
                            self.last_result,
                            self.history,
                            self.runs,
                            self.last_question,
                            view,
                            self.conversation,
                        ) = restored
                        self.pending_review = (
                            (self.last_agent, self.last_question)
                            if self.last_agent
                            else None
                        )
                        result = {
                            "sources": [s.model_dump() for s in self.sources.values()],
                            "documents": list(self.last_agent.documents.values())
                            if self.last_agent
                            else [],
                            "result": self.last_result,
                            "conversation": self.conversation,
                            "recoverable": bool(self.pending_review),
                            "view": view,
                            "tokens": self.last_agent.tokens if self.last_agent else 0,
                            "resume_model": self.last_agent.provider.config.model
                            if self.last_agent
                            else "",
                        }
            elif method == "review":
                if self.review_id or self.mutations.locked():
                    raise ValueError("已有任务正在处理，请先停止或等待完成。")
                if not self.sources:
                    raise ValueError("请先提交协议材料。")
                if params.get("consent") is not True:
                    raise ValueError("请先确认将材料发送给配置的模型服务。")
                question = params.get("question", "")
                if not isinstance(question, str) or len(question) > 6000:
                    raise ValueError("问题不能超过 6000 字。")
                config = ModelConfig.model_validate(params.get("config", {}))
                provider = Provider(config)
                emit = lambda event, data: self.event(request_id, event, data)
                continuation = self.pending_review or (
                    (self.last_agent, self.last_question) if self.last_agent else None
                )
                restart = params.get("restart") is True
                if continuation and not restart:
                    agent, original_question = continuation
                    agent.resume(
                        provider,
                        emit,
                        params.get("allow_related") is True,
                        question
                        if not self.pending_review or question != original_question
                        else "",
                    )
                    original_question = history_question = question or original_question
                else:
                    if params.get("resume") is True and not restart:
                        raise ValueError("没有可恢复的任务，请重新审查。")
                    agent = Agent(
                        self.sources,
                        provider,
                        emit,
                        allow_related=params.get("allow_related") is True,
                    )
                    original_question = history_question = question
                self.pending_review = None
                self.last_agent, self.last_question = agent, original_question
                self.last_result = None
                self.review_id = request_id
                try:
                    await self.record(
                        request_id,
                        "user",
                        text=question or (
                            "重新审查已提交的材料" if restart else
                            "继续审查" if continuation else "审查已提交的材料"
                        ),
                    )
                    result = await agent.run(question, self.history)
                    self.last_result = result
                    self.history.append(
                        {
                            "user": history_question,
                            "result": result.get("review") or result.get("question"),
                        }
                    )
                    await self.record(request_id, "assistant", result=result)
                except BaseException:
                    if agent.messages:
                        self.pending_review = (agent, original_question)
                        await emit(
                            "review_paused",
                            {
                                "documents": list(agent.documents.values()),
                                "tokens": agent.tokens,
                            },
                        )
                    await self.record(
                        request_id, "notice", text="本轮未完成，可继续处理；此前的输入与结果已保留。"
                    )
                    raise
                finally:
                    from .session_state import checkpoint

                    if agent.messages:
                        self.runs.append(
                            {
                                "question": history_question,
                                "result": self.last_result,
                                "checkpoint": checkpoint(agent),
                            }
                        )
                    self.review_id = None
            elif method in {
                "add_text",
                "add_file",
                "add_image",
                "add_url",
                "add_window",
                "add_pdf_pages",
                "remove_source",
                "clear",
            }:
                if self.review_id:
                    raise ValueError("请先停止当前审查，再修改材料。")
                async with self.mutations:
                    result = await self.mutate(method, params)
                    if method.startswith("add_"):
                        materials = result if isinstance(result, list) else [result]
                        await self.record(
                            request_id,
                            "materials",
                            materials=[
                                {key: source[key] for key in ("id", "title", "kind", "origin")}
                                for source in materials
                            ],
                        )
            else:
                raise ValueError("未知请求方法。")
            await self.send({"id": request_id, "result": result})
        except asyncio.CancelledError:
            await self.send(
                {
                    "id": request_id,
                    "error": {
                        "code": "cancelled",
                        "message": "任务已停止，已提交材料仍保留。",
                    },
                }
            )
        except TimeoutError:
            await self.send(
                {
                    "id": request_id,
                    "error": {
                        "code": "timeout",
                        "message": "读取工具响应超时，请重试或换一种方式提交材料。",
                    },
                }
            )
        except (ValueError, ProviderError) as exc:
            # Avoid ValidationError echoing inputs such as API credentials.
            from pydantic import ValidationError

            message = (
                "参数格式不正确，请检查模型配置与输入。"
                if isinstance(exc, ValidationError)
                else str(exc)[:1200]
            )
            await self.send(
                {
                    "id": request_id,
                    "error": {"code": "request_failed", "message": message},
                }
            )
        except Exception:
            await self.send(
                {
                    "id": request_id,
                    "error": {
                        "code": "internal",
                        "message": "读取或处理失败。请检查文件是否损坏、网络是否可用，或换一种方式提交。",
                    },
                }
            )
        finally:
            self.active.pop(request_id, None)

    async def mutate(self, method, params):
        if method == "clear":
            self.sources.clear()
            self.history.clear()
            self.conversation.clear()
            self.pending_review = None
            self.last_agent, self.last_result, self.last_question = None, None, ""
            self.runs.clear()
            return {"cleared": True}
        if method == "remove_source":
            source_id = params["source_id"]
            used = self.last_agent.read if self.last_agent else set()
            used = set(used) | {
                tuple(item) for run in self.runs for item in run["checkpoint"]["read"]
            }
            if any(item[0] == source_id for item in used):
                raise ValueError(
                    "该材料已被审查使用，需保留以核对正文和历史引用。可新建会话后提交需要的材料。"
                )
            self.sources.pop(params["source_id"], None)
            return {"removed": True}
        if method == "add_pdf_pages":
            if (
                not isinstance(params.get("pages"), list)
                or not 1 <= len(params["pages"]) <= 5
            ):
                raise ValueError("每次可提交 1–5 页。")
            data = await run_worker("engine.pdf_worker", "--pdf-pages", params)
            from .models import Source

            pending = dict(self.sources)
            for item in data["sources"]:
                source = Source.model_validate(
                    {**item, "original": data.get("original")}
                )
                ensure_capacity(pending, source)
                pending[source.id] = source
            self.sources.update(pending)
            return [self.sources[item["id"]].model_dump() for item in data["sources"]]
        if method == "add_text":
            source = text_source(
                params.get("text", ""), params.get("title") or "粘贴的协议"
            )
        elif method == "add_url":
            source = await fetch_url(params["url"])
        elif method == "add_window":
            from .window_tools import bind_window

            source = await bind_window(
                params["window_id"],
                params["title"],
                params.get("allow_scroll") is True,
                params.get("allow_interact") is True,
                params.get("allow_capture") is True,
                params.get("allow_follow") is True,
            )
        elif method == "add_file":
            path = Path(params["path"])
            if not path.is_file() or path.stat().st_size > MAX_BYTES:
                raise ValueError("文件不存在或超过 20 MB。")
            # Parsing occurs in a disposable process; cancellation kills CPU-bound parsers too.
            data = await run_worker(
                "engine.parse_worker", "--parse-file", {"path": str(path)}
            )
            from .models import Source

            source = Source.model_validate(data)
        else:
            encoded = params.get("data", "")
            if len(encoded) > MAX_BYTES * 1.4:
                raise ValueError("图片超过大小上限。")
            data = base64.b64decode(encoded, validate=True)
            source = await asyncio.to_thread(
                parse_file, data, params.get("name", "窗口截图.png")
            )
        ensure_capacity(self.sources, source)
        self.sources[source.id] = source
        return source.model_dump()

    async def serve(self):
        sys.stdout.reconfigure(encoding="utf-8")
        await self.send({"event": "ready", "data": {"version": "0.1.0"}})
        while line := await asyncio.to_thread(sys.stdin.buffer.readline):
            if len(line) > 30 * 1024 * 1024:
                continue
            try:
                request = json.loads(line)
                request_id = request.get("id")
                if not isinstance(request_id, str) or request_id in self.active:
                    continue
                self.active[request_id] = asyncio.create_task(self.process(request))
            except (ValueError, AttributeError):
                await self.send(
                    {"error": {"code": "invalid_json", "message": "无效的 IPC 请求"}}
                )
        tasks = list(self.active.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
