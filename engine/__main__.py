"""Shared entry point for source execution and packaged engines."""

import asyncio
import sys
from .server import Server


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    if mode == "--render-url":
        from .web_worker import main as render

        asyncio.run(render())
    elif mode == "--pdf-pages":
        from .pdf_worker import main as render_pdf

        render_pdf()
    elif mode == "--window-operation":
        from .window_worker import main as window

        window()
    elif mode == "--parse-file":
        from .parse_worker import main as parse

        parse()
    else:
        asyncio.run(Server().serve())


if __name__ == "__main__":
    main()
