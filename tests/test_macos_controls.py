from types import SimpleNamespace

from engine.window_macos import MacWindow
from engine.window_policy import observation


def adapter(nodes):
    window = object.__new__(MacWindow)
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
