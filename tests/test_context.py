import asyncio
import copy
import json

import httpx
import pytest

from engine.agent import Agent
from engine.context import ContextManager, completed_turns, estimate_tokens
from engine.documents import DocumentPlan, organize, read_document
from engine.models import text_source
from engine.provider import ContextLengthError, ModelConfig, Provider, ProviderError
from engine.response_protocol import request_payload


def config(**kwargs):
    return ModelConfig(base_url="http://localhost/v1", model="test", **kwargs)


def call(name, args, identity="call-1"):
    return {
        "role": "assistant",
        "tool_calls": [
            {
                "id": identity,
                "type": "function",
                "function": {"name": name, "arguments": json.dumps(args)},
            }
        ],
    }


def initial():
    return [
        {"role": "system", "content": "审查协议，保留原文依据。"},
        {"role": "user", "content": "核对退款条件"},
    ]


def turn(text, identity="call-1"):
    return [
        call("read_source", {"source_id": "s", "start": 0, "count": 1}, identity),
        {
            "role": "tool",
            "tool_call_id": identity,
            "content": json.dumps(
                {
                    "source_id": "s",
                    "blocks": [{"id": "b1", "text": text}],
                },
                ensure_ascii=False,
            ),
        },
    ]


def test_context_estimate_includes_tools_and_ignores_base64_transport_size():
    def image(size):
        return [
            {
                "role": "user",
                "content": [
                    {"type": "image_url", "image_url": {"url": "data:" + "x" * size}}
                ],
            }
        ]

    assert estimate_tokens(image(100), []) == estimate_tokens(image(1000000), [])
    assert estimate_tokens(
        initial(), [{"description": "工具" * 100}]
    ) > estimate_tokens(initial(), [])
    item = {"type": "reasoning", "encrypted_content": "opaque"}
    assert estimate_tokens(
        [{"_response_output": [item], "tool_calls": ["duplicate"]}], []
    ) == estimate_tokens([{"_response_output": [item]}], [])
    manager = ContextManager(config())
    manager.observe_usage(initial(), [], {"prompt_tokens": 500})
    assert manager.size(initial(), []) == 500
    assert not ContextManager(config()).needs_compaction(
        [{"role": "user", "content": "a" * 200000}], []
    )


def test_document_reader_reloads_continuous_pieces_in_bounded_pages():
    source = text_source("第一段。\n\n第二段。", "长协议")
    read = {(source.id, block.id) for block in source.blocks}
    document = organize(
        DocumentPlan(
            document_id="terms",
            title="长协议",
            passages=[
                {
                    "source_id": source.id,
                    "start_block": "b1",
                    "end_block": "b2",
                }
            ],
        ),
        {source.id: source},
        read,
        {},
    )
    page = read_document({"terms": document}, "terms", 1, 1)
    assert (
        page["pieces"][0]["text"] == "第二段。" and page["next"] == page["total"] == 2
    )
    with pytest.raises(ValueError, match="1–12"):
        read_document({"terms": document}, "terms", 0, 13)


async def test_compaction_preserves_call_pairs_and_responses_reasoning():
    messages = initial() + turn("第一部分" * 1600, "a") + turn("第二部分" * 1600, "b")
    messages[2]["_response_output"] = [
        {"type": "reasoning", "id": "reason-a", "encrypted_content": "opaque"},
        {
            "type": "function_call",
            "call_id": "a",
            "name": "read_source",
            "arguments": "{}",
        },
    ]
    original = copy.deepcopy(messages)
    requests = []

    async def summarize(request, tools):
        requests.append(request)
        calls = {c["id"] for m in request for c in m.get("tool_calls", [])}
        outputs = {m["tool_call_id"] for m in request if m["role"] == "tool"}
        assert calls == outputs
        return call("save_context", {"summary": "已阅读 s/b1，下一步核对退款例外。"}), {
            "total_tokens": 100
        }

    manager = ContextManager(config(context_window=16384))
    result = await manager.compact(
        messages, [], summarize, {"documents": [{"id": "terms"}]}
    )
    assert len(requests) >= 2  # Each chunk must fit, including complete tool pairs.
    assert messages == original
    assert len(result) == 3 and manager.compactions == 1
    assert "terms" in result[-1]["content"] and "退款例外" in result[-1]["content"]
    payload = request_payload(config(wire_api="responses"), requests[0], [])
    assert any(item.get("id") == "reason-a" for item in payload["input"])
    assert not any(m.get("tool_call_id") for m in result)
    assert len(completed_turns(messages[2:])) == 2
    continued = result + turn("补充退款约定", "c")
    second = await manager.compact(
        continued, [], summarize, {"documents": [{"id": "terms"}]}
    )
    assert manager.compactions == 2 and len(second) == 3
    assert "退款例外" in json.loads(requests[-1][1]["content"])["previous_summary"]


async def test_oversized_source_is_offloaded_by_reference_without_erasing_evidence():
    messages = initial() + turn("条款" * 30000)
    original = copy.deepcopy(messages)

    async def summarize(request, tools):
        data = json.loads(next(m["content"] for m in request if m["role"] == "tool"))
        assert data["blocks"] == [{"id": "b1", "page": None}]
        assert "重新读取" in data["note"]
        return call("save_context", {"summary": "尚需重读 s/b1。"}), {}

    manager = ContextManager(config(context_window=16384))
    await manager.compact(messages, [], summarize, {})
    assert messages == original


