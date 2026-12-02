import asyncio
from io import BytesIO
import json
import socket
import sys
from types import SimpleNamespace

import pytest
from docx import Document
from PIL import Image
from pypdf import PdfWriter

from engine.agent import Agent
from engine.provider import ModelConfig
from engine.models import Review, text_source, validate_citations
from engine.sources import PublicResolver, image_source, parse_file, public_url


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


def test_citations_reject_fabrication_wrong_source_and_unread():
    source = text_source(
        "取消自动续费后，已购买的会员权益在有效期内仍然有效。", "测试协议"
    )
    review = Review.model_validate(review_for(source))
    assert not validate_citations(review, {source.id: source}, {(source.id, "b1")})
    assert validate_citations(review, {source.id: source}, set())
    assert validate_citations(review, {}, {(source.id, "b1")})
    bad = Review.model_validate(review_for(source, "取消后可以随时全额退款"))
    assert validate_citations(bad, {source.id: source}, {(source.id, "b1")})


def test_long_text_not_truncated():
    text = "许可条件：" + "用途必须满足约定；" * 10000 + "禁止商业使用。"
    source = text_source(text, "长协议")
    assert "".join(b.text for b in source.blocks) == text
    assert source.blocks[-1].text.endswith("禁止商业使用。")
    assert len({b.id for b in source.blocks}) == len(source.blocks)


def test_docx_includes_tables_headers_and_footer():
    doc = Document()
    doc.add_paragraph("正文约定")
    table = doc.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "商业使用"
    table.cell(0, 1).text = "不允许"
    doc.sections[0].header.paragraphs[0].text = "许可版本 2026"
    out = BytesIO()
    doc.save(out)
    source = parse_file(out.getvalue(), "许可.docx")
    text = "\n".join(b.text for b in source.blocks)
    assert all(t in text for t in ["正文约定", "商业使用", "不允许", "许可版本 2026"])


def test_empty_scanned_pdf_does_not_claim_analysis():
    writer = PdfWriter()
    writer.add_blank_page(width=300, height=300)
    out = BytesIO()
    writer.write(out)
    with pytest.raises(ValueError, match="没有可提取文字"):
        parse_file(out.getvalue(), "扫描.pdf")


def test_image_citation_not_claimed_as_verified_ocr():
    out = BytesIO()
    Image.new("RGB", (100, 100), "white").save(out, "PNG")
    source = image_source(out.getvalue(), "截图.png")
    r = review_for(text_source("原文", "模板"))
    r["findings"][0]["citations"] = [
        {"source_id": source.id, "block_id": "image", "quote": ""}
    ]
    assert not validate_citations(
        Review.model_validate(r), {source.id: source}, {(source.id, "image")}
    )
    r["findings"][0]["citations"][0]["quote"] = "未经校验的转写"
    assert validate_citations(
        Review.model_validate(r), {source.id: source}, {(source.id, "image")}
    )


@pytest.mark.parametrize(
    "url",
    [
        "file:///etc/passwd",
        "http://127.0.0.1",
        "http://169.254.169.254/latest",
        "https://192.168.1.1",
        "http://[::1]",
        "http://localhost",
        "https://user:password@example.com",
        "https://example.com:8443",
    ],
)
def test_web_input_rejects_private_addresses(url):
    with pytest.raises(ValueError):
        public_url(url)


async def test_dns_result_is_checked_before_connecting(monkeypatch):
    async def resolve(*args, **kwargs):
        return [
            (
                socket.AF_INET,
                socket.SOCK_STREAM,
                socket.IPPROTO_TCP,
                "",
                ("10.0.0.1", 443),
            )
        ]

    monkeypatch.setattr(asyncio.get_running_loop(), "getaddrinfo", resolve)
    with pytest.raises(ValueError, match="局域网"):
        await PublicResolver().resolve("public-name.example", 443)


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


class ScriptedProvider:
    """Protocol test double. Does not evaluate real model judgment."""

    def __init__(self, replies):
        self.replies = iter(replies)
        self.config = SimpleNamespace(token_budget=60000)
        self.messages = []

    async def complete(self, messages, tools):
        self.messages = json.loads(json.dumps(messages))
        return next(self.replies), {"total_tokens": 100}


def organize_call(source):
    return call(
        "organize_document",
        {
            "document_id": "terms",
            "title": source.title,
            "passages": [{"source_id": source.id, "start_block": "b1"}],
        },
    )


