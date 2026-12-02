"""One lifecycle for disposable parsers, native adapters and browser processes."""

import asyncio
import json
import os
import signal
import subprocess
import sys


async def stop_process(process):
    if process.returncode is not None:
        return
    if sys.platform == "win32":
        # Kill the selected child tree, including Chromium's driver/browser children.
        killer = await asyncio.create_subprocess_exec(
            "taskkill",
            "/PID",
            str(process.pid),
            "/T",
            "/F",
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
        await killer.wait()
        if process.returncode is None:
            try:
                process.kill()
            except ProcessLookupError:
                pass
    else:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    await process.wait()


async def run_worker(module, flag, params, timeout=40, env=None):
    args = [flag] if getattr(sys, "frozen", False) else ["-m", module]
    options = (
        {
            "creationflags": subprocess.CREATE_NEW_PROCESS_GROUP
            | subprocess.CREATE_NO_WINDOW
        }
        if sys.platform == "win32"
        else {"start_new_session": True}
    )
    process = await asyncio.create_subprocess_exec(
        sys.executable,
        *args,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        env={**os.environ, **(env or {})},
        **options,
    )
    try:
        async with asyncio.timeout(timeout):
            output, _ = await process.communicate(json.dumps(params).encode())
        try:
            result = json.loads(output)
        except (ValueError, UnicodeDecodeError):
            raise ValueError("读取工具未正常返回，请换一种输入方式重试。") from None
        if "error" in result:
            raise ValueError(result["error"])
        return result
    finally:
        await stop_process(process)
