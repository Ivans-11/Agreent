from __future__ import annotations

import asyncio
import json
from urllib.parse import urlsplit
from typing import Literal
import httpx
from pydantic import BaseModel, Field, model_validator


class ModelConfig(BaseModel):
    base_url: str = Field(min_length=1, max_length=2000)
    model: str = Field(min_length=1, max_length=200)
    api_key: str = Field(default="", max_length=2000)
    wire_api: Literal["chat", "responses"] = "chat"
    reasoning_effort: Literal["", "low", "medium", "high"] = ""
    max_tokens: int = Field(default=4000, ge=512, le=8000)
    token_budget: int = Field(default=0, ge=0, le=200000)
    context_window: int = Field(default=128000, ge=8192)

    @model_validator(mode="after")
    def check_context(self):
        if self.context_window <= self.max_tokens:
            raise ValueError("上下文容量须大于单次输出上限。")
        return self

    def endpoint(self):
        p = urlsplit(self.base_url)
        if not p.hostname or p.username or p.password or p.query or p.fragment:
            raise ValueError(
                "模型地址必须是完整的 API 基础地址，不含凭据、查询参数或片段。"
            )
        if p.scheme != "https" and not (
            p.scheme == "http" and p.hostname in {"localhost", "127.0.0.1", "::1"}
        ):
            raise ValueError("远程模型服务必须使用 HTTPS；本机服务可使用 HTTP。")
        path = "/responses" if self.wire_api == "responses" else "/chat/completions"
        return self.base_url.rstrip("/") + path


class ProviderError(Exception):
    pass


class ContextLengthError(ProviderError):
    pass


def context_error(data):
    if not isinstance(data, dict):
        return False
    response = data.get("response")
    error = (
        data.get("error")
        or (response.get("error") if isinstance(response, dict) else None)
        or data
    )
    if not isinstance(error, dict):
        return False
    code = str(error.get("code", "")).lower()
    message = str(error.get("message", "")).lower()
    return code in {
        "context_length_exceeded",
        "context_window_exceeded",
        "max_context_length",
    } or (
        ("context length" in message or "context window" in message)
        and any(word in message for word in ("exceed", "maximum", "too long", "limit"))
    )


class Provider:
    def __init__(self, config: ModelConfig):
        self.config = config
        self.endpoint = config.endpoint()

    async def complete(self, messages, tools):
        from .model_stream import read_stream
        from .response_protocol import request_payload, parse_response

        payload = (
            request_payload(self.config, messages, tools)
            if self.config.wire_api == "responses"
            else {
                "model": self.config.model,
                "messages": messages,
                "tools": tools,
                "tool_choice": "auto",
                "max_tokens": self.config.max_tokens,
                "stream": True,
                "stream_options": {"include_usage": True},
            }
        )
        if self.config.wire_api == "chat" and self.config.reasoning_effort:
            payload["reasoning_effort"] = self.config.reasoning_effort
        headers = (
            {"Authorization": f"Bearer {self.config.api_key}"}
            if self.config.api_key
            else {}
        )
        async with httpx.AsyncClient(
            timeout=60, follow_redirects=False, trust_env=False
        ) as client:
            for attempt in range(2):
                try:
                    async with client.stream(
                        "POST", self.endpoint, headers=headers, json=payload
                    ) as response:
                        if response.status_code in (429, 502, 503) and attempt == 0:
                            await asyncio.sleep(1)
                            continue
                        if response.status_code != 200:
                            if response.status_code in {400, 413, 422}:
                                error_body = bytearray()
                                async for chunk in response.aiter_bytes():
                                    error_body.extend(chunk[: 8192 - len(error_body)])
                                    if len(error_body) >= 8192:
                                        break
                                try:
                                    error_data = json.loads(error_body)
                                except ValueError:
                                    error_data = {}
                                if context_error(error_data):
                                    raise ContextLengthError("模型服务报告上下文超限。")
                            messages_by_code = {
                                400: "请求参数不被服务接受，请检查接口类型、模型名称和推理强度",
                                401: "密钥无效或已过期",
                                403: "没有模型访问权限",
                                404: "API 路径或模型不存在",
                                429: "请求限流或额度不足",
                            }
                            raise ProviderError(
                                f"模型服务 HTTP {response.status_code}：{messages_by_code.get(response.status_code, '请求失败，请检查模型配置')}。"
                            )
                        if "text/event-stream" in response.headers.get(
                            "content-type", ""
                        ):
                            return await read_stream(response, self.config.wire_api)
                        # Some compatible servers ignore stream=true and return JSON.
                        body = bytearray()
                        async for chunk in response.aiter_bytes():
                            body.extend(chunk)
                            if len(body) > 8_000_000:
                                raise ValueError("模型响应超过大小上限。")
                        data = json.loads(body)
                        if self.config.wire_api == "responses":
                            return parse_response(data)
                        choice = data["choices"][0]
                        if choice.get("finish_reason") not in {
                            None,
                            "stop",
                            "tool_calls",
                        }:
                            raise ValueError("模型输出未完成，请调整输出上限。")
                        message = choice["message"]
                        clean = {
                            k: message[k]
                            for k in ("role", "content", "tool_calls")
                            if k in message
                        }
                        clean["role"] = "assistant"
                        return clean, data.get("usage") or {}
                except httpx.TimeoutException:
                    raise ProviderError(
                        "模型请求超时。已停止本次任务，可稍后重试。"
                    ) from None
                except httpx.HTTPError:
                    raise ProviderError(
                        "无法连接模型服务，请检查 API 地址、网络与证书。"
                    ) from None
                except (KeyError, IndexError, TypeError, json.JSONDecodeError):
                    raise ProviderError(
                        "模型服务返回格式不兼容，请检查接口类型。"
                    ) from None
                except ValueError as exc:
                    raise ProviderError(str(exc)) from None
