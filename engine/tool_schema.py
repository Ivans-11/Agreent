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
        "read_window_page",
        "将已授权浏览器窗口转为网页读取：source_id 使用 origin 非空的窗口材料。重新核对当前页面地址后获取正文与链接，不继承登录状态；失败时保留窗口路径。已有文字足够时无需再获取。不能传入或猜测 URL。",
        {"source_id": {"type": "string"}},
        ["source_id"],
    ),
    tool(
        "observe_window",
        "刷新绑定窗口，返回 source、observation_id、控件和协议窗口候选，文字须 read_source。screenshot=true 返回图像及 screenshot_size，要求 allow_capture 和视觉模型；控件不足时可再用 visual_window。点击后首次候选为空可能仍在加载，用原 source_id 再次观察，勿重复点击；原窗口不可读时也可能只返回候选。",
        {"source_id": {"type": "string"}, "screenshot": {"type": "boolean"}},
        ["source_id", "screenshot"],
    ),
    tool(
        "interact_window",
        "操作最新观察中的控件，action 须来自控件的 actions。操作后自动返回新观察和材料索引，沿用截图模式，文字须 read_source。观察过期须重读；已执行但读取失败时勿重复动作。返回 window_candidates 时可 follow_window。不得接受协议、付款或提交。",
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
        "visual_window",
        "没有合适控件时，根据最新窗口截图点击可见协议入口或滚动阅读区域。x/y 是返回图像的像素坐标（左上为原点，见 screenshot_size），不是屏幕坐标；label 填可见入口原文或滚动区域描述。仅 allow_capture 及相应操作授权下可用。画面改变会拒绝动作，须重观。操作后返回新截图与候选窗口；不得点击同意、登录、付费、提交等。",
        {
            "source_id": {"type": "string"},
            "observation_id": {"type": "string"},
            "x": {"type": "number", "minimum": 0},
            "y": {"type": "number", "minimum": 0},
            "label": {"type": "string", "minLength": 1, "maxLength": 160},
            "action": {"type": "string", "enum": ["click", "scroll_down", "scroll_up"]},
        },
        ["source_id", "observation_id", "x", "y", "label", "action"],
    ),
    tool(
        "follow_window",
        "接续点击协议入口后发现的相关新窗口或浏览器页面，仅 allow_follow 下可用。source_id 使用产生候选的原窗口材料，candidate_id 来自最近 window_candidates，不能传任意窗口编号。原窗口读取失败但有候选时也可接续。继承原授权，之后用返回的 source.id 读取正文并核对相关性。首次候选为空时先重新观察原窗口。",
        {
            "source_id": {"type": "string"},
            "candidate_id": {"type": "string"},
            "screenshot": {"type": "boolean"},
        },
        ["source_id", "candidate_id", "screenshot"],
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
    "read_window_page",
    "observe_window",
    "interact_window",
    "visual_window",
    "follow_window",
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
    if any(s.window_target and s.origin for s in sources):
        enabled.add("read_window_page")
    if any(w.get("allow_scroll") or w.get("allow_interact") for w in windows):
        enabled.add("interact_window")
    if any(
        w.get("allow_capture") and (w.get("allow_interact") or w.get("allow_scroll"))
        for w in windows
    ):
        enabled.add("visual_window")
    if any(w.get("allow_follow") for w in windows):
        enabled.add("follow_window")
    return sorted(
        (t for t in TOOLS if t["function"]["name"] in enabled),
        key=lambda t: TOOL_ORDER.index(t["function"]["name"]),
    )
