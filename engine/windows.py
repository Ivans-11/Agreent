"""Window-scoped observation and reading actions shared by the platform adapters."""

import sys
import time

from .window_policy import observation, validate_action


def list_windows():
    if sys.platform == "darwin":
        from .window_macos import list_windows as native_list
    elif sys.platform == "win32":
        from .window_win32 import list_windows as native_list
    else:
        raise ValueError("窗口读取仅支持 macOS 和 Windows。")
    return {"windows": native_list()}


def window_number(identifier: str) -> int:
    parts = identifier.split(":")
    if len(parts) < 2 or parts[0] != "window" or not parts[1].isdigit():
        raise ValueError("窗口标识无效，请重新选择窗口。")
    return int(parts[1])


def adapter(target, bind=False):
    if sys.platform == "darwin":
        from .window_macos import MacWindow

        return MacWindow(target, bind)
    if sys.platform == "win32":
        from .window_win32 import WindowsWindow

        return WindowsWindow(target, bind)
    raise ValueError(
        "连续窗口读取面向 Windows / macOS。当前系统请提交文字、文件或截图。"
    )


def operate(
    target,
    *,
    bind=False,
    scroll=False,
    action=None,
    expected=None,
    element_id=None,
    screenshot=False,
    visual=None,
    expected_image=None,
    expected_title=None,
    focus_window=False,
):
    if bind and (action or scroll or visual):
        raise ValueError("绑定窗口时不能执行操作。")
    if screenshot and target.get("allow_capture") is not True:
        raise ValueError("用户未允许继续截取这个窗口。")
    native = adapter(target, bind)
    if expected_title is not None and native.binding["title"] != expected_title:
        raise ValueError("目标协议页面已变化，请重新发现窗口后读取。")
    if focus_window and screenshot and target.get("allow_interact"):
        native.focus()
        native = adapter(target)
    before, controls = observation(native)
    if visual:
        from .window_visual import validate_point
        from .window_capture import capture

        if not screenshot or not target.get("allow_capture"):
            raise ValueError("截图操作需要截图授权及最新观察。")
        if before["fingerprint"] != expected:
            raise ValueError("窗口位置或内容已变化，请重新观察。")
        if not native.is_foreground():
            raise ValueError("目标窗口当前未置前，请重新截图观察后操作。")
        point = validate_point(
            target, visual, expected_image, capture(native.binding), native.bounds
        )
        action = visual["action"]
    if scroll:
        action = "scroll_down"
        options = [c for c in before["controls"] if action in c["actions"]]
        if len(options) != 1:
            raise ValueError(
                "无法唯一确定滚动区域，请先 observe_window，再指定控件滚动。"
            )
        element_id, expected = options[0]["id"], before["fingerprint"]
    if action:
        if not visual:
            element = validate_action(
                target, before, controls, action, expected, element_id
            )
        if visual:
            native.point_act(point, action)
        else:
            native.act(element, action)
        # A bounded wait for asynchronously expanded or navigated content; observe again if still loading.
        time.sleep(0.35)
        try:
            native = adapter({**target, **before["binding"]})
            state, _ = observation(native)
        except Exception:
            # Never retry an action merely because its post-read failed.
            return {
                "acted": True,
                "action": action,
                "binding": before["binding"],
                "read_error": "操作已执行，但重新读取失败。请先重新观察，不要重复点击。",
            }
        state["acted"] = True
        state["action"] = action
    else:
        state = before
    if screenshot:
        try:
            from .window_capture import capture

            state["image"] = capture(state["binding"])
            checked, _ = observation(adapter({**target, **state["binding"]}))
            if checked["fingerprint"] != state["fingerprint"]:
                state.pop("image", None)
                state["image_error"] = "截图期间界面发生变化，请重新观察。"
        except ValueError as exc:
            state["image_error"] = str(exc)
    return state
