from __future__ import annotations

import asyncio
import base64
from hashlib import sha256
from io import BytesIO
import ipaddress
from pathlib import Path
import socket
import ssl
from urllib.parse import urljoin, urlsplit, urlunsplit
import zipfile

import aiohttp
import certifi
from aiohttp.abc import AbstractResolver
from bs4 import BeautifulSoup
from docx import Document
from PIL import Image, ImageOps
from pypdf import PdfReader

from .models import Source, text_source

MAX_BYTES = 20 * 1024 * 1024


def public_url(url: str) -> str:
    parts = urlsplit(url.strip())
    if (
        parts.scheme not in {"http", "https"}
        or not parts.hostname
        or parts.username
        or parts.password
    ):
        raise ValueError("仅支持不含登录凭据的 HTTP(S) 网页链接。")
    if parts.port not in (None, 80, 443):
        raise ValueError("协议网页仅允许访问 80 / 443 端口。")
    try:
        address = ipaddress.ip_address(parts.hostname)
    except ValueError:
        if parts.hostname.lower() == "localhost" or parts.hostname.lower().endswith(
            (".local", ".localhost")
        ):
            raise ValueError("不能读取本机或局域网地址。")
    else:
        if not address.is_global:
            raise ValueError("不能读取本机、局域网或保留地址。")
    return urlunsplit((parts.scheme, parts.netloc, parts.path or "/", parts.query, ""))


class PublicResolver(AbstractResolver):
    """Validate DNS results and give these exact IPs to aiohttp (no second lookup)."""

    async def resolve(self, host, port=0, family=socket.AF_INET):
        records = await asyncio.get_running_loop().getaddrinfo(
            host, port, family=family, type=socket.SOCK_STREAM
        )
        result = []
        for fam, _, proto, _, address in records:
            ip = address[0]
            if not ipaddress.ip_address(ip).is_global:
                raise ValueError("网页地址解析到本机、局域网或保留地址，已停止读取。")
            result.append(
                dict(
                    hostname=host,
                    host=ip,
                    port=port,
                    family=fam,
                    proto=proto,
                    flags=socket.AI_NUMERICHOST,
                )
            )
        return result

    async def close(self):
        pass


async def fetch_url(url: str) -> Source:
    url = public_url(url)
    connector = aiohttp.TCPConnector(
        resolver=PublicResolver(),
        use_dns_cache=False,
        ssl=ssl.create_default_context(cafile=certifi.where()),
    )
    timeout = aiohttp.ClientTimeout(total=35)
    async with aiohttp.ClientSession(
        connector=connector,
        timeout=timeout,
        trust_env=False,
        cookie_jar=aiohttp.DummyCookieJar(),
    ) as client:
        for _ in range(6):
            async with client.get(
                url,
                allow_redirects=False,
                headers={"User-Agent": "AgreementReview/0.1"},
            ) as response:
                if response.status in (301, 302, 303, 307, 308):
                    url = public_url(urljoin(url, response.headers.get("Location", "")))
                    continue
                if response.status != 200:
                    raise ValueError(
                        f"网页返回 HTTP {response.status}。可在浏览器打开后提交正文、文件或截图。"
                    )
                data = bytearray()
                async for chunk in response.content.iter_chunked(65536):
                    data.extend(chunk)
                    if len(data) > MAX_BYTES:
                        raise ValueError("网页文件超过 20 MB，请下载后按需提交。")
                content_type = response.headers.get("Content-Type", "").lower()
                if "application/pdf" in content_type or bytes(data).startswith(b"%PDF"):
                    source = parse_file(bytes(data), "网页协议.pdf")
                    source.origin = url
                    return source
                if content_type and not any(
                    t in content_type for t in ("html", "text/plain", "xhtml")
                ):
                    raise ValueError("该链接不是 HTML、纯文本或 PDF，请下载后提交。")
                soup = BeautifulSoup(bytes(data), "html.parser")
                title = (
                    soup.title.get_text(strip=True)
                    if soup.title
                    else urlsplit(url).hostname
                )
                links = []
                for a in soup.find_all("a", href=True):
                    try:
                        target = public_url(urljoin(url, a["href"]))
                        if target != url and target not in links:
                            links.append(target)
                    except ValueError:
                        pass
                for tag in soup(
                    ["script", "style", "noscript", "nav", "header", "footer"]
                ):
                    tag.decompose()
                body = soup.find("main") or soup.find("article") or soup.body or soup
                text = body.get_text("\n\n", strip=True)
                if len(text) < 100:
                    from .web_tools import render_url

                    return await render_url(url)
                source = text_source(text, title or "网页协议", "url", url)
                from .models import original_blob

                source.original = original_blob(bytes(data), "page.html")
                source.links = links[:150]
                source.warnings.append(
                    "网页正文已提取；无法据此确认附件、登录内容或动态加载内容齐全。"
                )
                return source
    raise ValueError("网页跳转过多，已停止读取。")


