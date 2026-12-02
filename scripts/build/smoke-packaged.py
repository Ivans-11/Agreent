"""Validate a frozen engine from outside the source directory, without app dependencies."""

import json
from pathlib import Path
import subprocess
import sys
import tempfile

binary = Path(
    sys.argv[1]
    if len(sys.argv) > 1
    else "build/engine/agreement-engine" + (".exe" if sys.platform == "win32" else "")
).resolve()
for item in binary.parent.rglob("*"):
    if item.is_symlink():
        assert item.resolve().is_relative_to(binary.parent), (
            f"Packaged engine link escapes its directory: {item}"
        )
        assert item.exists(), f"Broken packaged engine link: {item}"
with tempfile.TemporaryDirectory() as directory:
    source = Path(directory) / "协议.txt"
    source.write_text("取消续费后，剩余会员期限继续有效。", encoding="utf-8")
    process = subprocess.Popen(
        [str(binary)],
        cwd=directory,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
        encoding="utf-8",
    )
    try:
        assert json.loads(process.stdout.readline())["event"] == "ready"
        for identifier, method, params in [
            ("ping", "ping", {}),
            ("file", "add_file", {"path": str(source)}),
            ("clear", "clear", {}),
        ]:
            process.stdin.write(
                json.dumps({"id": identifier, "method": method, "params": params})
                + "\n"
            )
            process.stdin.flush()
            reply = json.loads(process.stdout.readline())
            while "event" in reply:
                reply = json.loads(process.stdout.readline())
            assert reply.get("id") == identifier, reply
            assert "result" in reply, reply
            if identifier == "file":
                assert reply["result"]["blocks"][0]["text"] == source.read_text(
                    encoding="utf-8"
                )
        process.stdin.close()
        assert process.wait(timeout=10) == 0
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()
print(
    "PASS: packaged engine ready, file worker and cleanup; ran outside source directory."
)
