"""Explicit real-provider check. Credentials are read from env, never printed."""

import asyncio
import json
import os
from pathlib import Path
import sys

from engine.agent import Agent
from engine.provider import ModelConfig, Provider
from engine.sources import parse_file


async def main():
    if len(sys.argv) < 2:
        raise SystemExit(
            "用法：python scripts/live-review.py 协议文件 [问题]；先配置 AGREEMENT_BASE_URL、AGREEMENT_MODEL、AGREEMENT_API_KEY。材料将发往该服务。"
        )
    base_url, model = (
        os.environ.get("AGREEMENT_BASE_URL", ""),
        os.environ.get("AGREEMENT_MODEL", ""),
    )
    if not base_url or not model:
        raise SystemExit("尚未配置 AGREEMENT_BASE_URL 和 AGREEMENT_MODEL。")
    source = parse_file(Path(sys.argv[1]).read_bytes(), Path(sys.argv[1]).name)
    config = ModelConfig(
        base_url=base_url,
        model=model,
        api_key=os.environ.get("AGREEMENT_API_KEY", ""),
        wire_api=os.environ.get("AGREEMENT_WIRE_API", "chat"),
        reasoning_effort=os.environ.get("AGREEMENT_REASONING_EFFORT", ""),
    )

    async def emit(event, data):
        if event == "progress":
            print(data["message"], file=sys.stderr)

    async with asyncio.timeout(240):
        result = await Agent({source.id: source}, Provider(config), emit).run(
            sys.argv[2] if len(sys.argv) > 2 else "", []
        )
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
