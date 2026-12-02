"""Validate optional presentation without replacing the original citation text."""

import re
from itertools import chain
from urllib.parse import urlsplit

from markdown_it import MarkdownIt


def parse(value):
    return MarkdownIt("commonmark").enable(["table", "strikethrough"]).parse(value)


def tokens(nodes):
    for node in nodes:
        yield node
        yield from tokens(node.children or [])


def visible(nodes):
    return "".join(
        node.content
        for node in tokens(nodes)
        if node.type in {"text", "code_inline", "code_block", "fence"}
    )


def compact(value):
    return re.sub(r"\s+", "", value)


def validate_markdown(markdown, original, source):
    parsed = parse(markdown)
    if compact(visible(parsed)) not in {
        compact(original),
        compact(visible(parse(original))),
    }:
        raise ValueError("Markdown 只能调整排版，不得增删或改写原文措辞。")
    links = set()
    for node in tokens(parsed):
        if node.type in {"html_inline", "html_block", "image"}:
            raise ValueError("正文 Markdown 不支持 HTML 或嵌入图片。")
        if node.type == "link_open":
            url = node.attrGet("href") or ""
            address = urlsplit(url)
            if (
                address.scheme not in {"http", "https"}
                or not address.netloc
                or address.username
                or address.password
            ):
                raise ValueError("Markdown 链接须使用当前材料中的完整 HTTP(S) 地址。")
            links.add(url)
    # Check metadata first; most passages need no extra source parsing.
    allowed = set(source.links)
    for text in chain([original], (block.text for block in source.blocks)):
        if links <= allowed:
            break
        if "http" not in text:
            continue
        allowed.update(re.findall(r"https?://[^\s<>\[\]（）]+", text))
        allowed.update(
            node.attrGet("href")
            for node in tokens(parse(text))
            if node.type == "link_open"
        )
    if not links <= allowed:
        raise ValueError("Markdown 链接须来自当前材料，不得编造地址。")
