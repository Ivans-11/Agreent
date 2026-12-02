"""Material tools shared by the Agent: source reading, search, images and related URLs."""

from .models import ensure_capacity
from .sources import fetch_url


async def execute_source_tool(name, args, sources, read, emit, allow_related):
    if name == "fetch_related_document":
        if not allow_related:
            raise ValueError("用户未启用关联协议读取")
        url = args["url"]
        allowed = {link for s in sources.values() for link in s.links}
        if url not in allowed:
            raise ValueError("只能读取已提交材料中明确存在的链接")
        await emit("progress", {"message": "正在读取关联协议", "url": url})
        source = await fetch_url(url)
        ensure_capacity(sources, source)
        sources[source.id] = source
        await emit("source", source.model_dump())
        return source.overview(), None
    source = sources[args["source_id"]]
    if name == "read_source":
        start, count = args["start"], args["count"]
        if (
            type(start) is not int
            or type(count) is not int
            or start < 0
            or not 1 <= count <= 12
        ):
            raise ValueError("start 必须非负，count 必须为 1–12")
        blocks = source.blocks[start : start + count]
        read.update((source.id, b.id) for b in blocks)
        await emit(
            "progress",
            {
                "message": f"正在读取《{source.title}》的第 {start + 1}–{start + len(blocks)} 段"
            },
        )
        return {
            "source_id": source.id,
            "blocks": [b.model_dump() for b in blocks],
            "next": start + len(blocks),
            "total": len(source.blocks),
            "links": source.links if start == 0 else [],
        }, None
    if name == "search_source":
        query = args["query"]
        if not isinstance(query, str) or not query.strip() or len(query) > 200:
            raise ValueError("搜索词须为 1–200 字")
        matches = [
            {"index": i, "block_id": b.id, "preview": b.text[:160]}
            for i, b in enumerate(source.blocks)
            if query.casefold() in b.text.casefold()
        ]
        return {"matches": matches[:30], "total": len(matches)}, None
    if name == "inspect_image" and source.image:
        read.add((source.id, "image"))
        await emit("progress", {"message": f"正在查看《{source.title}》图片"})
        return {
            "source_id": source.id,
            "block_id": "image",
            "quote": "",
            "warning": "图像文字未经逐字校验",
        }, (source.id, source.image)
    raise ValueError("未知工具或不适用的材料类型")
