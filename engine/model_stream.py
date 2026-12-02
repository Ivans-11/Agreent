"""Bounded SSE reader. Never return partial tool arguments after a broken stream."""

import json
from .provider import ContextLengthError, context_error


async def events(response):
    size, lines = 0, []
    async for line in response.aiter_lines():
        size += len(line)
        if size > 8_000_000:
            raise ValueError("模型响应超过大小上限。")
        if not line:
            if lines:
                value = "\n".join(lines)
                lines = []
                if value == "[DONE]":
                    return
                yield json.loads(value)
        elif line.startswith("data:"):
            lines.append(line[5:].lstrip())
    if lines:
        value = "\n".join(lines)
        if value != "[DONE]":
            yield json.loads(value)


async def read_stream(response, wire_api):
    calls, texts, usage = {}, [], {}
    finished = False
    async for event in events(response):
        if event.get("error") or event.get("type") in {"error", "response.failed"}:
            if context_error(event):
                raise ContextLengthError("模型服务报告上下文超限。")
            raise ValueError("模型在生成过程中返回错误，未执行本次工具调用。")
        if wire_api == "responses":
            if event.get("type") in {"response.completed", "response.incomplete"}:
                from .response_protocol import parse_response

                return parse_response(event["response"])
            continue
        if event.get("usage"):
            usage = event["usage"]
        for choice in event.get("choices", []):
            if choice.get("index", 0) != 0:
                continue
            reason = choice.get("finish_reason")
            if reason:
                if reason not in {"stop", "tool_calls"}:
                    raise ValueError(
                        "模型输出被截断或拦截，未执行本次工具；请调整输出上限。"
                    )
                finished = True
            delta = choice.get("delta") or {}
            if delta.get("content"):
                texts.append(delta["content"])
            for part in delta.get("tool_calls", []):
                index = part["index"]
                if not isinstance(index, int) or not 0 <= index < 36:
                    raise ValueError("模型工具调用索引无效。")
                call = calls.setdefault(
                    index,
                    {
                        "id": "",
                        "type": "function",
                        "function": {"name": "", "arguments": ""},
                    },
                )
                call["id"] += part.get("id") or ""
                for key in ("name", "arguments"):
                    call["function"][key] += (part.get("function") or {}).get(key) or ""
    if not finished:
        raise ValueError("模型流式响应中断，未执行未完成的工具调用。")
    result = [calls[index] for index in sorted(calls)]
    if any(not call["id"] or not call["function"]["name"] for call in result):
        raise ValueError("模型工具调用缺少标识或名称。")
    return {"role": "assistant", "content": "".join(texts), "tool_calls": result}, usage
