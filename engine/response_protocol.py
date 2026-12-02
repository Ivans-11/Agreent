"""Translate Responses wire items while retaining opaque reasoning across tool turns."""

from .provider import ContextLengthError, context_error


def request_payload(config, messages, tools):
    items = []
    for message in messages:
        if "_response_output" in message:
            items.extend(message["_response_output"])
        elif message["role"] == "tool":
            items.append(
                {
                    "type": "function_call_output",
                    "call_id": message["tool_call_id"],
                    "output": message["content"],
                }
            )
        else:
            content = message.get("content") or ""
            if isinstance(content, list):
                content = [
                    {"type": "input_image", "image_url": part["image_url"]["url"]}
                    if part["type"] == "image_url"
                    else {"type": "input_text", "text": part["text"]}
                    for part in content
                ]
            items.append({"role": message["role"], "content": content})
    payload = {
        "model": config.model,
        "input": items,
        "tools": [
            {"type": "function", **t["function"], "strict": False} for t in tools
        ],
        "tool_choice": "auto",
        "max_output_tokens": config.max_tokens,
        "store": False,
        "stream": True,
        "include": ["reasoning.encrypted_content"],
    }
    if config.reasoning_effort:
        payload["reasoning"] = {"effort": config.reasoning_effort}
    return payload


def parse_response(data):
    if context_error(data):
        raise ContextLengthError("模型服务报告上下文超限。")
    if data.get("status") != "completed":
        raise ValueError(
            "模型响应未完成，未执行其中的工具；请提高输出上限或降低推理强度。"
        )
    output = data["output"]
    if not isinstance(output, list):
        raise ValueError("Responses output 格式无效。")
    calls, texts, retained = [], [], []
    for item in output:
        kind = item["type"]
        if kind not in {"reasoning", "message", "function_call"}:
            raise ValueError("模型返回了不支持的工具类型。")
        if item.get("status") in {"incomplete", "in_progress", "failed"}:
            raise ValueError("模型输出未完成，未执行其中的工具。")
        retained.append(item)
        if kind == "function_call":
            calls.append(
                {
                    "id": item["call_id"],
                    "type": "function",
                    "function": {"name": item["name"], "arguments": item["arguments"]},
                }
            )
        elif kind == "message":
            texts.extend(
                part["text"]
                for part in item["content"]
                if part["type"] == "output_text"
            )
    return {
        "role": "assistant",
        "content": "\n".join(texts),
        "tool_calls": calls,
        "_response_output": retained,
    }, data.get("usage") or {}