async def test_agent_retries_invalid_citation_and_returns_real_coverage():
    source = text_source(
        "自动续费可以取消，已支付的剩余期限继续有效。\n\n其他条款仍需阅读。", "会员协议"
    )
    provider = ScriptedProvider(
        [
            call("read_source", {"source_id": source.id, "start": 0, "count": 1}),
            call("submit_review", review_for(source, "凭空编造的依据")),
            organize_call(source),
            call("submit_review", review_for(source)),
        ]
    )
    events = []

    async def emit(event, data):
        events.append((event, data))

    result = await Agent({source.id: source}, provider, emit).run(
        "取消后还能使用吗", []
    )
    assert result["status"] == "completed"
    assert result["coverage"][0]["read"] == 1
    assert result["coverage"][0]["total"] == 2
    assert any("修正引用" in str(m) for m in provider.messages)
    assert result["tokens"] == 400


async def test_unlimited_review_crosses_old_token_and_call_limits():
    source = text_source("已支付的剩余期限继续有效。", "测试协议")
    provider = ScriptedProvider(
        [
            *[
                call("read_source", {"source_id": source.id, "start": 0, "count": 1})
                for _ in range(40)
            ],
            organize_call(source),
            call("submit_review", review_for(source)),
        ]
    )
    provider.config.token_budget = 0
    complete = provider.complete

    async def high_usage(messages, tools):
        reply, _ = await complete(messages, tools)
        return reply, {"total_tokens": 5000}

    provider.complete = high_usage

    async def emit(*args):
        pass

    result = await Agent({source.id: source}, provider, emit).run("审查", [])
    assert result["status"] == "completed"
    assert result["tokens"] == 210000


async def test_optional_token_budget_stops_before_tool_execution():
    source = text_source("已支付的剩余期限继续有效。", "测试协议")
    provider = ScriptedProvider(
        [call("read_source", {"source_id": source.id, "start": 0, "count": 1})]
    )
    provider.config.token_budget = 50

    async def emit(*args):
        pass

    agent = Agent({source.id: source}, provider, emit)
    with pytest.raises(ValueError, match="你设置的累计 token 上限"):
        await agent.run("审查", [])
    assert not agent.read


async def test_related_fetch_cannot_escape_link_allowlist():
    source = text_source("用户协议正文", "协议")

    async def emit(*args):
        pass

    agent = Agent({source.id: source}, None, emit, allow_related=True)
    with pytest.raises(ValueError, match="明确存在"):
        await agent.execute(
            "fetch_related_document", {"url": "https://example.com/unknown"}
        )


async def test_agent_asks_user_without_fabricated_result():
    source = text_source("退款由购买渠道处理。", "协议")
    provider = ScriptedProvider(
        [call("ask_user", {"question": "通过哪个渠道付款？这会影响退款规则。"})]
    )

    async def emit(*args):
        pass

    result = await Agent({source.id: source}, provider, emit).run("能退款吗", [])
    assert result["status"] == "waiting" and "review" not in result


async def test_agent_refreshes_tools_after_reading_window_and_organizing(monkeypatch):
    source = text_source("协议入口", "窗口")
    source.blocks = []
    source.window_target = {"pid": 1, "handle": 1, "allow_capture": True}
    captured = text_source("退款由付款渠道处理。", "窗口正文")
    captured.image = "data:image/png;base64,AA=="
    captured.links = ["https://example.com/refunds"]
    provider = ScriptedProvider(
        [
            call("observe_window", {"source_id": source.id, "screenshot": False}),
            call("read_source", {"source_id": captured.id, "start": 0, "count": 1}),
            organize_call(captured),
            call("read_document", {"document_id": "terms", "start": 0, "count": 1}),
            call("ask_user", {"question": "付款渠道是什么？"}),
        ]
    )
    offered = []
    complete = provider.complete

    async def capture_tools(messages, tools):
        offered.append({t["function"]["name"] for t in tools})
        return await complete(messages, tools)

    async def emit(*args):
        pass

    agent = Agent({source.id: source}, provider, emit, allow_related=True)

    async def observe(name, args):
        agent.sources[captured.id] = captured
        return {"source": captured.overview(), "controls": []}, None

    provider.complete = capture_tools
    monkeypatch.setattr(agent.windows, "execute", observe)
    result = await agent.run("审查", [])
    assert result["status"] == "waiting"
    assert "observe_window" in offered[0]
    assert (
        not {
            "read_source",
            "inspect_image",
            "fetch_related_document",
            "read_document",
            "interact_window",
        }
        & offered[0]
    )
    assert {"read_source", "inspect_image", "fetch_related_document"} <= offered[1]
    assert "read_document" not in offered[2]
    assert "read_document" in offered[3]
    assert len(result["documents"]) == 1


