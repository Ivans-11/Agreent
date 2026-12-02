"""Recovery protocol tests with scripted models, not model-quality evaluation."""

import asyncio
import json

import pytest

from engine.agent import Agent
from engine.models import text_source
from engine.provider import ModelConfig, ProviderError
from engine.server import Server
from test_engine import call, organize_call, review_for


class Model:
    def __init__(self, config, replies):
        self.config = config
        self.replies = iter(replies)
        self.requests = []

    async def complete(self, messages, tools):
        self.requests.append(json.loads(json.dumps(messages)))
        reply = next(self.replies)
        if isinstance(reply, BaseException):
            raise reply
        return reply, {"total_tokens": 100}


async def test_resume_retains_work_and_uses_new_request_id(monkeypatch):
    server = Server()
    sent = []

    async def send(value):
        sent.append(value)

    server.send = send
    source = text_source("取消续费后，已购期限继续有效。", "会员协议")
    server.sources[source.id] = source
    config = ModelConfig(base_url="https://example.com/v1", model="test")
    failed = Model(
        config,
        [
            call("read_source", {"source_id": source.id, "start": 0, "count": 12}),
            organize_call(source),
            ProviderError("模型请求超时"),
        ],
    )
    resumed = Model(config, [call("submit_review", review_for(source))])
    providers = iter([failed, resumed])
    monkeypatch.setattr("engine.server.Provider", lambda _: next(providers))
    params = {"config": config.model_dump(), "consent": True, "question": "取消续费"}
    await server.process({"id": "first", "method": "review", "params": params})
    agent, _ = server.pending_review
    assert agent.documents and agent.read and agent.tokens == 200
    retained_messages = list(agent.messages)
    retained_context = agent.context
    # A failed import must not discard recoverable work.
    with pytest.raises(ValueError):
        await server.mutate("add_file", {"path": "missing-fixture.txt"})
    assert server.pending_review[0] is agent
    await server.process(
        {"id": "second", "method": "review", "params": params | {"resume": True}}
    )
    assert resumed.requests[0][:-1] == retained_messages
    assert agent.context is retained_context
    assert sent[-1]["result"]["status"] == "completed"
    assert sent[-1]["result"]["tokens"] == 300
    assert server.pending_review is None
    assert any(
        x.get("event") == "review_paused" and x["request_id"] == "first" for x in sent
    )
    assert any(x.get("event") == "usage" and x["request_id"] == "second" for x in sent)
    assert len(server.history) == 1


async def test_cancelled_tool_group_is_closed_without_replaying_actions():
    source = text_source("协议条款", "测试协议")
    config = ModelConfig(base_url="https://example.com/v1", model="test")
    group = call("read_source", {"source_id": source.id})
    group["tool_calls"] = [dict(group["tool_calls"][0], id=str(i)) for i in range(3)]
    model = Model(config, [group])

    async def emit(*_):
        pass

    agent = Agent({source.id: source}, model, emit)
    started = asyncio.Event()
    executions = []

    async def execute(*_):
        executions.append(len(executions))
        if len(executions) == 1:
            return {"read": True}, (source.id, "data:image/png;base64,test")
        started.set()
        await asyncio.Future()  # Simulate a tool interrupted after starting an action.

    agent.execute = execute
    agent.windows.observations["old"] = object()
    task = asyncio.create_task(agent.run("审查", []))
    await started.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    results = [json.loads(m["content"]) for m in agent.messages if m["role"] == "tool"]
    assert len(results) == 3 and results[0] == {"read": True}
    assert results[1]["status"] == "interrupted"
    assert results[2]["status"] == "not_executed"
    assert agent.messages[-1]["content"][1]["type"] == "image_url"
    assert not agent.windows.observations
    next_model = Model(config, [call("ask_user", {"question": "请确认窗口仍然打开。"})])
    agent.resume(next_model, emit, False, "")
    assert (await agent.run("", []))["status"] == "waiting"
    assert len(executions) == 2


async def test_model_changes_rejected_and_only_clear_resets_session():
    config = ModelConfig(base_url="https://example.com/v1", model="test")
    agent = Agent({}, Model(config, []), None)
    for field, value in [
        ("model", "other"),
        ("base_url", "https://other.example/v1"),
        ("wire_api", "responses"),
    ]:
        with pytest.raises(ValueError, match="原模型"):
            agent.resume(
                Model(config.model_copy(update={field: value}), []), None, False, ""
            )
    for method, params in [
        ("add_text", {"text": "新增协议"}),
        ("remove_source", {"source_id": "x"}),
        ("clear", {}),
    ]:
        server = Server()
        server.pending_review = (agent, "")
        await server.mutate(method, params)
        if method == "clear":
            assert server.pending_review is None
        else:
            assert server.pending_review[0] is agent
