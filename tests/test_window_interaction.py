import time
import json
import base64
from io import BytesIO

from PIL import Image

import pytest

from engine import windows, window_tools
from engine.agent import Agent
from engine.models import text_source
from engine.window_policy import observation, reading_actions


def screenshot(color="white", size=(600, 500)):
    output = BytesIO()
    Image.new("RGB", size, color).save(output, format="PNG")
    return "data:image/png;base64," + base64.b64encode(output.getvalue()).decode()


class Window:
    def __init__(self):
        self.binding = {"handle": 7, "pid": 42, "identity": "instance", "title": "协议"}
        self.bounds = [100, 100, 600, 500]
        self.body = "点击用户协议查看正文"
        self.label = "用户协议"
        self.acted = []

    def controls(self):
        for label, role, supported, rect in [
            (self.label, "button", ["click"], [120, 120, 100, 30]),
            ("同意协议", "button", ["click"], [120, 170, 100, 30]),
            ("", "scroll", ["scroll_down", "scroll_up"], [600, 120, 20, 300]),
            ("隐私政策", "link", ["click"], [900, 100, 100, 30]),
        ]:
            yield (
                {
                    "label": label,
                    "role": role,
                    "supported": supported,
                    "rect": rect,
                    "enabled": True,
                },
                label,
            )

    def text(self):
        return self.body, False

    def focus(self):
        pass

    def act(self, node, action):
        self.acted.append((node, action))
        self.body = "取消续费后，剩余会员期限继续有效。"
        self.label = "展开全文"


@pytest.fixture
def window(monkeypatch):
    fixture = Window()
    monkeypatch.setattr(windows, "adapter", lambda *a, **k: fixture)
    monkeypatch.setattr(windows.time, "sleep", lambda *a: None)
    return fixture


def target(window, **permissions):
    return {**window.binding, **permissions}


def test_only_reading_controls_are_exposed(window):
    state, _ = observation(window)
    assert [c["label"] for c in state["controls"]] == ["用户协议", ""]
    for label in [
        "同意用户协议",
        "确认支付",
        "接受条款",
        "Agree to terms",
        "安装许可协议",
        "删除",
    ]:
        assert not reading_actions("button", label, ["click"])
    assert reading_actions("link", "自动续费协议", ["click"]) == ["click"]
    assert not reading_actions("checkbox", "用户协议", ["click"])


def test_native_action_revalidates_scope_and_observation(window):
    bound = target(window, allow_interact=True)
    state = windows.operate(bound)
    args = dict(action="click", expected=state["fingerprint"], element_id="c1")
    with pytest.raises(ValueError, match="未允许"):
        windows.operate(target(window), **args)
    with pytest.raises(ValueError, match="未允许"):
        windows.operate(bound, screenshot=True, **args)
    assert not window.acted
    window.body = "页面已经变化"
    with pytest.raises(ValueError, match="变化"):
        windows.operate(bound, **args)
    state = windows.operate(bound)
    result = windows.operate(
        bound, action="click", expected=state["fingerprint"], element_id="c1"
    )
    assert result["acted"] and "剩余会员" in result["text"]
    assert window.acted == [("用户协议", "click")]


async def setup_agent(monkeypatch, window, **permissions):
    async def execute(bound, **kwargs):
        return windows.operate(bound, **kwargs)

    monkeypatch.setattr(window_tools, "window_operation", execute)
    source = text_source(window.body, "协议", "window")
    source.window_target = target(window, **permissions)
    events = []

    async def emit(name, data):
        events.append((name, data))

    return Agent({source.id: source}, None, emit), source, events


