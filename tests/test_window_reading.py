"""Reading-path regressions: exact text reuse and browser-to-web boundaries."""

from types import SimpleNamespace

import aiohttp
import pytest
from helpers import screenshot, setup_agent

from engine import window_capture, window_reading
from engine.browser_page import mac_page_url, page_url, windows_address
from engine.models import text_source
from engine.tool_schema import available_tools


async def test_changed_picture_reuses_identical_text_without_losing_evidence(
    monkeypatch, window
):
    agent, original, _ = await setup_agent(monkeypatch, window, allow_capture=True)
    await agent.execute(
        "read_source", {"source_id": original.id, "start": 0, "count": 12}
    )
    color = ["white"]
    monkeypatch.setattr(window_capture, "capture", lambda *_: screenshot(color[0]))
    _, first_image = await agent.execute(
        "observe_window", {"source_id": original.id, "screenshot": True}
    )
    color[0] = "black"
    second, second_image = await agent.execute(
        "observe_window", {"source_id": original.id, "screenshot": True}
    )
    assert first_image != second_image
    assert second["image_changed"] and not second["text"]["changed_since_observation"]
    assert second["text"]["source_id"] == original.id
    assert second["text"]["read_blocks"] == 1 and second["text"]["same_as_existing"]
    assert (second_image[0], "b1") in agent.read
    assert agent.sources[first_image[0]].image == first_image[1]
    window.body += "\n\n补充条款：会员到期后停止服务。"
    changed, _ = await agent.execute(
        "observe_window", {"source_id": original.id, "screenshot": False}
    )
    assert changed["text"]["changed_since_observation"]
    assert not changed["text"]["same_as_existing"]
    assert changed["text"]["read_blocks"] == 0
    assert changed["text"]["blocks"] == 2
    assert changed["text"]["unread_ranges"] == [[0, 2]]
    assert second["text"]["unread_ranges"] == []
    assert agent.state_index()["materials"][2]["text_source_id"] == original.id


async def test_browser_page_requires_current_bound_address_and_preserves_fallback(
    monkeypatch, window
):
    agent, source, _ = await setup_agent(monkeypatch, window)
    address = ["https://example.com/terms"]
    window.page_url = lambda: address[0]
    seen, _ = await agent.execute(
        "observe_window", {"source_id": source.id, "screenshot": False}
    )
    source = agent.sources[seen["source"]["id"]]
    assert source.origin == address[0] and not source.image
    assert "read_window_page" in {
        t["function"]["name"] for t in available_tools(agent.sources, {}, False)
    }
    fetched = []

    async def fetch(url):
        fetched.append(url)
        page = text_source("协议正文及例外。", "用户协议", "url", url)
        page.links = ["https://example.com/privacy"]
        return page

    monkeypatch.setattr(window_reading, "fetch_url", fetch)
    args = {"source_id": source.id}
    result, image = await agent.execute("read_window_page", args)
    assert (
        result["source"]["links"] == ["https://example.com/privacy"] and image is None
    )
    assert source.window_target and not window.acted
    address[0] = "https://example.com/unrelated"
    with pytest.raises(ValueError, match="变化"):
        await agent.execute("read_window_page", args)
    assert fetched == ["https://example.com/terms"]
    address[0] = source.origin

    async def failed(url):
        raise aiohttp.ClientConnectionError("offline")

    monkeypatch.setattr(window_reading, "fetch_url", failed)
    result, _ = await agent.execute("read_window_page", args)
    assert result["window_source_id"] == source.id and "error" in result
    assert source.blocks and source.window_target
    source.window_target = (
        None  # Archived window bindings cannot authorize a new fetch.
    )
    with pytest.raises(ValueError, match="绑定"):
        await agent.execute("read_window_page", args)


def test_page_addresses_come_from_browser_metadata_not_arbitrary_text():
    assert not page_url(["https://127.0.0.1/terms", "file:///terms"])
    assert not page_url(["https://a.example/", "https://b.example/"])
    assert not page_url(["example.com/terms"])
    reader = SimpleNamespace(
        application=SimpleNamespace(bundleIdentifier=lambda: "com.apple.Safari"),
        window={"AXDocument": "https://example.com/terms"},
        nodes=[{"AXRole": "AXLink", "AXURL": "https://other.example/"}],
        attr=lambda node, key: node.get(key),
    )
    assert mac_page_url(reader) == "https://example.com/terms"
    reader.window = {}
    assert not mac_page_url(reader)
    reader.nodes.append({"AXRole": "AXWebArea", "AXURL": "https://example.com/terms"})
    assert mac_page_url(reader) == "https://example.com/terms"
    reader.application.bundleIdentifier = lambda: "org.other.app"
    assert not mac_page_url(reader)

    def address(parent_role):
        return SimpleNamespace(
            element_info=SimpleNamespace(
                control_type="Edit",
                automation_id="addressEditBox",
                element=SimpleNamespace(CurrentIsOffscreen=False),
            ),
            iface_value=SimpleNamespace(CurrentValue="https://example.com/terms"),
            parent=lambda: SimpleNamespace(
                element_info=SimpleNamespace(control_type=parent_role)
            ),
        )

    assert windows_address([address("ToolBar")]) == "https://example.com/terms"
    assert not windows_address([address("Document")])
