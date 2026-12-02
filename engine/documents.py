"""Render the agent's organization plan using verified, immutable source passages."""

from typing import Literal

from pydantic import BaseModel, Field
from .document_markdown import validate_markdown


class Passage(BaseModel):
    source_id: str = Field(description="原始材料 ID，不是整理正文 ID。")
    start_block: str = Field(description="已读文字块 ID；图片填 image。")
    end_block: str = Field(
        default="",
        description="连续文字块范围的末块 ID（含）；留空表示只取 start_block。",
    )
    quote: str = Field(
        default="",
        description="可选：单个文字块内的连续逐字摘录；留空使用整块。不能跨块或用于图片。",
    )
    transcription: str = Field(
        default="",
        description="仅图片填写转写正文，展示时标为未逐字核验；文字材料留空。",
    )
    markdown: str = Field(
        default="",
        description="可选的 Markdown 排版，支持标题、强调、列表、表格、引用和链接；只改变格式，不增删措辞。仅用于单个文字块或图片转写，跨块范围须拆为多个 passage。链接须来自该材料 links 或原文，不可编造；不支持 HTML、图片或相对链接。填写时优先按此格式展示，quote 仍须是逐字原文。",
    )
    layout: Literal["heading", "paragraphs", "list", "table_row"] = Field(
        default="paragraphs",
        description="排版：标题、段落、列表或表格一行。表格行每个引用块对应一个单元格，不确定关系时使用段落。",
    )


class DocumentPlan(BaseModel):
    document_id: str = Field(
        min_length=1,
        max_length=100,
        description="由你指定的稳定正文 ID；同一协议版本复用，不同协议或版本另建。",
    )
    title: str = Field(min_length=1, max_length=200)
    version: str = ""
    scope_note: str = Field(
        default="", description="说明实际整理范围与缺失部分；追加时也须描述累计范围。"
    )
    append: bool = Field(
        default=False,
        description="true 在末尾追加（标题、版本须一致）；false 替换全文，不是局部修改。",
    )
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
                raise ValueError(
                    "图像须提供 transcription，不得填写已核验 quote 或 end_block。"
                )
            pieces = [
                {
                    "text": passage.transcription,
                    "citation": {
                        "source_id": source.id,
                        "block_id": "image",
                        "quote": "",
                    },
                }
            ]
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
            for block in source.blocks[start : end + 1]:
                if (source.id, block.id) not in read:
                    raise ValueError("整理正文前须读取所有引用段落。")
                text = passage.quote or block.text
                if text not in block.text:
                    raise ValueError("整理正文须保留原文措辞，quote 必须逐字匹配。")
                pieces.append(
                    {
                        "text": text,
                        "citation": {
                            "source_id": source.id,
                            "block_id": block.id,
                            "quote": text,
                        },
                    }
                )
        if passage.markdown:
            if len(pieces) != 1:
                raise ValueError("Markdown 排版须对应单个文字块；请拆为多个 passage。")
            validate_markdown(passage.markdown, pieces[0]["text"], source)
            pieces[0]["markdown"] = passage.markdown
        parts.append(
            {
                "layout": passage.layout,
                "pieces": pieces,
                "transcribed": passage.start_block == "image",
            }
        )
    old = documents.get(plan.document_id)
    if (
        plan.append
        and old
        and (old["title"], old["version"]) != (plan.title, plan.version)
    ):
        raise ValueError("追加正文时标题与版本须一致；不同协议或版本请另建正文。")
    return {
        "id": plan.document_id,
        "title": plan.title,
        "version": plan.version,
        "scope_note": plan.scope_note,
        "parts": (old["parts"] if plan.append and old else []) + parts,
    }


def read_document(documents, document_id, start, count):
    if (
        type(start) is not int
        or type(count) is not int
        or start < 0
        or not 1 <= count <= 12
    ):
        raise ValueError("start 须非负，count 须为 1–12。")
    document = documents[document_id]
    # A part can contain an entire agreement; paginate pieces, not whole parts.
    pieces = [
        {
            "part": index,
            "layout": part["layout"],
            "transcribed": part["transcribed"],
            **piece,
        }
        for index, part in enumerate(document["parts"])
        for piece in part["pieces"]
    ]
    return {
        "document_id": document_id,
        "title": document["title"],
        "pieces": pieces[start : start + count],
        "next": start + len(pieces[start : start + count]),
        "total": len(pieces),
    }
