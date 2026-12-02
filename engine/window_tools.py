from hashlib import sha256

from .models import Source, text_source
from .windows import window_number
from .workers import run_worker


async def window_operation(target, **kwargs):
    return await run_worker(
        "engine.window_worker",
        "--window-operation",
        {"target": target, **kwargs},
        timeout=15,
    )


def window_source(result):
    title = result["binding"]["title"]
    text = result.get("text", "")
    source = (
        text_source(text, title, "window")
        if text.strip()
        else Source(
            title=title, kind="window", sha256=sha256(b"").hexdigest(), blocks=[]
        )
    )
    source.completeness = "partial"
    source.origin = result.get("page_url", "")
    if result.get("image"):
        source.image = result["image"]
        source.sha256 = sha256((source.sha256 + source.image).encode()).hexdigest()
    source.window_target = result["binding"]
    source.warnings = [
        "来自所选窗口的辅助功能文字，可能包含屏幕外正文和界面标签；完整性尚未核实，不表示已确认缺页；未读取密码控件。"
    ]
    if result.get("text_limited", result.get("limited")):
        source.warnings.append(
            "辅助功能文字遍历或长度达到上限，可能缺少正文；按具体缺口补读。"
        )
    elif result.get("limited"):
        source.warnings.append("可操作控件列表达到上限；这不表示已取得的正文被截断。")
    if not text.strip():
        source.warnings.append("未读取到可访问文字，请使用截图。")
    if result.get("image_error"):
        source.warnings.append(result["image_error"])
    return source


async def bind_window(
    identifier,
    title,
    allow_scroll,
    allow_interact=False,
    allow_capture=False,
    allow_follow=False,
):
    result = await window_operation(
        {"handle": window_number(identifier), "title": title}, bind=True
    )
    source = window_source(result)
    source.window_target["allow_scroll"] = allow_scroll
    source.window_target["allow_interact"] = allow_interact
    source.window_target["allow_capture"] = allow_capture
    source.window_target["allow_follow"] = allow_follow and allow_interact
    return source
