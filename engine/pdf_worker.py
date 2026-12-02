"""Render only explicitly selected PDF pages, in an interruptible subprocess."""

from io import BytesIO
import json
from pathlib import Path
import sys

from .sources import MAX_BYTES, image_source
from .models import original_blob


def render_pages(filename, pages):
    import pypdfium2 as pdfium

    if (
        not isinstance(pages, list)
        or not 1 <= len(pages) <= 5
        or any(type(p) is not int or p < 1 for p in pages)
    ):
        raise ValueError("每次请选择 1–5 个有效页码。")
    path = Path(filename)
    if path.suffix.lower() != ".pdf" or path.stat().st_size > MAX_BYTES:
        raise ValueError("请选择不超过 20 MB 的 PDF。")
    sources = []
    original = original_blob(path.read_bytes(), path.name)
    with pdfium.PdfDocument(str(path)) as doc:
        if any(p > len(doc) for p in pages):
            raise ValueError(f"此 PDF 共 {len(doc)} 页，所选页码超出范围。")
        for number in dict.fromkeys(pages):
            page = doc[number - 1]
            try:
                width, height = page.get_size()
                scale = min(2, 2400 / max(width, height))
                bitmap = page.render(scale=scale)
                try:
                    out = BytesIO()
                    bitmap.to_pil().save(out, "PNG")
                    source = image_source(
                        out.getvalue(), f"{path.name} · 第 {number} 页"
                    )
                    source.warnings.append(
                        f"仅提交 PDF 第 {number}/{len(doc)} 页，其他页面未纳入审查。"
                    )
                    sources.append({**source.model_dump(), "original": original})
                finally:
                    bitmap.close()
            finally:
                page.close()
    return sources


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        request = json.loads(sys.stdin.readline())
        sources = render_pages(request["path"], request["pages"])
        original = sources[0]["original"]
        for source in sources:
            source.pop("original")
        result = {"sources": sources, "original": original}
    except ValueError as exc:
        result = {"error": str(exc)[:1000]}
    except Exception:
        result = {"error": "PDF 页面转换失败，请检查文件或直接提交截图。"}
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
