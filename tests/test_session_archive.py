"""Archive roundtrips use real IPC state and scripted models, no external service."""

import json
import zipfile
from copy import deepcopy

import pytest
from helpers import ScriptedProvider, call, organize_call, review_for

from engine.models import text_source
from engine.provider import ModelConfig, ProviderError
from engine.server import Server
from engine.session_archive import load_archive, save_archive
from engine.session_state import restore, snapshot


def server():
    instance = Server()
    sent = []

    async def send(value):
        sent.append(value)

    instance.send = send
    return instance, sent


async def invoke(instance, method, **params):
    await instance.process({"id": method, "method": method, "params": params})


@pytest.mark.parametrize("finished", [False, True])
async def test_archive_restores_agent_sources_results_and_continuation(
    tmp_path, monkeypatch, finished
):
    original, sent = server()
    material = tmp_path / "terms.md"
    material.write_text("取消续费后，已购期限继续有效。", encoding="utf-8")
    await invoke(original, "add_file", path=str(material))
    source = next(iter(original.sources.values()))
    source.window_target = {
        "handle": 42,
        "pid": 1,
        "allow_capture": True,
        "allow_interact": True,
    }
    source.image = "data:image/png;base64,aW1hZ2U="
    config = ModelConfig(
        base_url="https://example.com/v1", model="test", api_key="not-an-exported-key"
    )
    provider = ScriptedProvider(
        [
            call("read_source", {"source_id": source.id, "start": 0, "count": 12}),
            organize_call(source),
            call("submit_review", review_for(source))
            if finished
            else ProviderError("timeout"),
        ],
        config=config,
    )
    monkeypatch.setattr("engine.server.Provider", lambda _: provider)
    await invoke(
        original,
        "review",
        config=config.model_dump(),
        consent=True,
        question="取消后还能用吗",
    )
    assert original.last_agent.read and original.last_agent.documents
    original.last_agent.context.summary = "已读取条款，保留例外。"
    original.last_agent.compacted_segments.append(
        deepcopy(original.last_agent.messages)
    )
    archive = tmp_path / "review.ars"
    await invoke(
        original, "save_session", path=str(archive), view={"question": "继续核查"}
    )
    assert sent[-1]["result"] == {"saved": True}
    with zipfile.ZipFile(archive) as z:
        payload = z.read("session.json")
        assert b"not-an-exported-key" not in payload
        assert len([n for n in z.namelist() if n.startswith("assets/")]) == 2
    material.unlink()  # Restore does not depend on the source path or OS process.
    imported, imported_sent = server()
    await invoke(imported, "load_session", path=str(archive))
    assert "result" in imported_sent[-1], imported_sent[-1]
    loaded = imported_sent[-1]["result"]
    assert loaded["recoverable"] and loaded["view"]["question"] == "继续核查"
    assert loaded["conversation"] == original.conversation
    assert [entry["kind"] for entry in loaded["conversation"]] == [
        "materials", "user", "assistant" if finished else "notice"
    ]
    assert loaded["conversation"][0]["materials"][0]["title"] == material.name
    restored = imported.sources[source.id]
    assert restored.original == source.original and restored.image == source.image
    assert (
        restored.window_target is None and loaded["sources"][0]["window_target"] is None
    )
    assert (
        "original" not in loaded["sources"][0]
    )  # Never sent to the model/UI by accident.
    agent, _ = imported.pending_review
    assert agent.documents == original.last_agent.documents
    assert agent.context.summary == "已读取条款，保留例外。"
    assert agent.compacted_segments == original.last_agent.compacted_segments
    assert agent.read == original.last_agent.read and not agent.windows.observations
    resumed = ScriptedProvider(
        [call("submit_review", review_for(restored))], config=config
    )
    monkeypatch.setattr("engine.server.Provider", lambda _: resumed)
    await invoke(
        imported,
        "review",
        resume=True,
        consent=True,
        config=config.model_dump(),
        question="继续核查",
    )
    assert imported_sent[-1].get("result", {}).get("status") == "completed", (
        imported_sent[-1]
    )
    assert resumed.requests[0][-1]["role"] == "user"
    assert len(imported.runs) == 2 and len(imported.history) == (2 if finished else 1)


