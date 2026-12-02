import json

import httpx
import pytest

from engine.agent import Agent
from engine.models import text_source
from engine.provider import ModelConfig, Provider, ProviderError
from engine.response_protocol import request_payload


def event(value):
    return "data: " + json.dumps(value, ensure_ascii=False) + "\n\n"


def transport(monkeypatch, handler):
    client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kwargs: client(transport=httpx.MockTransport(handler), **kwargs),
    )


async def test_chat_stream_reassembles_parallel_calls_and_usage(monkeypatch):
    def serve(request):
        payload = json.loads(request.content)
        assert payload["stream"] and payload["stream_options"]["include_usage"]

        def chunk(calls, finish=None):
            return event(
                {
                    "choices": [
                        {
                            "index": 0,
                            "delta": {"tool_calls": calls},
                            "finish_reason": finish,
                        }
                    ]
                }
            )

        body = chunk(
            [
                {
                    "index": 1,
                    "id": "call-b",
                    "function": {"name": "read_source", "arguments": '{"source_'},
                },
                {
                    "index": 0,
                    "id": "call-a",
                    "function": {"name": "observe_window", "arguments": "{}"},
                },
            ]
        ) + chunk([{"index": 1, "function": {"arguments": 'id":"s"}'}}], "tool_calls")
        body += (
            event({"choices": [], "usage": {"total_tokens": 25}}) + "data: [DONE]\n\n"
        )
        return httpx.Response(
            200, headers={"content-type": "text/event-stream"}, text=body
        )

    transport(monkeypatch, serve)
    reply, usage = await Provider(
        ModelConfig(base_url="http://localhost/v1", model="test")
    ).complete([], [])
    assert [c["id"] for c in reply["tool_calls"]] == ["call-a", "call-b"]
    assert json.loads(reply["tool_calls"][1]["function"]["arguments"]) == {
        "source_id": "s"
    }
    assert usage["total_tokens"] == 25


@pytest.mark.parametrize(
    "wire,body",
    [
        (
            "chat",
            event(
                {
                    "choices": [
                        {
                            "delta": {
                                "tool_calls": [
                                    {
                                        "index": 0,
                                        "id": "a",
                                        "function": {
                                            "name": "interact_window",
                                            "arguments": "{}",
                                        },
                                    }
                                ]
                            }
                        }
                    ]
                }
            ),
        ),
        ("chat", event({"choices": [{"delta": {}, "finish_reason": "length"}]})),
        (
            "responses",
            event(
                {
                    "type": "response.output_item.done",
                    "item": {"type": "function_call", "name": "interact_window"},
                }
            ),
        ),
        (
            "responses",
            event(
                {
                    "type": "response.incomplete",
                    "response": {"status": "incomplete", "output": []},
                }
            ),
        ),
    ],
)
async def test_incomplete_stream_never_returns_executable_tools(
    monkeypatch, wire, body
):
    transport(
        monkeypatch,
        lambda _: httpx.Response(
            200, headers={"content-type": "text/event-stream"}, text=body
        ),
    )
    with pytest.raises(ProviderError):
        await Provider(
            ModelConfig(base_url="http://localhost/v1", model="test", wire_api=wire)
        ).complete([], [])


async def test_responses_real_agent_retains_reasoning_and_tool_outputs(monkeypatch):
    source = text_source("取消自动续费后，剩余会员期限继续有效。", "测试协议")
    requests = []
    reasoning = {
        "type": "reasoning",
        "id": "rs_1",
        "summary": [],
        "encrypted_content": "opaque-test-value",
    }

    def serve(request):
        payload = json.loads(request.content)
        requests.append(payload)
        assert request.url.path == "/v1/responses"
        assert payload["store"] is False and payload["stream"] is True
        assert payload["reasoning"] == {"effort": "high"}
        assert all(
            t["type"] == "function" and t["strict"] is False and "function" not in t
            for t in payload["tools"]
        )
        if len(requests) == 1:
            name, args = "read_source", {"source_id": source.id, "start": 0, "count": 1}
        elif len(requests) == 2:
            name, args = "organize_document", {
                "document_id": "terms", "title": "测试协议",
                "passages": [{"source_id": source.id, "start_block": "b1"}],
            }
        else:
            assert reasoning in payload["input"]
            out = next(
                i for i in payload["input"] if i.get("type") == "function_call_output"
            )
            assert out["call_id"] == "call-1" and source.blocks[0].text in out["output"]
            name, args = (
                "submit_review",
                {
                    "summary": "剩余期限有效。",
                    "findings": [
                        {
                            "category": "付费与退出",
                            "level": "一般说明",
                            "title": "剩余期限",
                            "explanation": "取消后仍有效。",
                            "conditions": "期限未结束。",
                            "suggestion": "按需取消。",
                            "citations": [
                                {
                                    "source_id": source.id,
                                    "block_id": "b1",
                                    "quote": source.blocks[0].text,
                                }
                            ],
                        }
                    ],
                    "uncertainties": [],
                },
            )
        output = [
            reasoning,
            {
                "type": "function_call",
                "id": f"fc_{len(requests)}",
                "call_id": f"call-{len(requests)}",
                "name": name,
                "arguments": json.dumps(args),
                "status": "completed",
            },
        ]
        body = event(
            {
                "type": "response.completed",
                "response": {
                    "status": "completed",
                    "output": output,
                    "usage": {"total_tokens": 50},
                },
            }
        )
        return httpx.Response(
            200, headers={"content-type": "text/event-stream"}, text=body
        )

    transport(monkeypatch, serve)

    async def emit(*args):
        pass

    config = ModelConfig(
        base_url="http://localhost/v1",
        model="test",
        wire_api="responses",
        reasoning_effort="high",
    )
    result = await Agent({source.id: source}, Provider(config), emit).run(
        "取消后还能用吗？", []
    )
    assert result["status"] == "completed" and result["tokens"] == 150
    assert len(requests) == 3


def test_responses_images_and_default_backwards_compatibility():
    config = ModelConfig(base_url="http://localhost/v1", model="test")
    assert config.wire_api == "chat" and config.endpoint().endswith("/chat/completions")
    payload = request_payload(
        config,
        [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "所选窗口"},
                    {
                        "type": "image_url",
                        "image_url": {"url": "data:image/png;base64,abc"},
                    },
                ],
            }
        ],
        [],
    )
    assert payload["input"][0]["content"][1] == {
        "type": "input_image",
        "image_url": "data:image/png;base64,abc",
    }
    assert "reasoning" not in payload


async def test_provider_error_does_not_expose_server_body(monkeypatch):
    transport(
        monkeypatch,
        lambda _: httpx.Response(
            400, json={"error": {"message": "secret and submitted text"}}
        ),
    )
    with pytest.raises(ProviderError, match="HTTP 400") as exc:
        await Provider(
            ModelConfig(base_url="http://localhost/v1", model="test")
        ).complete([], [])
    assert "secret" not in str(exc.value)
