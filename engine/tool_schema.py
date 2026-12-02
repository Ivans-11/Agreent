from .models import Review


def tool(name, description, properties, required):
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {
                "type": "object",
                "properties": properties,
                "required": required,
                "additionalProperties": False,
            },
        },
    }


TOOLS = [
    tool(
        "read_source",
        "读取材料的连续文本块，start 从 0 开始，每次最多 12 块；返回确切块 ID 和原文。",
        {
            "source_id": {"type": "string"},
            "start": {"type": "integer", "minimum": 0},
            "count": {"type": "integer", "minimum": 1, "maximum": 12},
        },
        ["source_id", "start", "count"],
    ),
    tool(
        "search_source",
        "按字面关键词查找块位置，随后 read_source 核查上下文；不要仅靠搜索摘要下结论。",
        {"source_id": {"type": "string"}, "query": {"type": "string"}},
        ["source_id", "query"],
    ),
    tool(
        "inspect_image",
        "查看用户提交的图片材料，只有查看后才可用 image 引用。",
        {"source_id": {"type": "string"}},
        ["source_id"],
    ),
    tool(
        "fetch_related_document",
        "读取当前材料 links 中的关联协议，最多补读 3 份。",
        {"url": {"type": "string"}},
        ["url"],
    ),
    tool(
        "read_window",
        "重新读取用户已选定窗口的辅助功能文字，返回新的材料版本。只有 has_window 的材料可用。",
        {"source_id": {"type": "string"}},
        ["source_id"],
    ),
    tool(
        "scroll_window",
        "仅当用户允许滚动时，对所选窗口唯一滚动区向下滚动一屏并读取。每轮最多 8 次。",
        {"source_id": {"type": "string"}},
        ["source_id"],
    ),
    tool(
        "ask_user",
        "缺失关键使用条件时向用户提问并结束本轮，用户回答后继续。",
        {"question": {"type": "string", "maxLength": 1000}},
        ["question"],
    ),
    {
        "type": "function",
        "function": {
            "name": "submit_review",
            "description": "提交完整的当前审查结果；引用会被校验。",
            "parameters": Review.model_json_schema(),
        },
    },
]
