from types import SimpleNamespace
import pytest

from engine.window_macos import MacWindow
from engine.window_policy import observation


def adapter(nodes):
    window = object.__new__(MacWindow)
    window.application = None
    window.nodes = list(nodes)
    window.binding = {"handle": 1, "pid": 2, "identity": "test", "title": "设置"}
    window.bounds = [100, 100, 600, 500]
    window.attr = lambda node, key: nodes.get(node, {}).get(key)
    window.rect = lambda node: nodes[node].get("rect", [120, 120, 80, 25])
    window.AX = SimpleNamespace(
        AXUIElementCopyActionNames=lambda node, _: (0, nodes[node].get("actions", []))
    )
    return window


def test_clickable_group_uses_label_but_not_form_values():
    window = adapter(
        {
            "link": {
                "AXRole": "AXGroup",
                "AXChildren": ["label"],
                "actions": ["AXPress"],
            },
            "label": {"AXRole": "AXStaticText", "AXValue": "飞连 用户协议"},
            "container": {"AXRole": "AXGroup", "AXChildren": ["label"]},
            "accept": {
                "AXRole": "AXGroup",
                "AXChildren": ["accept-label"],
                "actions": ["AXPress"],
            },
            "accept-label": {"AXRole": "AXStaticText", "AXValue": "同意用户协议"},
            "form": {
                "AXRole": "AXGroup",
                "AXChildren": ["input"],
                "actions": ["AXPress"],
            },
            "input": {"AXRole": "AXTextField", "AXValue": "隐私政策"},
        }
    )
    state, native = observation(window)
    assert [c["label"] for c in state["controls"]] == ["飞连 用户协议"]
    assert native["c1"][1] == "link"


def test_web_area_without_scroll_container_exposes_clipped_scroll_control():
    window = adapter({"web": {"AXRole": "AXWebArea", "rect": [100, 100, 600, 1800]}})
    state, native = observation(window)
    assert state["controls"] == [
        {
            "id": "c1",
            "role": "scroll",
            "label": "页面内容（滚动查看）",
            "rect": [100, 100, 600, 500],
            "actions": ["scroll_down", "scroll_up"],
        }
    ]
    actions = []
    window.scroll_area = lambda node, action: actions.append((node, action))
    window.act(native["c1"][1], "scroll_down")
    assert actions == [("web", "scroll_down")]


def test_native_scroll_area_prevents_duplicate_web_fallback():
    window = adapter(
        {
            "web": {"AXRole": "AXWebArea", "rect": [100, 100, 600, 500]},
            "scroll": {"AXRole": "AXScrollArea", "rect": [120, 120, 500, 400]},
        }
    )
    state, native = observation(window)
    assert len(state["controls"]) == 1
    assert native["c1"][1] == "scroll"


def test_enhanced_tree_requested_only_when_disabled(monkeypatch):
    window = adapter({"app": {"AXEnhancedUserInterface": False}, "other": {}})
    calls = []
    window.AX.AXUIElementSetAttributeValue = lambda *args: calls.append(args) or -25208
    monkeypatch.setattr("engine.window_macos.time.sleep", lambda _: None)
    window.enable_accessibility("app")
    window.enable_accessibility("other")
    assert calls == [("app", "AXEnhancedUserInterface", True)]


def point_window(hit=(1, None), pid=2, hit_window=None, entries=None, input_window=1):
    window = adapter(
        {
            "selected": {"AXRole": "AXWindow", "rect": [100, 100, 600, 500]},
            "hit": {"AXRole": "AXGroup", "AXWindow": hit_window},
        }
    )
    window.window = "selected"
    window.application = SimpleNamespace(isActive=lambda: True)
    window.input_window_at = lambda point: input_window
    window.AX.AXUIElementCreateSystemWide = lambda: "system"
    window.AX.AXUIElementCopyElementAtPosition = lambda *a: hit
    window.AX.AXUIElementGetPid = lambda *a: (0, pid)
    window.Quartz = SimpleNamespace(
        kCGWindowListOptionOnScreenOnly=1,
        kCGNullWindowID=0,
        kCGWindowAlpha="alpha",
        kCGWindowBounds="bounds",
        kCGWindowNumber="id",
        kCGWindowOwnerPID="pid",
        CGWindowListCopyWindowInfo=lambda *a: (
            entries if entries is not None else [surface()]
        ),
    )
    return window


def surface(handle=1, pid=2, alpha=1, x=100):
    return {
        "id": handle,
        "pid": pid,
        "alpha": alpha,
        "bounds": {"X": x, "Y": 100, "Width": 600, "Height": 500},
    }


def test_self_drawn_target_uses_input_window_when_ax_hit_is_unavailable():
    assert point_window().check_point((200, 200)) == "window_hit"
    assert point_window(hit=(0, "hit")).check_point((200, 200)) == "window_hit"
    assert (
        point_window(hit=(0, "hit"), hit_window="selected").check_point((200, 200))
        == "accessibility"
    )
    assert (
        point_window(entries=[surface(9, 9, alpha=0.5), surface()]).check_point(
            (200, 200)
        )
        == "window_hit"
    )


def test_input_window_does_not_override_obscured_or_stale_target():
    for window in [
        point_window(entries=[surface(9, 9), surface()], input_window=9),
        point_window(entries=[surface(9, 2), surface()], input_window=9),
        point_window(input_window=0),
        point_window(entries=[surface(pid=9)]),
        point_window(entries=[surface(x=110)]),
        point_window(entries=[]),
        point_window(hit=(0, "hit"), pid=9),
    ]:
        with pytest.raises(ValueError):
            window.check_point((200, 200))
    with pytest.raises(ValueError):
        point_window().check_point((800, 200))
    inactive = point_window()
    inactive.application.isActive = lambda: False
    with pytest.raises(ValueError):
        inactive.check_point((200, 200))
