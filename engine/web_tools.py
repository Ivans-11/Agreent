from tempfile import TemporaryDirectory

from .models import text_source
from .workers import run_worker


async def render_url(url):
    with TemporaryDirectory(prefix="agreement-browser-") as temporary:
        data = await run_worker(
            "engine.web_worker",
            "--render-url",
            {"url": url},
            timeout=55,
            env={"TMPDIR": temporary, "TEMP": temporary, "TMP": temporary},
        )
    source = text_source(data["text"], data["title"], "url", data["origin"])
    source.links = data["links"]
    source.warnings.append(
        "使用隔离浏览器取得当前可见文字；未登录、未点击接受或选择地区，隐藏内容及附件可能不完整。"
    )
    return source
