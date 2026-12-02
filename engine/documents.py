"""Render the agent's organization plan using verified, immutable source passages."""

from typing import Literal

from pydantic import BaseModel, Field


class Passage(BaseModel):
    source_id: str
    start_block: str
    end_block: str = ""
    quote: str = ""
    transcription: str = ""
    layout: Literal["heading", "paragraphs", "list", "table_row"] = "paragraphs"


class DocumentPlan(BaseModel):
    document_id: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=200)
    version: str = ""
    scope_note: str = ""
    append: bool = False
    passages: list[Passage] = Field(min_length=1)


def organize(plan: DocumentPlan, sources, read, documents):
    parts = []
    for passage in plan.passages:
        source = sources.get(passage.source_id)
        if source is None:
            raise ValueError("整理正文引用了不存在的材料。")
        if passage.start_block == "image":
            if not source.image or (source.id, "image") not in read:
                raise ValueError("整理图片正文前须查看图像。")
            if not passage.transcription.strip() or passage.quote or passage.end_block:
                raise ValueError("图像须提供 transcription，不得填写已核验 quote 或 end_block。")
            pieces = [{"text": passage.transcription, "citation": {
                "source_id": source.id, "block_id": "image", "quote": "",
            }}]
        else:
            if passage.transcription:
                raise ValueError("文字材料须引用原文，不得用 transcription 改写。")
            ids = [b.id for b in source.blocks]
            try:
                start = ids.index(passage.start_block)
                end = ids.index(passage.end_block or passage.start_block)
            except ValueError:
                raise ValueError("整理正文的段落编号不存在。") from None
            if end < start or (passage.quote and start != end):
                raise ValueError("段落范围无效；quote 仅能摘取一个段落的连续原文。")
            pieces = []
            for block in source.blocks[start:end + 1]:
                if (source.id, block.id) not in read:
                    raise ValueError("整理正文前须读取所有引用段落。")
                text = passage.quote or block.text
                if text not in block.text:
                    raise ValueError("整理正文须保留原文措辞，quote 必须逐字匹配。")
                pieces.append({"text": text, "citation": {
                    "source_id": source.id, "block_id": block.id, "quote": text,
                }})
        parts.append({"layout": passage.layout, "pieces": pieces,
                      "transcribed": passage.start_block == "image"})
    old = documents.get(plan.document_id)
    if plan.append and old and (old["title"], old["version"]) != (plan.title, plan.version):
        raise ValueError("追加正文时标题与版本须一致；不同协议或版本请另建正文。")
    return {
        "id": plan.document_id, "title": plan.title, "version": plan.version,
        "scope_note": plan.scope_note,
        "parts": (old["parts"] if plan.append and old else []) + parts,
    }
