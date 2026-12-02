"""Run native accessibility actions against the explicitly supplied disposable fixture."""

import json
import os
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine.windows import operate as native_operate, window_number


def operate(target, **kwargs):
    executable = os.environ.get("AGREEMENT_TEST_ENGINE")
    if not executable:
        return native_operate(target, **kwargs)
    process = subprocess.run(
        [executable, "--window-operation"],
        input=json.dumps({"target": target, **kwargs}) + "\n",
        text=True,
        capture_output=True,
        timeout=20,
        check=True,
    )
    result = json.loads(process.stdout)
    if result.get("error"):
        raise ValueError(result["error"])
    return result


request = json.loads(sys.stdin.read())
bound = operate(
    {"handle": window_number(request["id"]), "title": request["title"]}, bind=True
)
target = {
    **bound["binding"],
    "allow_interact": True,
    "allow_scroll": True,
    "allow_capture": True,
}


def click(state, label):
    selected = next((c for c in state["controls"] if c["label"] == label), None)
    if not selected:
        raise ValueError(f"未发现 {label}，可用控件：{state['controls']}")
    return operate(
        target, action="click", expected=state["fingerprint"], element_id=selected["id"]
    )


assert not any("同意" in c["label"] for c in bound["controls"])
opened = click(bound, "用户协议")
assert (
    "剩余会员" in opened["text"]
    and opened["binding"]["title"] != bound["binding"]["title"]
)
expanded = click(opened, "展开全文")
assert "到期前24小时" in expanded["text"]
try:
    click(opened, "展开全文")
except ValueError as exc:
    assert "变化" in str(exc)
else:
    raise AssertionError("Stale observation was not rejected")
scrolls = [c for c in expanded["controls"] if "scroll_down" in c["actions"]]
assert scrolls, "Fixture must expose a scroll area"
if scrolls:
    expanded = operate(
        target,
        action="scroll_down",
        expected=expanded["fingerprint"],
        element_id=scrolls[0]["id"],
    )
captured = operate(target, screenshot=True)
assert captured.get("image") or captured.get("image_error")
print(
    json.dumps(
        {
            "clicked": True,
            "expanded": True,
            "stale_rejected": True,
            "native_scroll": bool(scrolls),
            "screenshot": bool(captured.get("image")),
            "screenshot_error": captured.get("image_error", ""),
        },
        ensure_ascii=False,
    )
)