async def test_failed_or_cancelled_summary_does_not_replace_transcript():
    messages = initial() + turn("正文")
    manager = ContextManager(config())

    async def invalid(*args):
        return call("interact_window", {}), {}

    with pytest.raises(ProviderError, match="有效的工作摘要"):
        await manager.compact(messages, [], invalid, {})
    assert manager.summary == "" and manager.prefix_length == 2
    started = asyncio.Event()

    async def hanging(*args):
        started.set()
        await asyncio.Event().wait()

    task = asyncio.create_task(manager.compact(messages, [], hanging, {}))
    await started.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert manager.compactions == 0 and len(messages) == 4


@pytest.mark.parametrize("rejected", [False, True])
async def test_agent_continues_after_compaction_and_can_reread_original(rejected):
    source = text_source("退款例外依照法律规定。\n\n" + "条款" * 8000, "用户协议")
    events = []

    class Service:
        config = config(context_window=128000 if rejected else 32768)

        def __init__(self):
            self.step = 0
            self.summaries = 0

        async def complete(self, messages, tools):
            if tools[0]["function"]["name"] == "save_context":
                self.summaries += 1
                return call(
                    "save_context",
                    {"summary": f"已读 {source.id}/b1。继续整理正文并核查退款。"},
                ), {"total_tokens": 150}
            self.step += 1
            if self.step == 1:
                return call(
                    "read_source", {"source_id": source.id, "start": 0, "count": 12}
                ), {"total_tokens": 100}
            if rejected and self.step == 2:
                raise ContextLengthError("context exceeded")
            stage = self.step - int(rejected)
            assert "working_summary" in messages[2]["content"]
            if stage == 2:
                return call(
                    "read_source", {"source_id": source.id, "start": 0, "count": 1}
                ), {"total_tokens": 100}
            if stage == 3:
                return call(
                    "organize_document",
                    {
                        "document_id": "terms",
                        "title": "用户协议",
                        "passages": [{"source_id": source.id, "start_block": "b1"}],
                    },
                ), {"total_tokens": 100}
            if stage == 4:
                return call(
                    "read_document", {"document_id": "terms", "start": 0, "count": 1}
                ), {"total_tokens": 100}
            if stage == 5:
                raise ProviderError("temporary failure after compaction")
            return call(
                "submit_review",
                {
                    "summary": "已核对退款例外。",
                    "findings": [
                        {
                            "category": "付费与退出",
                            "level": "一般说明",
                            "title": "法定例外",
                            "explanation": "条款保留法定例外。",
                            "conditions": "适用法律规定时。",
                            "suggestion": "核对实际情况。",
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
            ), {"total_tokens": 100}

    async def emit(name, data):
        events.append((name, data))

    service = Service()
    agent = Agent({source.id: source}, service, emit)
    agent.windows.observations["old"] = {"id": "stale"}
    with pytest.raises(ProviderError, match="temporary failure"):
        await agent.run("退款例外是什么", [])
    summary = agent.context.summary
    assert summary and agent.documents
    agent.resume(service, emit, False, "继续")
    result = await agent.run("继续", [])
    assert agent.context.summary == summary
    assert result["status"] == "completed" and service.summaries >= 1
    assert result["tokens"] == 500 + 150 * service.summaries
    assert (
        result["documents"][0]["parts"][0]["pieces"][0]["text"] == source.blocks[0].text
    )
    assert not agent.windows.observations
    assert source.id in agent.sources
    assert any("工作摘要" in str(data) for name, data in events if name == "progress")


@pytest.mark.parametrize("mode", ["http", "sse", "responses"])
async def test_context_service_errors_are_typed_without_leaking_server_message(
    monkeypatch, mode
):
    client = httpx.AsyncClient

    def serve(request):
        error = {"code": "context_length_exceeded", "message": "secret-material"}
        if mode == "sse":
            return httpx.Response(
                200,
                headers={"content-type": "text/event-stream"},
                text="data: " + json.dumps({"error": error}) + "\n\n",
            )
        if mode == "responses":
            return httpx.Response(200, json={"status": "failed", "error": error})
        return httpx.Response(
            400,
            json={
                "error": {
                    "code": "context_length_exceeded",
                    "message": "secret-material",
                }
            },
        )

    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: client(transport=httpx.MockTransport(serve), **kw),
    )
    with pytest.raises(ContextLengthError) as error:
        await Provider(
            config(wire_api="responses" if mode == "responses" else "chat")
        ).complete(initial(), [])
    assert "secret-material" not in str(error.value)


async def test_context_summary_counts_toward_user_enabled_budget():
    class Service:
        config = config(token_budget=50)

        async def complete(self, *args):
            return call("save_context", {"summary": "进展"}), {"total_tokens": 100}

    async def emit(*args):
        pass

    agent = Agent({}, Service(), emit)
    manager = ContextManager(agent.provider.config)
    with pytest.raises(ValueError, match="累计 token"):
        await manager.compact(initial() + turn("正文"), [], agent.complete, {})
    assert agent.tokens == 100 and not manager.summary
