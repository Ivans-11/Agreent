"""Windows UI Automation adapter with window-bound element operations."""

from collections import deque
import time
from .window_policy import MAX_NODES


def list_windows():
    from pywinauto import Desktop

    result = []
    for window in Desktop(backend="uia").windows(visible_only=True)[:150]:
        title = window.window_text()
        if title:
            result.append(
                {"id": f"window:{window.handle}:0", "name": title, "thumbnail": ""}
            )
    return result


class WindowsWindow:
    def __init__(self, target, bind=False):
        from pywinauto import Desktop

        self.window = (
            Desktop(backend="uia").window(handle=target["handle"]).wrapper_object()
        )
        if not self.window.is_visible():
            raise ValueError("所选窗口已关闭或不可见，请先恢复窗口。")
        pid = self.window.process_id()
        identity = list(self.window.element_info.element.GetRuntimeId())
        title = self.window.window_text()
        if (bind and title != target["title"]) or (
            not bind
            and (pid != target.get("pid") or identity != target.get("identity"))
        ):
            raise ValueError("窗口身份已经变化，请重新选择。")
        self.binding = {
            "handle": target["handle"],
            "pid": pid,
            "identity": identity,
            "title": title,
        }
        self.bounds = self.rect(self.window)
        self.nodes = []
        queue = deque([(self.window, 0)])
        while queue and len(self.nodes) < MAX_NODES:
            node, depth = queue.popleft()
            try:
                if node.element_info.element.CurrentIsPassword:
                    continue
            except Exception:
                continue
            self.nodes.append(node)
            if depth < 16:
                queue.extend((child, depth + 1) for child in node.children()[:250])

    def rect(self, node):
        r = node.rectangle()
        return [r.left, r.top, r.width(), r.height()]

    def page_url(self):
        from .browser_page import windows_page_url

        return windows_page_url(self)

    def text(self):
        lines = []
        for node in self.nodes:
            if node.element_info.control_type not in {"Text", "Document", "Edit"}:
                continue
            try:
                text = node.iface_text.DocumentRange.GetText(200000)
            except Exception:
                text = node.window_text()
            if text and text not in lines:
                lines.append(text)
        return "\n\n".join(lines), len(self.nodes) >= MAX_NODES

    def controls(self):
        roles = {
            "Button": "button",
            "Hyperlink": "link",
            "TreeItem": "disclosure",
            "TabItem": "tab",
        }
        for node in self.nodes:
            try:
                if (
                    not node.is_visible()
                    or node.element_info.element.CurrentIsOffscreen
                ):
                    continue
                role = roles.get(node.element_info.control_type)
                supported = []
                try:
                    if node.iface_scroll.CurrentVerticallyScrollable:
                        role = "scroll"
                        supported = ["scroll_down", "scroll_up"]
                except Exception:
                    pass
                if role != "scroll":
                    try:
                        node.iface_invoke
                        supported.append("click")
                    except Exception:
                        pass
                    try:
                        state = node.iface_expand_collapse.CurrentExpandCollapseState
                        if state == 0:
                            supported.append("expand")
                        elif state == 1:
                            supported.append("collapse")
                    except Exception:
                        pass
                    if role == "tab":
                        supported.append("click")
                if role:
                    yield (
                        {
                            "role": role,
                            "label": node.window_text(),
                            "rect": self.rect(node),
                            "supported": supported,
                            "enabled": node.is_enabled(),
                        },
                        node,
                    )
            except Exception:
                continue

    def act(self, node, action):
        if action in {"scroll_down", "scroll_up"}:
            node.iface_scroll.Scroll(2, 3 if action == "scroll_down" else 1)
        elif action == "expand":
            node.iface_expand_collapse.Expand()
        elif action == "collapse":
            node.iface_expand_collapse.Collapse()
        elif node.element_info.control_type == "TabItem":
            node.iface_selection_item.Select()
        else:
            node.iface_invoke.Invoke()

    def focus(self):
        self.window.set_focus()
        time.sleep(0.15)

    def is_foreground(self):
        import win32gui

        return win32gui.GetForegroundWindow() == self.binding["handle"]

    def point_act(self, point, action):
        from pywinauto import mouse
        import win32gui
        import win32con

        # UI Automation and input coordinates are physical pixels in the DPI-aware worker.
        hit = win32gui.WindowFromPoint((round(point[0]), round(point[1])))
        root = win32gui.GetAncestor(hit, win32con.GA_ROOT)
        if root != self.binding["handle"] or win32gui.GetForegroundWindow() != root:
            raise ValueError("目标位置被遮挡或不属于所选窗口，未执行操作。")
        if action == "click":
            mouse.click(coords=(round(point[0]), round(point[1])))
        else:
            mouse.scroll(
                coords=(round(point[0]), round(point[1])),
                wheel_dist=-5 if action == "scroll_down" else 5,
            )


def foreground_window():
    from pywinauto import Desktop
    import win32gui

    handle = win32gui.GetForegroundWindow()
    if not handle:
        return None
    window = Desktop(backend="uia").window(handle=handle).wrapper_object()
    return {
        "handle": handle,
        "pid": window.process_id(),
        "identity": list(window.element_info.element.GetRuntimeId()),
        "title": window.window_text(),
    }
