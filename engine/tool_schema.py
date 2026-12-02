from .models import Review
from .documents import DocumentPlan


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
    {
        "type": "function",
        "function": {
            "name": "organize_document",
            "description": "由你筛选、排序已读材料，整理可读正文；可跨文件和窗口快照。用 start_block/end_block 引用连续段落，quote 可摘取单段连续原文；image 只能提供标为未核验的 transcription。layout 指定标题、段落、列表或表格行（各块对应单元格）。按协议及版本分开 document_id；append=true 分批追加，false 替换。程序只核验引用与排版，不替你筛选或改写。",
            "parameters": DocumentPlan.model_json_schema(),
        },
    },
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
        "读取当前材料 links 中的关联协议。",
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
        "仅当用户允许滚动时，对所选窗口唯一滚动区向下滚动一屏并读取。",
        {"source_id": {"type": "string"}},
        ["source_id"],
    ),
    tool(
        "observe_window",
        "观察用户已选窗口，返回可操作控件编号、观察ID和新材料。screenshot=true 时另取窗口图片，需要用户允许且模型支持视觉。只使用最新观察；没有可用控件时请用户手动操作，不猜坐标。",
        {"source_id": {"type": "string"}, "screenshot": {"type": "boolean"}},
        ["source_id", "screenshot"],
    ),
    tool(
        "interact_window",
        "对最新观察中的协议控件点击、展开、收起或滚动，自动重新观察并返回新材料。使用观察ID及控件ID。不得同意、付款、删除或跨窗口操作。",
        {
            "source_id": {"type": "string"},
            "observation_id": {"type": "string"},
            "element_id": {"type": "string"},
            "action": {
                "type": "string",
                "enum": ["click", "expand", "collapse", "scroll_down", "scroll_up"],
            },
        },
        ["source_id", "observation_id", "element_id", "action"],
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