async def test_observe_act_reobserve_preserves_citable_evidence(monkeypatch, window):
    agent, source, events = await setup_agent(monkeypatch, window, allow_interact=True)
    observation, _ = await agent.execute(
        "observe_window", {"source_id": source.id, "screenshot": False}
    )
    assert len(observation["controls"]) == 1
    old_text = source.blocks[0].text
    args = {
        "source_id": source.id,
        "observation_id": observation["observation_id"],
        "element_id": "c1",
        "action": "click",
    }
    result, _ = await agent.execute("interact_window", args)
    assert result["observation_id"] != args["observation_id"]
    assert result["controls"][0]["label"] == "展开全文"
    assert source.blocks[0].text == old_text
    new_id = result["source"]["id"]
    assert new_id != source.id
    assert (new_id, "b1") not in agent.read
    read, _ = await agent.execute(
        "read_source", {"source_id": new_id, "start": 0, "count": 1}
    )
    assert "剩余会员" in read["blocks"][0]["text"]
    assert any(e[0] == "source" for e in events)
    with pytest.raises(ValueError, match="过期"):
        await agent.execute("interact_window", args)
    assert len(window.acted) == 1


async def test_observation_expires(monkeypatch, window):
    agent, source, _ = await setup_agent(monkeypatch, window, allow_interact=True)
    seen, _ = await agent.execute("observe_window", {"source_id": source.id})
    args = {
        "source_id": source.id,
        "observation_id": seen["observation_id"],
        "element_id": "c1",
        "action": "click",
    }
    record = next(iter(agent.windows.observations.values()))
    record["time"] = time.monotonic() - 121
    with pytest.raises(ValueError, match="过期"):
        await agent.execute("interact_window", args)
    assert not window.acted


async def test_long_window_read_preserves_every_page(monkeypatch, window):
    agent, source, _ = await setup_agent(monkeypatch, window, allow_scroll=True)

    def scroll(node, action):
        window.acted.append((node, action))
        window.body = f"协议第 {len(window.acted)} 页，包含独立条款。"

    monkeypatch.setattr(window, "act", scroll)
    seen, _ = await agent.execute("observe_window", {"source_id": source.id})
    pages = []
    for _ in range(20):
        seen, _ = await agent.execute("interact_window", {
            "source_id": source.id,
            "observation_id": seen["observation_id"],
            "element_id": seen["controls"][0]["id"],
            "action": "scroll_down",
        })
        pages.append(seen["source"]["id"])
    assert len(window.acted) == 20
    assert len(set(pages)) == 20
    assert source.blocks[0].text == "点击用户协议查看正文"
    for number, source_id in enumerate(pages, 1):
        read, _ = await agent.execute("read_source", {
            "source_id": source_id, "start": 0, "count": 1,
        })
        assert read["blocks"][0]["text"] == f"协议第 {number} 页，包含独立条款。"


async def test_screenshot_permission_failure_and_image_reference(monkeypatch, window):
    from engine import window_capture

    agent, source, _ = await setup_agent(monkeypatch, window)
    with pytest.raises(ValueError, match="未允许"):
        await agent.execute(
            "observe_window", {"source_id": source.id, "screenshot": True}
        )
    source.window_target["allow_capture"] = True

    def denied(*a):
        raise ValueError("屏幕录制权限未开启")

    monkeypatch.setattr(window_capture, "capture", denied)
    seen, image = await agent.execute(
        "observe_window", {"source_id": source.id, "screenshot": True}
    )
    assert "屏幕录制" in seen["image_error"] and image is None
    monkeypatch.setattr(
        window_capture, "capture", lambda *a: screenshot()
    )
    seen, image = await agent.execute(
        "observe_window", {"source_id": source.id, "screenshot": True}
    )
    assert image[0] == seen["source"]["id"]
    assert (image[0], "image") in agent.read


