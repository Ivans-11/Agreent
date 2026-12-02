from engine.models import text_source
from engine.tool_schema import available_tools


def names(sources, documents=None, allow_related=False):
    return {
        item["function"]["name"]
        for item in available_tools(sources, documents or {}, allow_related)
    }


def test_conditional_tools_follow_material_and_user_permissions():
    source = text_source("协议正文。", "协议")
    assert not (
        {"observe_window", "inspect_image", "fetch_related_document"}
        & names({source.id: source})
    )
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
