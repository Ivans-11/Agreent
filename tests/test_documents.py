import pytest

from engine.agent import Agent
from engine.documents import DocumentPlan, organize
from engine.models import text_source


def plan(source, **passage):
    return DocumentPlan(document_id="terms", title="用户协议", passages=[{
        "source_id": source.id, "start_block": "b1", **passage,
    }])


def test_agent_plan_combines_materials_without_rewriting_or_script_filtering():
    first = text_source("设置\n\n用户协议\n\n第一条：仅供内部使用。", "窗口一", "window")
    second = text_source("返回\n\n第二条：不得转售。\n\n除另有书面约定外。", "窗口二", "window")
    sources = {s.id: s for s in [first, second]}
    read = {(s.id, b.id) for s in sources.values() for b in s.blocks}
    document = organize(DocumentPlan(document_id="terms", title="用户协议", passages=[
        {"source_id": first.id, "start_block": "b2", "layout": "heading"},
        {"source_id": first.id, "start_block": "b3"},
        {"source_id": second.id, "start_block": "b2", "end_block": "b3"},
    ]), sources, read, {})
    pieces = [p for part in document["parts"] for p in part["pieces"]]
    assert [p["text"] for p in pieces] == ["用户协议", "第一条：仅供内部使用。", "第二条：不得转售。", "除另有书面约定外。"]
    assert pieces[-1]["citation"]["source_id"] == second.id
    assert first.blocks[0].text == "设置" and second.blocks[0].text == "返回"
    # The executor does not guess what is body text: the agent chooses passages.
    assert organize(plan(first), sources, read, {})["parts"][0]["pieces"][0]["text"] == "设置"


def test_organization_rejects_unread_fabricated_and_invalid_ranges():
    source = text_source("不得转售。\n\n另有约定除外。", "协议")
    sources = {source.id: source}
    with pytest.raises(ValueError, match="读取"):
        organize(plan(source), sources, set(), {})
    read = {(source.id, "b1"), (source.id, "b2")}
    for fields, message in [
        ({"quote": "可以转售。"}, "逐字"),
        ({"start_block": "b9"}, "不存在"),
        ({"start_block": "b2", "end_block": "b1"}, "范围"),
        ({"transcription": "改写正文"}, "不得"),
    ]:
        with pytest.raises(ValueError, match=message):
            organize(plan(source, **fields), sources, read, {})


async def test_organization_append_is_atomic_and_emits_reader_document():
    source = text_source("第一章\n\n已购期限继续有效。", "协议")
    events = []

    async def emit(name, data):
        events.append((name, data))

    agent = Agent({source.id: source}, None, emit)
    agent.read = {(source.id, b.id) for b in source.blocks}
    await agent.execute("organize_document", plan(source, layout="heading").model_dump())
    addition = plan(source, start_block="b2").model_dump()
    addition["append"] = True
    await agent.execute("organize_document", addition)
    assert len(agent.documents["terms"]["parts"]) == 2
    addition["version"] = "不同版本"
    with pytest.raises(ValueError, match="版本"):
        await agent.execute("organize_document", addition)
    assert len(agent.documents["terms"]["parts"]) == 2
    assert sum(name == "document" for name, _ in events) == 2


def test_image_transcription_is_explicitly_unverified_and_requires_viewing():
    source = text_source("占位", "截图")
    source.image = "data:image/jpeg;base64,test"
    image_plan = plan(source, start_block="image", transcription="识别得到的条款")
    with pytest.raises(ValueError, match="查看"):
        organize(image_plan, {source.id: source}, set(), {})
    document = organize(image_plan, {source.id: source}, {(source.id, "image")}, {})
    part = document["parts"][0]
    assert part["transcribed"] is True
    assert part["pieces"][0]["citation"]["quote"] == ""


def test_markdown_preserves_raw_evidence_and_validates_text_and_links():
    source = text_source("取消续费后，已购期限继续有效。退款规则", "协议")
    source.links = ["https://example.com/refund"]
    markdown = "取消续费后，**已购期限**继续有效。[退款规则](https://example.com/refund)"
    sources, read = {source.id: source}, {(source.id, "b1")}
    doc = organize(plan(source, markdown=markdown), sources, read, {})
    piece = doc["parts"][0]["pieces"][0]
    assert piece["text"] == piece["citation"]["quote"] == source.blocks[0].text
    assert piece["markdown"] == markdown
    for value in [
        markdown.replace("继续有效", "立即失效"),
        markdown.replace("example.com", "invented.example"),
        markdown + '<img src="https://example.com/tracker">',
        markdown + "![ ](https://example.com/refund)",
    ]:
        with pytest.raises(ValueError):
            organize(plan(source, markdown=value), sources, read, {})
    with pytest.raises(ValueError, match="读取"):
        organize(plan(source, markdown=markdown), sources, set(), {})


def test_markdown_table_and_image_transcription_keep_scope():
    source = text_source("项目\n规则\n有效期\n至本期结束", "表格")
    markdown = "| 项目 | 规则 |\n| --- | --- |\n| 有效期 | 至本期结束 |"
    doc = organize(plan(source, markdown=markdown), {source.id: source}, {(source.id, "b1")}, {})
    assert doc["parts"][0]["pieces"][0]["markdown"] == markdown
    source.image = "data:image/png;base64,test"
    image_plan = plan(source, start_block="image", transcription=source.blocks[0].text, markdown=markdown)
    image_doc = organize(image_plan, {source.id: source}, {(source.id, "image")}, {})
    assert image_doc["parts"][0]["transcribed"]
    assert image_doc["parts"][0]["pieces"][0]["citation"]["quote"] == ""
    multi = text_source("第一条\n\n第二条", "协议")
    with pytest.raises(ValueError, match="单个文字块"):
        organize(plan(multi, end_block="b2", markdown="第一条\n\n第二条"),
                 {multi.id: multi}, {(multi.id, "b1"), (multi.id, "b2")}, {})