async def test_image_only_pages_keep_capture_after_scrolling(monkeypatch, window):
    from engine import window_capture

    agent, source, _ = await setup_agent(
        monkeypatch, window, allow_scroll=True, allow_capture=True
    )
    monkeypatch.setattr(window, "text", lambda: ("", False))
    page = [0]

    def scroll(node, action):
        page[0] += 1 if action == "scroll_down" else -1

    monkeypatch.setattr(window, "act", scroll)
    monkeypatch.setattr(window_capture, "capture", lambda *a: screenshot((page[0], 0, 0)))
    seen, first = await agent.execute("observe_window", {"source_id": source.id, "screenshot": True})
    seen, second = await agent.execute("scroll_window", {"source_id": source.id})
    assert second and second != first and not seen["unchanged"]
    same, repeated = await agent.execute("read_window", {"source_id": source.id})
    assert same["unchanged"] and repeated == second
    back, original = await agent.execute("interact_window", {
        "source_id": source.id,
        "observation_id": same["observation_id"],
        "element_id": same["controls"][0]["id"],
        "action": "scroll_up",
    })
    assert original == first
    assert not back["unchanged"]  # Revisiting an older page is still a viewport change.
    assert (second[0], "image") in agent.read


async def test_action_with_failed_post_read_is_not_replayed(monkeypatch, window):
    agent, source, _ = await setup_agent(monkeypatch, window, allow_interact=True)
    seen, _ = await agent.execute("observe_window", {"source_id": source.id})

    def open_window(*a, **k):
        if window.acted:
            raise ValueError("窗口已关闭")
        return window

    monkeypatch.setattr(windows, "adapter", open_window)
    args = {
        "source_id": source.id,
        "observation_id": seen["observation_id"],
        "element_id": "c1",
        "action": "click",
    }
    result, _ = await agent.execute("interact_window", args)
    assert result["acted"] and result["next"] == "observe_window"
    with pytest.raises(ValueError, match="过期"):
        await agent.execute("interact_window", args)
    assert len(window.acted) == 1


async def test_agent_tool_loop_observes_interacts_and_reviews_new_evidence(
    monkeypatch, window
):
    from engine.provider import ModelConfig

    agent, source, _ = await setup_agent(monkeypatch, window, allow_interact=True)

    class ToolCallingService:
        config = ModelConfig(base_url="http://localhost/v1", model="test-tools")

        def __init__(self):
            self.step = 0

        async def complete(self, messages, tools):
            assert {"observe_window", "interact_window"} <= {
                t["function"]["name"] for t in tools
            }
            last = json.loads(messages[-1]["content"])
            if self.step == 0:
                name, args = (
                    "observe_window",
                    {"source_id": source.id, "screenshot": False},
                )
            elif self.step == 1:
                name, args = (
                    "interact_window",
                    {
                        "source_id": source.id,
                        "observation_id": last["observation_id"],
                        "element_id": last["controls"][0]["id"],
                        "action": "click",
                    },
                )
            elif self.step == 2:
                name, args = (
                    "read_source",
                    {"source_id": last["source"]["id"], "start": 0, "count": 1},
                )
            elif self.step == 3:
                self.read_result = last
                name, args = "organize_document", {
                    "document_id": "terms", "title": "用户协议",
                    "passages": [{"source_id": last["source_id"], "start_block": "b1"}],
                }
            else:
                last = self.read_result
                name, args = (
                    "submit_review",
                    {
                        "summary": "已核对取消后的会员期限。",
                        "findings": [
                            {
                                "category": "付费与退出",
                                "level": "一般说明",
                                "title": "剩余期限继续有效",
                                "explanation": "取消续费不会终止已购期限。",
                                "conditions": "期限尚未结束。",
                                "suggestion": "按需取消续费。",
                                "citations": [
                                    {
                                        "source_id": last["source_id"],
                                        "block_id": "b1",
                                        "quote": last["blocks"][0]["text"],
                                    }
                                ],
                            }
                        ],
                        "uncertainties": [],
                    },
                )
            self.step += 1
            return {
                "role": "assistant",
                "tool_calls": [
                    {
                        "id": str(self.step),
                        "type": "function",
                        "function": {"name": name, "arguments": json.dumps(args)},
                    }
                ],
            }, {"total_tokens": 100}

    agent.provider = ToolCallingService()
    result = await agent.run("打开协议并检查取消续费后的权益", [])
    assert result["status"] == "completed"
    assert result["review"]["findings"][0]["citations"][0]["source_id"] != source.id
    assert window.acted == [("用户协议", "click")]
