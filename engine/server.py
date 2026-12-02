"""Line-delimited JSON IPC. Stdout is protocol only; requests run concurrently."""

from __future__ import annotations

import asyncio
import base64
import json
from pathlib import Path
import sys

from .agent import Agent
from .provider import ModelConfig, Provider, ProviderError
from .models import text_source, ensure_capacity
from .sources import MAX_BYTES, fetch_url, parse_file
from .workers import run_worker


class Server:
    def __init__(self):
        self.sources = {}
        self.history = []
        self.active: dict[str, asyncio.Task] = {}
        self.mutations = asyncio.Lock()
        self.review_id = None
        self.sequence = 0
        self.pending_review = None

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
                if params.get("resume") is True:
                    if not self.pending_review:
                        raise ValueError("没有可恢复的任务，请重新审查。")
                    agent, original_question = self.pending_review
                    agent.resume(
                        provider,
                        emit,
                        params.get("allow_related") is True,
                        question if question != original_question else "",
                    )
                    history_question = original_question + (
                        "\n补充：" + question
                        if question and question != original_question
                        else ""
                    )
                else:
                    agent = Agent(
                        self.sources,
                        provider,
                        emit,
                        allow_related=params.get("allow_related") is True,
                    )
                    original_question = history_question = question
                self.pending_review = None
                self.review_id = request_id
                try:
                    result = await agent.run(question, self.history)
                    self.history.append(
                        {
                            "user": history_question,
                            "result": result.get("review") or result.get("question"),
                        }
                    )
                    self.history = self.history[-6:]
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
                    raise
                finally:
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
            self.pending_review = None
            return {"cleared": True}
        if method == "remove_source":
            self.sources.pop(params["source_id"], None)
            self.history.clear()
            self.pending_review = None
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
                source = Source.model_validate(item)
                ensure_capacity(pending, source)
                pending[source.id] = source
            self.sources.update(pending)
            self.pending_review = None
            return data["sources"]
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
        self.pending_review = None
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
