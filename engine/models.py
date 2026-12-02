from __future__ import annotations

from datetime import datetime, timezone
from hashlib import sha256
import re
import base64
from uuid import uuid4

from pydantic import BaseModel, Field


class Block(BaseModel):
    id: str
    text: str
    page: int | None = None


class Source(BaseModel):
    id: str = Field(default_factory=lambda: uuid4().hex)
    title: str
    kind: str
    origin: str = ""
    acquired_at: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
    sha256: str
    blocks: list[Block]
    links: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    completeness: str = "unknown"
    image: str | None = None
    window_target: dict | None = None
    original: dict | None = Field(default=None, exclude=True)

    def overview(self):
        return {
            **self.model_dump(exclude={"blocks", "image", "window_target"}),
            "block_count": len(self.blocks),
            "characters": sum(len(b.text) for b in self.blocks),
            "has_image": bool(self.image),
            "has_window": bool(self.window_target),
            "allow_scroll": bool(
                self.window_target and self.window_target.get("allow_scroll")
            ),
            "allow_interact": bool(
                self.window_target and self.window_target.get("allow_interact")
            ),
            "allow_capture": bool(
                self.window_target and self.window_target.get("allow_capture")
            ),
            "allow_follow": bool(
                self.window_target and self.window_target.get("allow_follow")
            ),
        }


def text_source(text: str, title: str, kind="text", origin="", pages=None) -> Source:
    if not text.strip():
        raise ValueError("材料没有可读取的文字。请提供正文或图片。")
    if len(text) > 600_000:
        raise ValueError("文字超过 60 万字符，请拆成多个文件后提交。")
    blocks = []
    for page, content in pages or [(None, text)]:
        for paragraph in re.split(r"\n\s*\n|\r\n", content.strip()):
            paragraph = paragraph.strip()
            for offset in range(0, len(paragraph), 1800):
                part = paragraph[offset : offset + 1800]
                if part:
                    blocks.append(Block(id=f"b{len(blocks) + 1}", text=part, page=page))
    return Source(
        title=title[:180],
        kind=kind,
        origin=origin,
        sha256=sha256(text.encode()).hexdigest(),
        blocks=blocks,
        original=original_blob(text.encode("utf-8"), title + ".txt"),
    )


def original_blob(data: bytes, name: str):
    return {
        "name": name,
        "sha256": sha256(data).hexdigest(),
        "data": "data:application/octet-stream;base64," + base64.b64encode(data).decode(),
    }


class Citation(BaseModel):
    source_id: str
    block_id: str
    quote: str = Field(max_length=2000)


def ensure_capacity(sources: dict[str, Source], source: Source):
    characters = sum(
        len(b.text) for item in [*sources.values(), source] for b in item.blocks
    )
    if characters > 1_200_000:
        raise ValueError("会话材料总量超过 120 万字，请拆分审查。")


class Finding(BaseModel):
    category: str = Field(max_length=50)
    level: str = Field(pattern=r"^(需重点关注|需要确认|一般说明)$")
    title: str = Field(max_length=150)
    explanation: str = Field(max_length=4000)
    conditions: str = Field(max_length=2000)
    suggestion: str = Field(max_length=2000)
    citations: list[Citation] = Field(min_length=1, max_length=12)


class Review(BaseModel):
    summary: str = Field(max_length=5000)
    findings: list[Finding] = Field(max_length=20)
    uncertainties: list[str] = Field(default_factory=list, max_length=20)


def validate_citations(
    review: Review, sources: dict[str, Source], read: set[tuple[str, str]]
):
    errors = []
    for f in review.findings:
        for c in f.citations:
            source = sources.get(c.source_id)
            if not source or (c.source_id, c.block_id) not in read:
                errors.append(f"{f.title}: 引用的材料或段落尚未读取")
                continue
            if c.block_id == "image" and source.image:
                if c.quote:
                    errors.append(
                        f"{f.title}: 图像引用 quote 必须为空，不能宣称已核验图像转写"
                    )
                continue
            block = next((b for b in source.blocks if b.id == c.block_id), None)
            if not block or not c.quote.strip() or c.quote not in block.text:
                errors.append(f"{f.title}: 引用必须是对应段落中连续、逐字一致的原文")
    return errors
