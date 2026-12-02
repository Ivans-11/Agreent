import pytest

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
