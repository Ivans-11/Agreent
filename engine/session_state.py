"""Serialize review state independently of the desktop view and archive container."""

from copy import deepcopy
import json
import base64
from hashlib import sha256
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, Field, TypeAdapter

from .agent import Agent
from .documents import DocumentPlan, organize
from .models import Review, Source, validate_citations
from .provider import ModelConfig, Provider


class ContextState(BaseModel):
    capacity: int = Field(ge=8192)
    reserve: int = Field(ge=0)
    input_limit: float = Field(gt=0, allow_inf_nan=False)
    scale: float = Field(gt=0, allow_inf_nan=False)
    summary: str
    prefix_length: int = Field(ge=0)
    compactions: int = Field(ge=0)


class Checkpoint(BaseModel):
    config: ModelConfig
    messages: list[dict]
    compacted_segments: list[list[dict]]
    read: list[tuple[str, str]]
    documents: dict[str, dict]
    tokens: int = Field(ge=0)
    token_estimated: bool
    guides_read: list[str]
    context: ContextState


class Coverage(BaseModel):
    source_id: str
    title: str
    read: int = Field(ge=0)
    total: int = Field(ge=0)
    completeness: str
    warnings: list[str]


class SavedResult(BaseModel):
    status: Literal["completed", "waiting"]
    review: Review | None = None
    question: str | None = None
    documents: list[dict]
    coverage: list[Coverage]
    tokens: int = Field(ge=0)
    estimated: bool


class MaterialReference(BaseModel):
    id: str
    title: str
    kind: str
    origin: str


class MaterialEntry(BaseModel):
    id: str
    kind: Literal["materials"]
    materials: list[MaterialReference]


class TextEntry(BaseModel):
    id: str
    kind: Literal["user", "notice"]
    text: str


class ResultEntry(BaseModel):
    id: str
    kind: Literal["assistant"]
    result: SavedResult


Conversation = TypeAdapter(
    list[Annotated[MaterialEntry | TextEntry | ResultEntry, Field(discriminator="kind")]]
)


class ViewState(BaseModel):
    question: str = Field(default="", max_length=6000)
    selected: str = ""
    showOriginal: bool = False
    expanded: bool = False


def checkpoint(agent):
    return deepcopy(
        {
            "config": agent.provider.config.model_dump(exclude={"api_key"}),
            "messages": agent.messages,
            "compacted_segments": agent.compacted_segments,
            "read": sorted(agent.read),
            "documents": agent.documents,
            "tokens": agent.tokens,
            "token_estimated": agent.token_estimated,
            "guides_read": sorted(agent.guides_read),
            "context": vars(agent.context),
        }
    )


def validate_documents(documents, sources, read):
    for key, document in documents.items():
        if key != document["id"]:
            raise ValueError("归档正文编号不一致。")
        passages = []
        for part in document["parts"]:
            for piece in part["pieces"]:
                c = piece["citation"]
                image = c["block_id"] == "image"
                if bool(part["transcribed"]) != image or (
                    not image and c["quote"] != piece["text"]
                ):
                    raise ValueError("归档正文与原文引用不一致。")
                passages.append(
                    {
                        "source_id": c["source_id"],
                        "start_block": c["block_id"],
                        "quote": "" if image else piece["text"],
                        "transcription": piece["text"] if image else "",
                        "markdown": piece.get("markdown", ""),
                        "layout": part["layout"],
                    }
                )
        organize(
            DocumentPlan(
                document_id=key,
                title=document["title"],
                version=document["version"],
                scope_note=document["scope_note"],
                passages=passages,
            ),
            sources,
            read,
            {},
        )


