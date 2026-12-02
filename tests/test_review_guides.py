import pytest
from helpers import review_for

from engine.agent import Agent
from engine.models import Review, text_source, validate_citations
from engine.review_guides import GUIDE_CATALOG, list_review_guides, read_review_guide


def test_every_catalog_entry_has_a_readable_nonempty_guide():
    catalog = list_review_guides()
    assert {item["guide_id"] for item in catalog} == {
        guide_id for guide_id, _, _ in GUIDE_CATALOG
    }
    for item in catalog:
        guide = read_review_guide(item["guide_id"])
        assert guide["title"] == item["title"]
        assert guide["content"].startswith(f"# {item['title']}")
        assert "不是用户协议或外部证据" in guide["notice"]


def test_guide_loader_rejects_unknown_ids():
    with pytest.raises(ValueError, match="没有这个内置"):
        read_review_guide("../../README")


async def test_reading_guide_does_not_create_agreement_evidence():
    source = text_source("已购期限继续有效。", "会员协议")

    async def emit(*args):
        pass

    agent = Agent({source.id: source}, None, emit)
    guide, _ = await agent.execute(
        "read_review_guide", {"guide_id": "subscription_billing"}
    )
    assert guide["content"] and agent.state_index()["analysis_guides_read"] == [
        guide["guide_id"]
    ]
    assert not agent.read and not agent.documents
    assert agent.sources == {source.id: source}
    fabricated = review_for(source)
    fabricated["findings"][0]["citations"][0]["source_id"] = guide["guide_id"]
    assert validate_citations(
        Review.model_validate(fabricated), agent.sources, agent.read
    )