def image_source(data: bytes, name: str) -> Source:
    with Image.open(BytesIO(data)) as original:
        if original.width * original.height > 30_000_000:
            raise ValueError("图片像素过大，请裁剪后提交。")
        image = ImageOps.exif_transpose(original).convert("RGB")
        image.thumbnail((2400, 2400))
        output = BytesIO()
        image.save(output, format="JPEG", quality=90)
    return Source(
        title=name[:180],
        kind="image",
        sha256=sha256(data).hexdigest(),
        blocks=[],
        image="data:image/jpeg;base64," + base64.b64encode(output.getvalue()).decode(),
        completeness="partial",
        warnings=[
            "图像可能只是协议节选。图像文字由模型识别，需核对金额、否定词和适用条件。"
        ],
    )


def parse_file(data: bytes, name: str) -> Source:
    from .models import original_blob

    source = _parse_file(data, name)
    source.original = original_blob(data, name)
    return source


def _parse_file(data: bytes, name: str) -> Source:
    if len(data) > MAX_BYTES:
        raise ValueError("单个文件上限为 20 MB。")
    suffix = Path(name).suffix.lower()
    if suffix in {".png", ".jpg", ".jpeg", ".webp"}:
        return image_source(data, name)
    if suffix in {".txt", ".md"}:
        for encoding in ("utf-8-sig", "gb18030"):
            try:
                return text_source(data.decode(encoding), name, "file")
            except UnicodeDecodeError:
                continue
        raise ValueError("无法识别文字编码，请另存为 UTF-8 文本。")
    if suffix == ".pdf":
        reader = PdfReader(BytesIO(data))
        if reader.is_encrypted:
            raise ValueError("PDF 已加密，请解密后提交。")
        if len(reader.pages) > 300:
            raise ValueError("PDF 超过 300 页，请先选择需要审查的部分。")
        pages = [
            (i + 1, page.extract_text() or "") for i, page in enumerate(reader.pages)
        ]
        text = "\n\n".join(content for _, content in pages)
        if not text.strip():
            raise ValueError(
                "此 PDF 没有可提取文字。请将需要审查的页导出为图片后提交。"
            )
        source = text_source(text, name, "pdf", pages=pages)
        empty = [str(i) for i, content in pages if not content.strip()]
        if empty:
            source.completeness = "partial"
            source.warnings.append(
                "以下页未提取到文字，请补充图片：" + ", ".join(empty)
            )
        source.warnings.append(
            "PDF 阅读顺序可能受多栏与表格排版影响，重要内容请对照原文件。"
        )
        return source
    if suffix == ".docx":
        with zipfile.ZipFile(BytesIO(data)) as archive:
            if sum(x.file_size for x in archive.infolist()) > 60 * 1024 * 1024:
                raise ValueError("DOCX 解压后过大，请精简后提交。")
        document = Document(BytesIO(data))
        parts = []
        for item in document.iter_inner_content():
            if hasattr(item, "rows"):
                parts.extend(" | ".join(c.text for c in row.cells) for row in item.rows)
            else:
                parts.append(item.text)
        for section in document.sections:
            parts.extend(
                p.text for p in [*section.header.paragraphs, *section.footer.paragraphs]
            )
        source = text_source("\n\n".join(parts), name, "docx")
        source.warnings.append(
            "读取正文、表格及页眉页脚；图片、批注和修订内容可能不完整。"
        )
        return source
    raise ValueError("支持 TXT、MD、PDF、DOCX、PNG、JPEG 和 WebP。")
