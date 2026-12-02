from .models import Review
from .documents import DocumentPlan
from .review_guides import GUIDE_CATALOG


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
        "read_document",
        "重看 organize_document 已保存的正文及原始来源，不是读取新材料。start 是从 0 开始的正文片段位置，按返回的 next 继续。",
        {
            "document_id": {"type": "string"},
            "start": {"type": "integer", "minimum": 0},
            "count": {"type": "integer", "minimum": 1, "maximum": 12},
        },
        ["document_id", "start", "count"],
    ),
    {
        "type": "function",
        "function": {
            "name": "organize_document",
            "description": "从已读原始材料中筛选并组织可读协议正文，可跨来源；不同协议或版本分开。按 source_id 和已读块引用；程序校验来源和原文，不替你选择或改写内容。字段规则见参数说明。",
            "parameters": DocumentPlan.model_json_schema(),
        },
    },
    tool(
        "read_source",
        "读取已有原始材料的连续文本块；不会刷新网页或窗口。start 从 0 开始，每次最多 12 块；返回块 ID、原文、next 和 total。引用前须读取；next < total 时还有后续块。",
        {
            "source_id": {"type": "string"},
            "start": {"type": "integer", "minimum": 0},
            "count": {"type": "integer", "minimum": 1, "maximum": 12},
        },
        ["source_id", "start", "count"],
    ),
    tool(
        "search_source",
        "在已有文字中按字面关键词定位，返回从 0 开始的 index、块 ID 和预览。搜索不标记已读；用 read_source 读取命中处及前后文后再引用。",
        {
            "source_id": {"type": "string"},
            "query": {"type": "string", "minLength": 1, "maxLength": 200},
        },
        ["source_id", "query"],
    ),
    tool(
        "read_review_guide",
        "按初始任务中的目录按需读取一份内置专题分析清单。用于决定核查什么，不是协议证据；不可引用为结论。",
        {
            "guide_id": {
                "type": "string",
                "enum": [guide_id for guide_id, _, _ in GUIDE_CATALOG],
            }
        },
        ["guide_id"],
    ),
    tool(
        "inspect_image",
        "查看 has_image=true 的原始材料图片，包括上传图片和已保存的窗口截图；不会捕获新画面。查看后可用 block_id=image、空 quote 引用，不能宣称转写逐字核验。",
        {"source_id": {"type": "string"}},
        ["source_id"],
    ),
    tool(
        "fetch_related_document",
        "在用户授权下获取当前材料 links 中的关联协议，返回新 source_id 和材料索引。随后 read_source 读取正文；不能使用自行猜测的地址。",
        {"url": {"type": "string"}},
        ["url"],
    ),
    tool(
        "observe_window",
        "刷新 has_window=true 的绑定窗口，返回 source 材料索引、observation_id 和带 actions 的控件列表。文字须另用 read_source 读取。screenshot=true 另返回可直接查看的图像，要求该窗口 allow_capture 且模型支持视觉；false 只读文字和控件。无控件时仍可读取材料，不猜坐标。",
        {"source_id": {"type": "string"}, "screenshot": {"type": "boolean"}},
        ["source_id", "screenshot"],
    ),
    tool(
        "interact_window",
        "操作绑定窗口最新观察中的控件，action 须来自该控件的 actions。滚动要求 allow_scroll，其余动作要求 allow_interact。操作后自动返回新观察和材料索引，沿用上次截图模式，文字须 read_source。观察过期则重新 observe_window；已执行但读取失败时勿重复动作。不得接受协议、付款或跨窗口操作。",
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
        "现有材料和授权工具无法补齐关键材料或使用条件时，简短说明缺口与原因并追问。结束本轮，用户回复后继续；必须单独调用。",
        {"question": {"type": "string", "maxLength": 1000}},
        ["question"],
    ),
    {
        "type": "function",
        "function": {
            "name": "submit_review",
            "description": "提交完整的当前审查结果并结束本轮，必须单独调用。须已读取依据并用 organize_document 保存正文；引用原始 source_id 和块 ID，不引用 document_id。校验失败会返回错误供修正。",
            "parameters": Review.model_json_schema(),
        },
    },
]

TOOL_ORDER = [
    "read_source",
    "search_source",
    "read_review_guide",
    "inspect_image",
    "fetch_related_document",
    "observe_window",
    "interact_window",
    "organize_document",
    "read_document",
    "ask_user",
    "submit_review",
]


def available_tools(sources, documents, allow_related):
    """Expose capabilities for current evidence; execution still checks each target."""
    sources = list(sources.values())
    windows = [s.window_target for s in sources if s.window_target]
    enabled = {
        "organize_document",
        "ask_user",
        "submit_review",
        "read_review_guide",
    }
    if any(s.blocks for s in sources):
        enabled.update({"read_source", "search_source"})
    if any(s.image for s in sources):
        enabled.add("inspect_image")
    if documents:
        enabled.add("read_document")
    if allow_related and any(s.links for s in sources):
        enabled.add("fetch_related_document")
    if windows:
        enabled.add("observe_window")
    if any(w.get("allow_scroll") or w.get("allow_interact") for w in windows):
        enabled.add("interact_window")
    return sorted(
        (t for t in TOOLS if t["function"]["name"] in enabled),
        key=lambda t: TOOL_ORDER.index(t["function"]["name"]),
    )
