from __future__ import annotations

import asyncio
import json
from urllib.parse import urlsplit
import httpx
from pydantic import BaseModel, Field


class ModelConfig(BaseModel):
    base_url: str = Field(min_length=1, max_length=2000)
    model: str = Field(min_length=1, max_length=200)
    api_key: str = Field(default="", max_length=2000)
    max_tokens: int = Field(default=4000, ge=512, le=8000)
    token_budget: int = Field(default=60000, ge=8000, le=200000)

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
        return self.base_url.rstrip("/") + "/chat/completions"


class ProviderError(Exception):
    pass


def context_size(messages):
    # Base64 bytes are transport, not text context. Reserve a conservative image allowance.
    size = 0
    for message in messages:
        content = message.get("content")
        if isinstance(content, list):
            size += sum(
                8000 if item.get("type") == "image_url" else len(item.get("text", ""))
                for item in content
            )
        else:
            size += len(json.dumps(message, ensure_ascii=False))
    return size


class Provider:
    def __init__(self, config: ModelConfig):
        self.config = config
        self.endpoint = config.endpoint()

    async def complete(self, messages, tools):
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
                    response = await client.post(
                        self.endpoint,
                        headers=headers,
                        json={
                            "model": self.config.model,
                            "messages": messages,
                            "tools": tools,
                            "tool_choice": "auto",
                            "max_tokens": self.config.max_tokens,
                        },
                    )
                except httpx.TimeoutException:
                    raise ProviderError(
                        "模型请求超时。已停止本次任务，可稍后重试。"
                    ) from None
                except httpx.HTTPError:
                    raise ProviderError(
                        "无法连接模型服务，请检查 API 地址、网络与证书。"
                    ) from None
                if response.status_code in (429, 502, 503) and attempt == 0:
                    await asyncio.sleep(1)
                    continue
                if response.status_code != 200:
                    messages_by_code = {
                        401: "密钥无效或已过期",
                        403: "没有模型访问权限",
                        404: "API 路径或模型不存在",
                        429: "请求限流或额度不足",
                    }
                    raise ProviderError(
                        f"模型服务 HTTP {response.status_code}：{messages_by_code.get(response.status_code, '请求失败，请检查模型配置')}。"
                    )
                try:
                    data = response.json()
                    message = data["choices"][0]["message"]
                    if not isinstance(message, dict):
                        raise ValueError()
                    # Do not forward provider-specific reasoning or private fields back to the API.
                    clean = {
                        k: message[k]
                        for k in ("role", "content", "tool_calls")
                        if k in message
                    }
                    clean["role"] = "assistant"
                    return clean, data.get("usage") or {}
                except (ValueError, KeyError, IndexError, TypeError):
                    raise ProviderError(
                        "模型服务返回格式不兼容 Chat Completions。"
                    ) from None