def restore_agent(raw, sources, emit):
    value = Checkpoint.model_validate(raw)
    value.config.api_key = ""  # Credentials always come from current local settings.
    agent = Agent(sources, Provider(value.config), emit)
    agent.read.update(value.read)
    available = {(s.id, b.id) for s in sources.values() for b in s.blocks}
    available |= {(s.id, "image") for s in sources.values() if s.image}
    if not agent.read <= available:
        raise ValueError("归档的已读记录指向缺失材料。")
    validate_documents(value.documents, sources, agent.read)
    for messages in [value.messages, *value.compacted_segments]:
        for i, message in enumerate(messages):
            role = message.get("role")
            if role not in {"system", "user", "assistant", "tool"} or (
                role == "system" and i != 0
            ):
                raise ValueError("归档上下文的消息格式无效。")
    agent.documents = value.documents
    agent.messages = value.messages
    agent.compacted_segments = value.compacted_segments
    if not agent.messages or agent.messages[0].get("role") != "system":
        raise ValueError("归档缺少可恢复的 Agent 上下文。")
    agent.messages[0] = {
        "role": "system",
        "content": Path(__file__).with_name("guidance.md").read_text(encoding="utf-8"),
    }
    agent.messages.append(
        {
            "role": "user",
            "content": json.dumps(
                {
                    "archive_restored": "这是从归档恢复的会话。材料、正文和先前工具结果保留；窗口编号、观察编号和历史操作授权已失效。只能读取保存的窗口文字和截图；需要继续操作时请用户重新选择窗口。不能重放历史动作。",
                    "state": agent.state_index(),
                },
                ensure_ascii=False,
            ),
        }
    )
    agent.tokens, agent.token_estimated = value.tokens, value.token_estimated
    agent.guides_read.update(value.guides_read)
    for field, data in value.context.model_dump().items():
        setattr(agent.context, field, data)
    # No observations, candidate IDs or OS bindings are restored.
    return agent


def snapshot(server, view):
    return {
        "sources": [
            {**s.model_dump(), "window_target": None, "original": s.original}
            for s in server.sources.values()
        ],
        "history": server.history,
        "conversation": server.conversation,
        "runs": server.runs,
        "agent": checkpoint(server.last_agent) if server.last_agent else None,
        "question": server.last_question,
        "result": server.last_result,
        "view": ViewState.model_validate(view).model_dump(),
    }


def restore(state, emit):
    sources = {}
    for raw in state["sources"]:
        source = Source.model_validate(raw)
        if source.id in sources or len({b.id for b in source.blocks}) != len(
            source.blocks
        ):
            raise ValueError("归档材料编号重复。")
        source.window_target = None
        if source.original:
            blob = source.original
            if not isinstance(blob.get("name"), str) or not isinstance(
                blob.get("data"), str
            ):
                raise ValueError("归档原文件信息无效。")
            raw_file = base64.b64decode(blob["data"].split(",", 1)[1], validate=True)
            if sha256(raw_file).hexdigest() != blob.get("sha256"):
                raise ValueError("归档原文件校验失败。")
        if source.image and not source.image.startswith(
            (
                "data:image/png;base64,",
                "data:image/jpeg;base64,",
                "data:image/webp;base64,",
            )
        ):
            raise ValueError("归档图像必须是内嵌的 PNG、JPEG 或 WebP。")
        sources[source.id] = source
    history = state["history"]
    if not isinstance(history, list) or any(
        not isinstance(h.get("user"), str) for h in history
    ):
        raise ValueError("归档对话记录无效。")
    history = [
        {
            "user": h["user"],
            "result": h["result"]
            if isinstance(h["result"], str)
            else Review.model_validate(h["result"]).model_dump(),
        }
        for h in history
    ]
    # Validate old outcomes too, so malformed archives never replace a live session.
    read = set()
    for run in state["runs"]:
        old_agent = restore_agent(run["checkpoint"], sources, emit)
        read.update(old_agent.read)
        if run.get("result"):
            old_result = SavedResult.model_validate(run["result"])
            if old_result.review and validate_citations(
                old_result.review, sources, old_agent.read
            ):
                raise ValueError("归档历史结论的依据无法核对。")
    conversation = Conversation.validate_python(state["conversation"])
    if len({entry.id for entry in conversation}) != len(conversation):
        raise ValueError("归档会话消息编号重复。")
    for entry in conversation:
        if isinstance(entry, ResultEntry):
            if entry.result.review and validate_citations(entry.result.review, sources, read):
                raise ValueError("归档会话结论的依据无法核对。")
            validate_documents({d["id"]: d for d in entry.result.documents}, sources, read)
    agent = restore_agent(state["agent"], sources, emit) if state["agent"] else None
    result = (
        SavedResult.model_validate(state["result"]).model_dump(exclude_none=True)
        if state["result"]
        else None
    )
    if result:
        validate_documents(
            {d["id"]: d for d in result["documents"]},
            sources,
            agent.read if agent else set(),
        )
    if result and result.get("review"):
        if not agent or validate_citations(
            Review.model_validate(result["review"]), sources, agent.read
        ):
            raise ValueError("归档审查结论的依据无法核对。")
    view = ViewState.model_validate(state["view"]).model_dump()
    question = state["question"]
    if not isinstance(question, str):
        raise ValueError("归档问题格式无效。")
    return sources, agent, result, history, state["runs"], question, view, [
        entry.model_dump(exclude_none=True) for entry in conversation
    ]