async def test_agent_rejects_unoffered_tool_before_execution():
    source = text_source("协议正文。", "协议")
    provider = ScriptedProvider(
        [
            call("read_window", {"source_id": source.id}),
            call("ask_user", {"question": "请补充使用目的。"}),
        ]
    )

    async def emit(*args):
        pass

    agent = Agent({source.id: source}, provider, emit)

    async def forbidden(*args):
        pytest.fail("An unoffered tool must not reach execution")

    agent.execute = forbidden
    result = await agent.run("审查", [])
    assert result["status"] == "waiting"
    assert "该工具当前不可用" in str(provider.messages)


async def test_agent_uses_specialist_guide_as_advice_not_evidence():
    source = text_source("已付费会员在期限内可以使用。", "会员协议")
    provider = ScriptedProvider(
        [
            call("read_review_guide", {"guide_id": "subscription_billing"}),
            call("read_source", {"source_id": source.id, "start": 0, "count": 1}),
            organize_call(source),
            call("submit_review", review_for(source)),
        ]
    )

    async def emit(*args):
        pass

    agent = Agent({source.id: source}, provider, emit)
    complete = provider.complete

    async def check_guide_is_not_evidence(messages, tools):
        if messages[-1].get("role") == "tool":
            data = json.loads(messages[-1]["content"])
            if data.get("guide_id") == "subscription_billing":
                assert not agent.read
                assert not agent.documents
                assert list(agent.sources) == [source.id]
                fabricated = review_for(source)
                fabricated["findings"][0]["citations"][0]["source_id"] = data[
                    "guide_id"
                ]
                assert validate_citations(
                    Review.model_validate(fabricated), agent.sources, agent.read
                )
        return await complete(messages, tools)

    provider.complete = check_guide_is_not_evidence
    result = await agent.run("我取消续费后还能用吗？", [])
    assert result["status"] == "completed"
    assert agent.guides_read == {"subscription_billing"}
    assert agent.state_index()["analysis_guides_read"] == ["subscription_billing"]
    first_request = json.loads(provider.messages[1]["content"])
    assert any(
        item["guide_id"] == "subscription_billing"
        for item in first_request["analysis_guide_catalog"]
    )
    assert "内部分析清单，不是用户协议或外部证据" in str(provider.messages)
    assert result["coverage"][0]["read"] == 1


@pytest.mark.parametrize(
    "address",
    [
        "http://remote.example/v1",
        "https://user:key@host/v1",
        "https://host/v1?key=secret",
    ],
)
def test_provider_rejects_insecure_endpoint(address):
    with pytest.raises(ValueError):
        ModelConfig(base_url=address, model="test").endpoint()


async def test_stdio_cancellation_during_actual_http_request():
    # A local server holds a real HTTP connection open; the engine must cancel it promptly.
    received = asyncio.Event()
    disconnected = asyncio.Event()

    async def hold(reader, writer):
        await reader.readuntil(b"\r\n\r\n")
        received.set()
        try:
            await reader.read()
        finally:
            disconnected.set()
            writer.close()
            await writer.wait_closed()

    server = await asyncio.start_server(hold, "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    proc = await asyncio.create_subprocess_exec(
        sys.executable,
        "-m",
        "engine",
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
    )

    async def send(id, method, params):
        proc.stdin.write(
            (json.dumps({"id": id, "method": method, "params": params}) + "\n").encode()
        )
        await proc.stdin.drain()

    async def response(id):
        async with asyncio.timeout(5):
            while True:
                item = json.loads(await proc.stdout.readline())
                if item.get("id") == id:
                    return item

    try:
        # Cold imports on CI can be slow; request/cancellation deadlines start
        # only once the engine has announced that it is ready.
        ready = json.loads(await asyncio.wait_for(proc.stdout.readline(), 30))
        assert ready.get("event") == "ready", ready
        await send("add", "add_text", {"text": "已支付的会员期限继续有效。"})
        assert "result" in await response("add")
        await send(
            "review",
            "review",
            {
                "consent": True,
                "config": {
                    "base_url": f"http://127.0.0.1:{port}/v1",
                    "model": "protocol-test",
                },
            },
        )
        await asyncio.wait_for(received.wait(), 5)
        await send("stop", "cancel", {"request_id": "review"})
        assert (await response("review"))["error"]["code"] == "cancelled"
        await asyncio.wait_for(disconnected.wait(), 3)
        await send("ping", "ping", {})
        assert "result" in await response("ping")
    finally:
        proc.stdin.close()
        await asyncio.wait_for(proc.wait(), 5)
        server.close()
        await server.wait_closed()


