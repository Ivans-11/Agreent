"""Small shared test doubles; these do not evaluate model judgment or native UI accuracy."""

import base64
import json
from copy import deepcopy
from io import BytesIO

from PIL import Image

from engine import window_tools, windows
from engine.agent import Agent
from engine.models import text_source
from engine.provider import ModelConfig


def review_for(source, quote=None):
    return {
        "summary": "取消自动续费不等于退款。",
        "findings": [
            {
                "category": "收费与退款",
                "level": "一般说明",
                "title": "取消后仍可使用剩余期限",
                "explanation": "取消续费后，不会再次扣费，已经购买的服务继续有效。",
                "conditions": "已支付的会员期尚未结束。",
                "suggestion": "如需退款，应另外核对退款条件。",
                "citations": [
                    {
                        "source_id": source.id,
                        "block_id": "b1",
                        "quote": quote or source.blocks[0].text,
                    }
                ],
            }
        ],
        "uncertainties": ["尚未提供支付渠道的退款规则。"],
    }


def call(name, args):
    return {
        "role": "assistant",
        "tool_calls": [
            {
                "id": "call-1",
                "type": "function",
                "function": {"name": name, "arguments": json.dumps(args)},
            }
        ],
    }


def organize_call(source):
    return call(
        "organize_document",
        {
            "document_id": "terms",
            "title": source.title,
            "passages": [{"source_id": source.id, "start_block": "b1"}],
        },
    )


class ScriptedProvider:
    def __init__(self, replies, config=None):
        self.config = config or ModelConfig(
            base_url="http://localhost/v1", model="test", token_budget=60000
        )
        self.replies = iter(replies)
        self.requests = []

    @property
    def messages(self):
        return self.requests[-1] if self.requests else []

    async def complete(self, messages, tools):
        self.requests.append(deepcopy(messages))
        reply = next(self.replies)
        if isinstance(reply, BaseException):
            raise reply
        return reply, {"total_tokens": 100}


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


def target(window, **permissions):
    return {**window.binding, **permissions}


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
