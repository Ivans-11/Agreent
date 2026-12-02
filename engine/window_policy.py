"""Shared limits and validation for native, window-scoped reading actions."""

import hashlib
import json
import re

MAX_NODES = 1800
MAX_CONTROLS = 80
BLOCKED = re.compile(
    r"同意|接受|确认|支付|购买|删除|注销|注册|登录|登陆|提交|安装|下载|开通|解除|发送|保存|退出|关闭账户|"
    r"\b(accept|agree|confirm|pay|purchase|subscribe|renew|refund|delete|sign\s*(in|up)|log\s*in|submit|install|download|authorize|send|save|quit)\b",
    re.I,
)
DOCUMENT = re.compile(
    r"协议|条款|隐私|政策|许可|规则|\b(terms|privacy|policy|policies|agreement|licen[cs]e)\b",
    re.I,
)
NAVIGATION = re.compile(
    r"^(展开全文|显示全文|查看全文|展开|收起|更多条款|下一页|上一页|返回|返回协议|next(?: page)?|previous(?: page)?|back|read more|show more|expand|collapse)$",
    re.I,
)


def digest(value):
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()


def reading_actions(role, label, supported, enabled=True):
    if not enabled:
        return []
    if role == "scroll":
        return [a for a in ("scroll_down", "scroll_up") if a in supported]
    # An unlabelled image or coordinate is not a reliable reading-only target.
    if (
        role not in {"button", "link", "disclosure", "tab"}
        or not label
        or BLOCKED.search(label)
    ):
        return []
    if not DOCUMENT.search(label) and not NAVIGATION.fullmatch(label.strip()):
        return []
    return [a for a in ("click", "expand", "collapse") if a in supported]


def rect_inside(rect, bounds):
    x, y, w, h = rect
    bx, by, bw, bh = bounds
    return (
        w > 0
        and h > 0
        and bx <= x
        and by <= y
        and x + w <= bx + bw + 2
        and y + h <= by + bh + 2
    )


def observation(adapter):
    controls = []
    native = {}
    for item, element in adapter.controls():
        if len(controls) >= MAX_CONTROLS:
            break
        if not rect_inside(item["rect"], adapter.bounds):
            continue
        actions = reading_actions(
            item["role"], item["label"], item["supported"], item["enabled"]
        )
        if not actions:
            continue
        control = {
            "id": f"c{len(controls) + 1}",
            "role": item["role"],
            "label": item["label"][:160],
            "actions": actions,
            "rect": item["rect"],
        }
        controls.append(control)
        native[control["id"]] = (control, element)
    text, limited = adapter.text()
    state = {
        "binding": adapter.binding,
        "bounds": adapter.bounds,
        "text": text[:600000],
        "controls": controls,
        "limited": limited or len(text) > 600000 or len(controls) >= MAX_CONTROLS,
        "text_limited": limited or len(text) > 600000,
    }
    if hasattr(adapter, "page_url"):
        state["page_url"] = adapter.page_url()
    state["fingerprint"] = digest(state)
    return state, native


def check_action(target, action):
    if action in {"scroll_down", "scroll_up"}:
        if target.get("allow_scroll") is not True:
            raise ValueError("用户未允许滚动此窗口。")
    elif action in {"click", "expand", "collapse"}:
        if target.get("allow_interact") is not True:
            raise ValueError("用户未允许点击或展开协议控件。")
    else:
        raise ValueError("不支持此窗口操作；只允许协议阅读相关操作。")


def validate_action(target, state, native, action, expected, element_id):
    check_action(target, action)
    if not isinstance(expected, str) or expected != state["fingerprint"]:
        raise ValueError("窗口内容或位置已变化，请重新观察后再操作。")
    if element_id not in native:
        raise ValueError("目标控件已失效或不属于本次观察。")
    control, element = native[element_id]
    if action not in control["actions"]:
        raise ValueError("此控件不允许该阅读操作。")
    return element