async def test_review_can_finish_after_five_minutes(monkeypatch):
    from engine.server import Server

    server = Server()
    source = text_source("取消续费后继续享有已付费权益。", "协议")
    server.sources[source.id] = source
    responses = []

    async def send(value):
        responses.append(value)

    async def long_review(*args):
        loop = asyncio.get_running_loop()
        original_time = loop.time
        with monkeypatch.context() as clock:
            clock.setattr(loop, "time", lambda: original_time() + 300)
            for _ in range(3):
                await asyncio.sleep(0)
        return {"status": "completed", "review": review_for(source)}

    monkeypatch.setattr(server, "send", send)
    monkeypatch.setattr(Agent, "run", long_review)
    await server.process(
        {
            "id": "long",
            "method": "review",
            "params": {
                "consent": True,
                "config": {"base_url": "http://localhost/v1", "model": "test"},
            },
        }
    )
    assert responses[-1]["result"]["status"] == "completed"
    assert server.review_id is None


async def test_related_documents_have_no_count_limit(monkeypatch):
    from engine import source_tools

    source = text_source("相关协议如下。", "主协议")
    source.links = [f"https://example.com/terms/{i}" for i in range(15)]

    async def fetch(url):
        return text_source("补充条款：" + url, "关联协议", origin=url)

    async def emit(*args):
        pass

    monkeypatch.setattr(source_tools, "fetch_url", fetch)
    agent = Agent({source.id: source}, None, emit, allow_related=True)
    for url in source.links:
        result, _ = await agent.execute("fetch_related_document", {"url": url})
        assert result["origin"] == url
    assert len(agent.sources) == 16
    with pytest.raises(ValueError, match="明确存在"):
        await agent.execute(
            "fetch_related_document", {"url": "https://example.com/other"}
        )


def test_pdf_selected_pages_are_images_with_scope(tmp_path):
    from engine.pdf_worker import render_pages

    writer = PdfWriter()
    for _ in range(3):
        writer.add_blank_page(width=300, height=300)
    path = tmp_path / "扫描件.pdf"
    with path.open("wb") as f:
        writer.write(f)
    sources = render_pages(str(path), [2])
    assert len(sources) == 1 and sources[0]["image"].startswith(
        "data:image/jpeg;base64,"
    )
    assert "第 2/3 页" in sources[0]["warnings"][-1]
    with pytest.raises(ValueError, match="超出范围"):
        render_pages(str(path), [4])


async def test_window_scroll_requires_explicit_permission():
    source = text_source("协议正文", "测试窗口", "window")
    source.window_target = {
        "handle": 123,
        "pid": 456,
        "title": "测试窗口",
        "allow_scroll": False,
    }

    async def emit(*args):
        pass

    agent = Agent({source.id: source}, None, emit)
    with pytest.raises(ValueError, match="未允许"):
        await agent.execute("scroll_window", {"source_id": source.id})


async def test_window_changed_content_becomes_new_immutable_source(monkeypatch):
    from engine import window_tools

    source = text_source("第一屏协议", "测试窗口", "window")
    source.window_target = {
        "handle": 123,
        "pid": 456,
        "title": "测试窗口",
        "allow_scroll": True,
    }

    async def operate(*args, **kwargs):
        return {"binding": source.window_target, "text": "第二屏协议", "limited": False}

    monkeypatch.setattr(window_tools, "window_operation", operate)

    async def emit(*args):
        pass

    sources = {source.id: source}
    agent = Agent(sources, None, emit)
    result, _ = await agent.execute("read_window", {"source_id": source.id})
    assert len(sources) == 2 and result["source"]["id"] != source.id
    assert sources[source.id].blocks[0].text == "第一屏协议"
    result, _ = await agent.execute("read_window", {"source_id": source.id})
    assert result["unchanged"] and len(sources) == 2


async def test_model_without_tools_fails_instead_of_looping():
    source = text_source("协议正文", "协议")
    provider = ScriptedProvider([{"role": "assistant", "content": "无法使用工具"}] * 3)

    async def emit(*args):
        pass

    from engine.provider import ProviderError

    with pytest.raises(ProviderError, match="连续未返回"):
        await Agent({source.id: source}, provider, emit).run("审查", [])


async def test_worker_timeout_terminates_actual_process(monkeypatch):
    from engine.workers import run_worker

    original = asyncio.create_subprocess_exec
    spawned = []

    async def slow_worker(*args, **kwargs):
        child = await original(
            sys.executable, "-c", "import time; time.sleep(30)", **kwargs
        )
        spawned.append(child)
        return child

    monkeypatch.setattr(asyncio, "create_subprocess_exec", slow_worker)
    # Windows taskkill must use the real factory rather than becoming another sleeping test child.
    if sys.platform == "win32":

        async def dispatch(*args, **kwargs):
            return (
                await original(*args, **kwargs)
                if args[0] == "taskkill"
                else await slow_worker(*args, **kwargs)
            )

        monkeypatch.setattr(asyncio, "create_subprocess_exec", dispatch)
    with pytest.raises(TimeoutError):
        await run_worker("unused", "--unused", {}, timeout=0.1)
    assert spawned and spawned[0].returncode is not None