@pytest.mark.parametrize("status", ["completed", "waiting", "failed"])
async def test_adding_materials_after_restore_continues_same_agent(
    tmp_path, monkeypatch, status
):
    current, sent = server()
    await invoke(current, "add_text", text="已购期限继续有效。")
    source = next(iter(current.sources.values()))
    config = ModelConfig(base_url="https://example.com/v1", model="test")
    endings = {
        "completed": call("submit_review", review_for(source)),
        "waiting": call("ask_user", {"question": "请补充退款协议。"}),
        "failed": ProviderError("timeout"),
    }
    model = ScriptedProvider(
        [
            call("read_source", {"source_id": source.id, "start": 0, "count": 12}),
            organize_call(source),
            endings[status],
        ],
        config=config,
    )
    monkeypatch.setattr("engine.server.Provider", lambda _: model)
    params = {
        "config": config.model_dump(),
        "consent": True,
        "question": "核查会员条款",
    }
    await invoke(current, "review", **params)
    archive = tmp_path / "session.ars"
    await invoke(current, "save_session", path=str(archive))
    current, sent = server()
    await invoke(current, "load_session", path=str(archive))
    assert "result" in sent[-1], sent[-1]
    agent = current.last_agent
    messages = deepcopy(agent.messages)
    documents = deepcopy(agent.documents)
    history = deepcopy(current.history)
    previous_result = current.last_result
    previous_conversation = deepcopy(current.conversation)

    window = text_source("退款按付款渠道规定办理。", "新选协议窗口", kind="window")
    window.window_target = {"handle": 7, "allow_scroll": True}

    async def bind(*_):
        return window

    monkeypatch.setattr("engine.window_tools.bind_window", bind)
    await invoke(current, "add_window", window_id="window:7", title=window.title)
    await invoke(current, "add_text", text="新增的适用条件。")
    added = next(
        s for s in current.sources.values() if s.id not in {source.id, window.id}
    )

    async def worker(*_):
        return {"sources": [text_source("扫描页中的补充约定。", "扫描页").model_dump()]}

    monkeypatch.setattr("engine.server.run_worker", worker)
    await invoke(current, "add_pdf_pages", pages=[1])
    assert len(current.sources) == 4
    assert agent.sources is current.sources and agent.windows.sources is current.sources
    assert current.last_agent is agent and current.pending_review[0] is agent
    assert agent.messages == messages and agent.documents == documents
    assert current.history == history and current.last_result == previous_result
    assert current.conversation[:len(previous_conversation)] == previous_conversation
    assert [entry["kind"] for entry in current.conversation[-3:]] == ["materials"] * 3
    assert current.conversation[-3]["materials"][0]["id"] == window.id

    # A save immediately after adding materials must also preserve the continuation.
    saved = snapshot(current, {})
    restored = restore(saved, None)
    assert len(restored[0]) == 4 and restored[1].documents == documents
    assert restored[1].messages[: len(messages)] == messages
    assert restored[-1] == current.conversation
    plan = organize_call(window)
    plan["tool_calls"][0]["function"]["arguments"] = json.dumps(
        {
            "document_id": "additional",
            "title": "退款条款",
            "passages": [{"source_id": window.id, "start_block": "b1"}],
        }
    )
    report = review_for(source)
    report["findings"] += review_for(window)["findings"]
    continuation = ScriptedProvider(
        [
            call("read_source", {"source_id": window.id, "start": 0, "count": 12}),
            plan,
            call("submit_review", report),
        ],
        config=config,
    )
    monkeypatch.setattr("engine.server.Provider", lambda _: continuation)
    # No resume flag: ordinary follow-ups and the window quick-start must continue too.
    await invoke(current, "review", **(params | {"question": "继续核查退款"}))
    assert sent[-1].get("result", {}).get("status") == "completed", sent[-1]
    assert current.last_agent is agent
    assert continuation.requests[0][:-1] == messages
    state = json.loads(continuation.requests[0][-1]["content"])["state"]
    assert len(state["materials"]) == 4
    assert next(s for s in state["materials"] if s["id"] == window.id)["has_window"]
    assert all(agent.documents[key] == value for key, value in documents.items())
    assert "additional" in agent.documents and len(current.history) == len(history) + 1
    assert current.conversation[-2]["text"] == "继续核查退款"
    assert current.conversation[-1]["result"] == current.last_result
    assert current.conversation[:len(previous_conversation)] == previous_conversation
    await invoke(current, "remove_source", source_id=added.id)
    assert current.last_agent is agent and len(current.sources) == 3
    await invoke(current, "remove_source", source_id=source.id)
    assert "error" in sent[-1] and source.id in current.sources

    fresh = ScriptedProvider(
        [call("ask_user", {"question": "重新核查的关注点？"})], config=config
    )
    monkeypatch.setattr("engine.server.Provider", lambda _: fresh)
    await invoke(current, "review", **params, restart=True)
    assert current.last_agent is not agent and not current.last_agent.documents
    assert "request" in json.loads(fresh.requests[0][1]["content"])
    await invoke(current, "clear")
    assert not current.sources and not current.history and not current.runs
    assert not current.conversation
    assert current.last_agent is None and current.pending_review is None


async def test_bad_archive_does_not_replace_session_and_busy_export_is_rejected(
    tmp_path,
):
    current, sent = server()
    await invoke(current, "add_text", text="现有材料")
    source = next(iter(current.sources.values()))
    archive = tmp_path / "broken.ars"
    save_archive(archive, snapshot(current, {}))
    with zipfile.ZipFile(archive, "a") as z:
        z.writestr("assets/unused", b"ignored")
    state = load_archive(archive)
    state["sources"].append(state["sources"][0])
    save_archive(archive, state)
    await invoke(current, "load_session", path=str(archive))
    assert "error" in sent[-1] and list(current.sources) == [source.id]
    current.review_id = "busy"
    await invoke(current, "save_session", path=str(tmp_path / "busy.ars"))
    assert "error" in sent[-1] and not (tmp_path / "busy.ars").exists()


def test_archive_corruption_versions_and_plain_material_roundtrip(tmp_path):
    current, _ = server()
    source = text_source("原文", "协议")
    current.sources[source.id] = source
    state = snapshot(current, {})
    archive = tmp_path / "plain.ars"
    save_archive(archive, state)
    assert (
        restore(load_archive(archive), None)[0][source.id].original == source.original
    )
    with zipfile.ZipFile(archive) as z:
        files = {name: z.read(name) for name in z.namelist()}
    for target in ["session.json", next(n for n in files if n.startswith("assets/"))]:
        with zipfile.ZipFile(archive, "w") as z:
            for name, data in files.items():
                z.writestr(name, data + b"corrupt" if name == target else data)
        with pytest.raises(ValueError, match="校验"):
            load_archive(archive)
    manifest = json.loads(files["manifest.json"])
    for version in [1, 99]:
        manifest["version"] = version
        with zipfile.ZipFile(archive, "w") as z:
            z.writestr("manifest.json", json.dumps(manifest))
        with pytest.raises(ValueError, match="版本"):
            load_archive(archive)
