"""Synthetic screenshots and native doubles test orchestration, not visual-model accuracy."""

import time

import pytest

from engine import window_capture, window_navigation, window_session, windows
from engine.window_visual import validate_point
from PIL import ImageDraw
import base64
from io import BytesIO
from test_window_interaction import setup_agent, screenshot, Window as NativeWindow


@pytest.fixture
def window(monkeypatch):
    fixture = NativeWindow()
    monkeypatch.setattr(windows, "adapter", lambda *a, **k: fixture)
    monkeypatch.setattr(windows.time, "sleep", lambda *a: None)
    return fixture


def test_screenshot_point_mapping_rejects_changes_and_unsafe_input():
    image = screenshot(size=(1200, 1000))
    permission = {"allow_capture": True, "allow_interact": True}
    click = {"action": "click", "x": 300, "y": 200, "label": "服务协议"}
    assert validate_point(permission, click, image, image, [-600, 100, 600, 500]) == (
        -450,
        200,
    )
    for changed in [
        {"x": -1},
        {"x": float("nan")},
        {"y": 1000},
        {"label": "同意服务协议"},
        {"action": "expand"},
    ]:
        with pytest.raises(ValueError):
            validate_point(permission, click | changed, image, image, [0, 0, 600, 500])
    with pytest.raises(ValueError, match="变化"):
        validate_point(
            permission,
            click,
            image,
            screenshot("black", (1200, 1000)),
            [0, 0, 600, 500],
        )
    with pytest.raises(ValueError):
        validate_point({}, click, image, image, [0, 0, 600, 500])
    from engine.window_visual import image_data

    changed = image_data(image)
    ImageDraw.Draw(changed).rectangle((290, 190, 310, 210), fill="black")
    output = BytesIO()
    changed.save(output, format="PNG")
    local_change = (
        "data:image/png;base64," + base64.b64encode(output.getvalue()).decode()
    )
    with pytest.raises(ValueError, match="变化"):
        validate_point(permission, click, image, local_change, [0, 0, 600, 500])


async def test_visual_click_then_follow_preserves_scope_and_evidence(
    monkeypatch, window
):
    agent, source, events = await setup_agent(
        monkeypatch,
        window,
        allow_interact=True,
        allow_scroll=True,
        allow_capture=True,
        allow_follow=True,
    )
    monkeypatch.setattr(window_capture, "capture", lambda *_: screenshot())
    monkeypatch.setattr(window, "controls", lambda: [])
    window.is_foreground = lambda: True
    destination = NativeWindow()
    destination.binding = dict(destination.binding, handle=8, title="服务协议 · 浏览器")
    destination.body = "用户内容授权仅限服务提供所需范围。"
    clicked = []
    window.point_act = lambda point, action: clicked.append((point, action))
    monkeypatch.setattr(
        windows,
        "adapter",
        lambda bound, *a, **k: destination if bound["handle"] == 8 else window,
    )

    async def worker(*a, **k):
        if a[2].get("list"):
            return {"windows": [{"id": "window:7:0", "name": "设置"}]}
        return {"candidates": [destination.binding] if clicked else []}

    monkeypatch.setattr(window_session, "run_worker", worker)
    seen, image = await agent.execute(
        "observe_window", {"source_id": source.id, "screenshot": True}
    )
    assert seen["screenshot_size"] == [600, 500] and not seen["controls"]
    args = {
        "source_id": source.id,
        "observation_id": seen["observation_id"],
        "action": "click",
        "x": 120,
        "y": 150,
        "label": "服务协议",
    }
    result, _ = await agent.execute("visual_window", args)
    assert clicked == [((220, 250), "click")]
    with pytest.raises(ValueError, match="过期"):
        await agent.execute("visual_window", args)
    candidate = result["window_candidates"][0]["candidate_id"]
    with pytest.raises(ValueError):
        await agent.execute(
            "follow_window", {"source_id": source.id, "candidate_id": "window:8:0"}
        )
    followed, _ = await agent.execute(
        "follow_window",
        {"source_id": source.id, "candidate_id": candidate, "screenshot": False},
    )
    new = agent.sources[followed["source"]["id"]]
    assert new.window_target["handle"] == 8 and new.window_target["allow_capture"]
    assert new.blocks[0].text == destination.body
    assert (
        source.window_target["handle"] == 7
        and source.blocks[0].text != destination.body
    )
    with pytest.raises(ValueError):
        await agent.execute(
            "follow_window", {"source_id": source.id, "candidate_id": candidate}
        )


def test_only_new_or_changed_foreground_agreement_is_discovered(monkeypatch):
    origin = {"handle": 7}
    current = {"handle": 8, "title": "用户协议", "pid": 2, "identity": "x"}
    monkeypatch.setattr(window_navigation, "foreground", lambda: current)
    assert window_navigation.discover({}, origin) == [current]
    assert not window_navigation.discover({"window:8:0": "用户协议"}, origin)
    assert window_navigation.discover({"window:8:0": "浏览器首页"}, origin)
    current["title"] = "私人聊天"
    assert not window_navigation.discover({}, origin)


async def test_follow_requires_permission_and_live_candidate(monkeypatch, window):
    agent, source, _ = await setup_agent(monkeypatch, window, allow_interact=True)
    key = (42, 7)
    destination = dict(window.binding, handle=8)
    agent.windows.navigation[key] = {
        "time": time.monotonic(),
        "baseline": {},
        "candidates": {"c": destination},
    }
    args = {"source_id": source.id, "candidate_id": "c"}
    with pytest.raises(ValueError):
        await agent.execute("follow_window", args)
    source.window_target["allow_follow"] = True

    async def changed(*a, **k):
        return {"candidates": []}

    monkeypatch.setattr(window_session, "run_worker", changed)
    with pytest.raises(ValueError, match="变化"):
        await agent.execute("follow_window", args)
    agent.windows.reset()
    assert not agent.windows.navigation
