"""Evidence feedback for window text and conversion of a bound page to a URL source."""

import aiohttp

from . import window_tools
from .models import ensure_capacity
from .sources import fetch_url, public_url


def same_document(left, right):
    a, b = left.window_target, right.window_target
    return (
        bool(a and b)
        and all(a.get(k) == b.get(k) for k in ("pid", "handle", "identity", "title"))
        and left.origin == right.origin
    )


def text_source(snapshot, sources):
    return next(
        (
            s
            for s in sources.values()
            if snapshot.blocks
            and s.blocks == snapshot.blocks
            and same_document(s, snapshot)
        ),
        snapshot,
    )


def text_evidence(snapshot, sources, read, previous=None):
    matching = text_source(snapshot, sources)
    # Exact block equality permits reuse of already read evidence. Screenshots
    # remain separate immutable evidence and are never treated as identical.
    if matching.id != snapshot.id:
        read.update(
            (snapshot.id, b.id) for b in snapshot.blocks if (matching.id, b.id) in read
        )
    unread = []
    for index, block in enumerate(matching.blocks):
        if (matching.id, block.id) in read:
            continue
        if unread and unread[-1][1] == index:
            unread[-1][1] = index + 1
        else:
            unread.append([index, index + 1])
    return {
        "source_id": matching.id,
        "blocks": len(matching.blocks),
        "read_blocks": sum((matching.id, b.id) in read for b in matching.blocks),
        "unread_ranges": unread,
        "same_as_existing": bool(snapshot.blocks and matching.id != snapshot.id),
        "changed_since_observation": (
            snapshot.blocks != previous.blocks if previous is not None else None
        ),
        "note": "这是辅助功能取得的文字，可能包含屏幕外正文。相同正文沿用 source_id 读取，不必为截图变化重复阅读；unread_ranges 是从 0 开始的 [start,end) 未读区间。未证明协议完整，按章节、结尾及截断提示判断。",
    }


async def read_window_page(source, sources, emit):
    if not source.window_target or not source.origin:
        raise ValueError("先观察已授权的浏览器窗口，取得可核对的页面地址。")
    current = await window_tools.window_operation(
        source.window_target, screenshot=False
    )
    url = current.get("page_url", "")
    if not url or url != source.origin or current["binding"]["title"] != source.title:
        raise ValueError(
            "浏览器页面已变化，请重新观察所选窗口并核对页面，不读取旧地址。"
        )
    url = public_url(url)
    await emit("progress", {"message": "正在按浏览器页面地址读取协议", "url": url})
    try:
        page = await fetch_url(url)
    except (aiohttp.ClientError, TimeoutError, ValueError) as exc:
        return {
            "error": str(exc)[:500],
            "window_source_id": source.id,
            "note": "网页独立读取失败。已有窗口文字和授权仍保留，优先利用已有正文；仅为缺失内容继续操作窗口，不重复请求同一失败地址。",
        }, None
    page.warnings.append(
        "来自所选浏览器页面地址的独立读取，不继承登录状态；须核对标题、版本和窗口内容是否一致。"
    )
    ensure_capacity(sources, page)
    sources[page.id] = page
    await emit("source", page.model_dump())
    return {
        "source": page.overview(),
        "window_source_id": source.id,
        "note": "用 read_source 读取网页正文及实际链接。窗口作为后备；已取得所需正文时不必截图、滚动或重复获取。",
    }, None
