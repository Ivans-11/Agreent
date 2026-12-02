from engine.models import text_source
from engine.tool_schema import available_tools


def names(sources, documents=None, allow_related=False):
    return {
        item["function"]["name"]
        for item in available_tools(sources, documents or {}, allow_related)
    }


def test_text_material_exposes_only_relevant_base_tools():
    source = text_source("协议正文。", "协议")
    assert names({source.id: source}) == {
        "read_source",
        "search_source",
        "read_review_guide",
        "organize_document",
        "ask_user",
        "submit_review",
    }


def test_conditional_tools_follow_material_and_user_permissions():
    source = text_source("协议正文。", "协议")
    source.links = ["https://example.com/terms"]
    source.image = "data:image/png;base64,AA=="
    source.window_target = {"allow_scroll": True, "allow_interact": False}
    allowed = names({source.id: source}, allow_related=True)
    assert {
        "inspect_image",
        "fetch_related_document",
        "observe_window",
        "interact_window",
    } <= allowed
    assert "read_window" not in allowed and "scroll_window" not in allowed
    assert "fetch_related_document" not in names(
        {source.id: source}, allow_related=False
    )
    assert not ({"visual_window", "follow_window"} & allowed)
    source.window_target.update(allow_capture=True, allow_follow=True)
    assert {"visual_window", "follow_window"} <= names({source.id: source})
