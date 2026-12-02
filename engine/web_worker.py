"""Disposable browser renderer. All HTTP traffic is fulfilled by a pinned-IP public fetcher."""

import asyncio
import json
import os
import sys
import ssl
from urllib.parse import urljoin

import aiohttp
import certifi
from playwright.async_api import async_playwright

from .sources import PublicResolver, public_url


async def render(url):
    url = public_url(url)
    connector = aiohttp.TCPConnector(
        resolver=PublicResolver(),
        use_dns_cache=False,
        ssl=ssl.create_default_context(cafile=certifi.where()),
    )
    total_bytes = 0
    requests = 0
    main_status = None
    async with aiohttp.ClientSession(
        connector=connector,
        trust_env=False,
        cookie_jar=aiohttp.DummyCookieJar(),
        timeout=aiohttp.ClientTimeout(total=15),
    ) as http:
        async with async_playwright() as p:
            executable = os.environ.get("AGREEMENT_BROWSER_PATH")
            browser = await p.chromium.launch(
                headless=True,
                executable_path=executable,
                chromium_sandbox=True,
                args=[
                    "--disable-background-networking",
                    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
                ],
            )
            context = await browser.new_context(
                service_workers="block", accept_downloads=False
            )
            await context.add_init_script("""for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
                Object.defineProperty(globalThis, name, {value: undefined, configurable: false, writable: false});
            }""")
            await context.route_web_socket("**/*", lambda websocket: websocket.close())

            async def route_request(route):
                nonlocal total_bytes, requests, main_status
                requests += 1
                request = route.request
                if (
                    requests > 120
                    or request.method != "GET"
                    or request.resource_type in {"image", "media", "font"}
                ):
                    await route.abort()
                    return
                try:
                    target = public_url(request.url)
                    async with http.get(
                        target,
                        allow_redirects=False,
                        headers={"User-Agent": "AgreementReview/0.1"},
                    ) as response:
                        if (
                            request.is_navigation_request()
                            and request.frame == request.frame.page.main_frame
                        ):
                            main_status = response.status
                        headers = {
                            "content-type": response.headers.get(
                                "Content-Type", "application/octet-stream"
                            )
                        }
                        if response.status in (301, 302, 303, 307, 308):
                            headers["location"] = public_url(
                                urljoin(target, response.headers.get("Location", ""))
                            )
                        data = bytearray()
                        async for chunk in response.content.iter_chunked(65536):
                            total_bytes += len(chunk)
                            data.extend(chunk)
                            if (
                                len(data) > 8 * 1024 * 1024
                                or total_bytes > 30 * 1024 * 1024
                            ):
                                raise ValueError("网页加载内容超限")
                        # Browser enforces same-origin and CORS using only explicit upstream headers.
                        for key in (
                            "access-control-allow-origin",
                            "access-control-allow-methods",
                            "access-control-allow-headers",
                        ):
                            if key in response.headers:
                                headers[key] = response.headers[key]
                        await route.fulfill(
                            status=response.status, headers=headers, body=bytes(data)
                        )
                except Exception:
                    await route.abort()

            await context.route("**/*", route_request)
            page = await context.new_page()
            await page.goto(url, wait_until="domcontentloaded", timeout=30000)
            # Wait for script-rendered policy text, without waiting forever for tracking endpoints.
            try:
                await page.wait_for_function(
                    "document.body && document.body.innerText.trim().length > 500",
                    timeout=10000,
                )
            except Exception:
                pass
            frames = []
            for frame in page.frames[:8]:
                try:
                    public_url(frame.url)
                    frames.append(
                        await frame.evaluate("""() => ({url:location.href,title:document.title,
                        html:document.documentElement.outerHTML,
                        text:document.body?.innerText || '',links:Array.from(document.querySelectorAll('a[href]')).map(a=>a.href)})""")
                    )
                except Exception:
                    continue
            await browser.close()
    if main_status is not None and main_status >= 400:
        raise ValueError(
            f"网页返回 HTTP {main_status}，请在浏览器打开后提交正文或截图。"
        )
    text_parts = []
    links = []
    for frame in frames:
        if frame["text"].strip() and frame["text"] not in text_parts:
            text_parts.append(frame["text"])
        for target in frame["links"]:
            try:
                target = public_url(target)
                if target not in links:
                    links.append(target)
            except ValueError:
                pass
    text = "\n\n".join(text_parts)
    if len(text.strip()) < 100:
        raise ValueError(
            "浏览器解析后仍无足够正文。页面可能需要登录、验证或用户选择，请提交正文或截图。"
        )
    if len(text) > 600000:
        raise ValueError("网页正文超过 60 万字符，请缩小范围后提交。")
    return {
        "title": frames[0]["title"] if frames else "网页协议",
        "origin": frames[0]["url"] if frames else url,
        "text": text,
        "links": links[:150],
        "frames": frames,
    }


async def main():
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        request = json.loads(sys.stdin.readline())
        async with asyncio.timeout(50):
            result = await render(request["url"])
    except ValueError as exc:
        result = {"error": str(exc)}
    except Exception:
        result = {
            "error": "动态网页解析失败。请确认已安装浏览器组件，或改用正文、文件或截图。"
        }
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    asyncio.run(main())
