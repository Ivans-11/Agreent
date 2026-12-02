"""Scoped accessibility adapters. No generic click, keyboard or shell is exposed."""

from __future__ import annotations

from collections import deque
import sys


def window_number(identifier: str) -> int:
    parts = identifier.split(":")
    if len(parts) < 2 or parts[0] != "window" or not parts[1].isdigit():
        raise ValueError("窗口标识无效，请重新选择窗口。")
    return int(parts[1])


def win_target(target, bind=False, scroll=False):
    import ctypes
    from ctypes import wintypes
    from pywinauto import Desktop

    handle = target["handle"]
    user32 = ctypes.windll.user32
    user32.IsWindow.argtypes = [wintypes.HWND]
    user32.GetWindowThreadProcessId.argtypes = [
        wintypes.HWND,
        ctypes.POINTER(wintypes.DWORD),
    ]
    if not user32.IsWindow(handle):
        raise ValueError("所选窗口已经关闭。")
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(handle, ctypes.byref(pid))
    wrapper = Desktop(backend="uia").window(handle=handle).wrapper_object()
    title = wrapper.window_text()
    if title != target["title"] or (not bind and pid.value != target["pid"]):
        raise ValueError("窗口身份发生变化，请重新选择。")
    if not wrapper.is_visible():
        raise ValueError("所选窗口当前不可见，请先恢复窗口。")
    binding = {"handle": handle, "pid": pid.value, "title": title}
    nodes = [wrapper]
    queue = deque([(wrapper, 0)])
    while queue and len(nodes) < 1800:
        node, depth = queue.popleft()
        if depth >= 16:
            continue
        for child in node.children()[:250]:
            nodes.append(child)
            queue.append((child, depth + 1))
            if len(nodes) >= 1800:
                break
    if scroll:
        scrollable = []
        for node in nodes:
            try:
                if node.iface_scroll.CurrentVerticallyScrollable:
                    scrollable.append(node)
            except Exception:
                continue
        if len(scrollable) != 1:
            raise ValueError(
                "无法唯一确定协议滚动区域。请手动滚动后重新读取，或提交文件。"
            )
        scrollable[0].iface_scroll.Scroll(
            2, 3
        )  # UIA: horizontal NoAmount, vertical LargeIncrement
        return {"binding": binding, "scrolled": True}
    lines = []
    for node in nodes:
        if getattr(node.element_info, "control_type", "") not in {
            "Text",
            "Document",
            "Edit",
        }:
            continue
        try:
            if node.element_info.element.CurrentIsPassword:
                continue
        except Exception:
            continue
        text = ""
        try:
            text = node.iface_text.DocumentRange.GetText(200000)
        except Exception:
            text = node.window_text()
        if text and text not in lines:
            lines.append(text)
    text = "\n\n".join(lines)
    return {
        "binding": binding,
        "text": text[:600000],
        "limited": len(nodes) >= 1800 or len(text) > 600000,
    }


def mac_target(target, bind=False, scroll=False):
    import ApplicationServices as AX
    import Quartz

    if not AX.AXIsProcessTrusted():
        raise ValueError(
            "需要辅助功能权限。请在系统设置 → 隐私与安全性 → 辅助功能中允许本应用后重试；也可使用截图。"
        )
    entries = (
        Quartz.CGWindowListCopyWindowInfo(
            Quartz.kCGWindowListOptionOnScreenOnly, Quartz.kCGNullWindowID
        )
        or []
    )
    entry = next(
        (
            e
            for e in entries
            if int(e.get(Quartz.kCGWindowNumber, -1)) == target["handle"]
        ),
        None,
    )
    if not entry:
        raise ValueError("所选窗口已关闭或不在当前屏幕。")
    pid = int(entry[Quartz.kCGWindowOwnerPID])
    title = str(entry.get(Quartz.kCGWindowName, ""))
    if title != target["title"] or (not bind and pid != target["pid"]):
        raise ValueError("窗口身份发生变化，请重新选择。")
    binding = {"handle": target["handle"], "pid": pid, "title": title}

    def attr(element, name):
        error, value = AX.AXUIElementCopyAttributeValue(element, name, None)
        return value if error == 0 else None

    application = AX.AXUIElementCreateApplication(pid)
    windows = attr(application, "AXWindows") or []
    matches = [w for w in windows if attr(w, "AXTitle") == title]
    if len(matches) != 1:
        raise ValueError("无法唯一对应所选窗口与辅助功能窗口，请使用截图或文件。")
    nodes = []
    queue = deque([(matches[0], 0)])
    while queue and len(nodes) < 1800:
        node, depth = queue.popleft()
        if attr(node, "AXSubrole") == "AXSecureTextField":
            continue
        nodes.append(node)
        if depth < 16:
            for child in (attr(node, "AXChildren") or [])[:250]:
                queue.append((child, depth + 1))
    if scroll:
        bars = [
            n
            for n in nodes
            if attr(n, "AXRole") == "AXScrollBar"
            and attr(n, "AXOrientation") == "AXVerticalOrientation"
        ]
        if len(bars) != 1:
            raise ValueError("无法唯一确定协议滚动条，请手动滚动后重新读取。")
        error = AX.AXUIElementPerformAction(bars[0], "AXIncrement")
        if error:
            raise ValueError("该窗口不支持辅助功能滚动，请手动滚动后重新读取。")
        return {"binding": binding, "scrolled": True}
    lines = []
    for node in nodes:
        if attr(node, "AXRole") in {"AXStaticText", "AXTextArea", "AXTextField"}:
            value = attr(node, "AXValue") or attr(node, "AXTitle")
            if isinstance(value, str) and value and value not in lines:
                lines.append(value)
    text = "\n\n".join(lines)
    return {
        "binding": binding,
        "text": text[:600000],
        "limited": len(nodes) >= 1800 or len(text) > 600000,
    }


def operate(target, *, bind=False, scroll=False):
    if sys.platform == "win32":
        return win_target(target, bind=bind, scroll=scroll)
    if sys.platform == "darwin":
        return mac_target(target, bind=bind, scroll=scroll)
    raise ValueError(
        "连续窗口读取面向 Windows / macOS。当前系统请提交文字、文件或截图。"
    )
