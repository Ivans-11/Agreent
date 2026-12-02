"""macOS Accessibility adapter with bounded, hit-tested scrolling."""

from collections import deque
import subprocess
import time
from .window_policy import MAX_NODES


def list_windows():
    import ApplicationServices as AX
    import Quartz as q

    if not AX.AXIsProcessTrusted():
        raise ValueError(
            "窗口列表需要屏幕录制或辅助功能权限，请在系统设置中允许后重试。"
        )
    reader = object.__new__(MacWindow)
    reader.AX = AX
    entries = (
        q.CGWindowListCopyWindowInfo(
            q.kCGWindowListOptionOnScreenOnly, q.kCGNullWindowID
        )
        or []
    )
    result, cache = [], {}
    for entry in entries[:150]:
        if entry.get(q.kCGWindowLayer, 0) != 0:
            continue
        pid = int(entry[q.kCGWindowOwnerPID])
        if pid not in cache:
            application = AX.AXUIElementCreateApplication(pid)
            cache[pid] = reader.attr(application, "AXWindows") or []
        b = entry[q.kCGWindowBounds]
        bounds = [float(b[k]) for k in ("X", "Y", "Width", "Height")]
        matches = [
            w
            for w in cache[pid]
            if all(abs(a - b) <= 2 for a, b in zip(reader.rect(w), bounds))
        ]
        if len(matches) == 1:
            title = reader.attr(matches[0], "AXTitle")
            if title:
                result.append(
                    {
                        "id": f"window:{int(entry[q.kCGWindowNumber])}:0",
                        "name": str(title),
                        "thumbnail": "",
                    }
                )
    return result


class MacWindow:
    def __init__(self, target, bind=False):
        import ApplicationServices as AX
        import Quartz
        from AppKit import NSRunningApplication

        self.AX = AX
        self.Quartz = Quartz
        if not AX.AXIsProcessTrusted():
            raise ValueError(
                "系统尚未授权当前运行的窗口读取进程。请在辅助功能设置中重新添加 /Applications/协议审查助手.app，开启后完全退出并重新打开应用；已开启的旧条目可能不对应当前版本。"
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
            raise ValueError("所选窗口已关闭或不在当前屏幕，请重新选择。")
        pid = int(entry[Quartz.kCGWindowOwnerPID])
        app = NSRunningApplication.runningApplicationWithProcessIdentifier_(pid)
        self.application = app
        launched = app.launchDate() if app else None
        identity = (
            str(launched.timeIntervalSince1970())
            if launched
            else subprocess.check_output(
                ["/bin/ps", "-p", str(pid), "-o", "lstart="], timeout=2
            )
            .decode("utf-8", errors="replace")
            .strip()
        )
        if not identity:
            raise ValueError("无法验证窗口所属进程，请重新选择。")
        if not bind and (
            pid != target.get("pid") or identity != target.get("identity")
        ):
            raise ValueError("窗口所属进程已经变化，请重新选择。")
        b = entry[Quartz.kCGWindowBounds]
        self.bounds = [round(float(b[k]), 2) for k in ("X", "Y", "Width", "Height")]
        application = AX.AXUIElementCreateApplication(pid)
        self.enable_accessibility(application)
        # Match geometry to the exact CG window ID, not just a potentially repeated title.
        matches = [
            w
            for w in self.attr(application, "AXWindows") or []
            if all(abs(a - b) <= 2 for a, b in zip(self.rect(w), self.bounds))
        ]
        if len(matches) != 1:
            raise ValueError("无法唯一对应所选窗口与辅助功能窗口，请恢复窗口后重试。")
        self.window = matches[0]
        title = self.attr(self.window, "AXTitle") or entry.get(Quartz.kCGWindowName, "")
        if bind and title != target["title"]:
            raise ValueError("窗口标题已经变化，请重新选择。")
        self.binding = {
            "handle": target["handle"],
            "pid": pid,
            "identity": identity,
            "title": str(title),
        }
        self.nodes = []
        queue = deque([(self.window, 0)])
        while queue and len(self.nodes) < MAX_NODES:
            node, depth = queue.popleft()
            if self.attr(node, "AXSubrole") == "AXSecureTextField":
                continue
            self.nodes.append(node)
            if depth < 16:
                queue.extend(
                    (child, depth + 1)
                    for child in (self.attr(node, "AXChildren") or [])[:250]
                )

    def attr(self, element, name):
        if element is None:
            return None
        error, value = self.AX.AXUIElementCopyAttributeValue(element, name, None)
        return value if error == 0 else None

    def enable_accessibility(self, application):
        # Electron/Chromium may initially publish only the window chrome. Request
        # its accessibility tree before traversing the selected window. Some
        # versions report an AX error while still starting the lazy tree build.
        if self.attr(application, "AXEnhancedUserInterface") is False:
            self.AX.AXUIElementSetAttributeValue(
                application, "AXEnhancedUserInterface", True
            )
            time.sleep(0.2)

    def visible_rect(self, node):
        x, y, w, h = self.rect(node)
        bx, by, bw, bh = self.bounds
        left, top = max(x, bx), max(y, by)
        return [
            left,
            top,
            max(0, min(x + w, bx + bw) - left),
            max(0, min(y + h, by + bh) - top),
        ]

    def control_label(self, node):
        title = self.attr(node, "AXTitle")
        if isinstance(title, str) and title.strip():
            return title
        # Custom links are often AXGroups containing static text, with AXPress
        # on the group. Only label from nearby display text, never form values.
        labels = []
        queue = deque(
            (child, 0) for child in (self.attr(node, "AXChildren") or [])[:12]
        )
        visited = 0
        while queue and visited < 24:
            child, depth = queue.popleft()
            visited += 1
            if self.attr(child, "AXRole") in {"AXStaticText", "AXHeading"}:
                value = self.attr(child, "AXValue") or self.attr(child, "AXTitle")
                if isinstance(value, str) and value.strip() and value not in labels:
                    labels.append(value)
            if depth < 1 and self.attr(child, "AXRole") == "AXGroup":
                queue.extend(
                    (c, depth + 1) for c in (self.attr(child, "AXChildren") or [])[:12]
                )
        return " ".join(labels) or str(self.attr(node, "AXDescription") or "")

    def rect(self, node):
        values = []
        for name, kind in (
            ("AXPosition", self.AX.kAXValueCGPointType),
            ("AXSize", self.AX.kAXValueCGSizeType),
        ):
            value = self.attr(node, name)
            if value is None:
                return [0, 0, 0, 0]
            ok, point = self.AX.AXValueGetValue(value, kind, None)
            if not ok:
                return [0, 0, 0, 0]
            values.extend(point)
        return [round(float(v), 2) for v in values]

    def text(self):
        lines = []
        for node in self.nodes:
            if self.attr(node, "AXRole") in {
                "AXStaticText",
                "AXTextArea",
                "AXTextField",
            }:
                value = self.attr(node, "AXValue") or self.attr(node, "AXTitle")
                if isinstance(value, str) and value and value not in lines:
                    lines.append(value)
        return "\n\n".join(lines), len(self.nodes) >= MAX_NODES

    def controls(self):
        roles = {
            "AXButton": "button",
            "AXLink": "link",
            "AXDisclosureTriangle": "disclosure",
            "AXRadioButton": "tab",
            "AXScrollBar": "scroll",
            "AXScrollArea": "scroll",
            "AXGroup": "button",
        }
        for node in self.nodes:
            role = roles.get(self.attr(node, "AXRole"))
            if not role or self.attr(node, "AXHidden"):
                continue
            if (
                self.attr(node, "AXRole") == "AXScrollBar"
                and self.attr(node, "AXOrientation") != "AXVerticalOrientation"
            ):
                continue
            # Radio buttons outside a tab group are form inputs, not navigation.
            if (
                role == "tab"
                and self.attr(self.attr(node, "AXParent"), "AXRole") != "AXTabGroup"
            ):
                continue
            error, names = self.AX.AXUIElementCopyActionNames(node, None)
            names = names if error == 0 else []
            if self.attr(node, "AXRole") == "AXGroup" and "AXPress" not in names:
                continue
            supported = []
            if self.attr(node, "AXRole") == "AXScrollArea":
                supported.extend(["scroll_down", "scroll_up"])
            if "AXPress" in names:
                supported.append("click")
            if "AXIncrement" in names:
                supported.append("scroll_down")
            if "AXDecrement" in names:
                supported.append("scroll_up")
            label = self.control_label(node)
            yield (
                {
                    "role": role,
                    "label": str(label),
                    "rect": self.rect(node),
                    "supported": supported,
                    "enabled": self.attr(node, "AXEnabled") is not False,
                },
                node,
            )

        # Some embedded pages expose AXWebArea but no native scroll container.
        # Offer bounded wheel scrolling on that page, not arbitrary desktop input.
        if not any(
            self.attr(n, "AXRole") in {"AXScrollArea", "AXScrollBar"}
            and self.visible_rect(n)[2] > 0
            and self.visible_rect(n)[3] > 0
            for n in self.nodes
        ):
            for node in self.nodes:
                if self.attr(node, "AXRole") == "AXWebArea" and not self.attr(
                    node, "AXHidden"
                ):
                    yield (
                        {
                            "role": "scroll",
                            "label": "页面内容（滚动查看）",
                            "rect": self.visible_rect(node),
                            "supported": ["scroll_down", "scroll_up"],
                            "enabled": True,
                        },
                        node,
                    )

    def act(self, node, action):
        if action in {"scroll_down", "scroll_up"} and self.attr(node, "AXRole") in {
            "AXScrollArea",
            "AXWebArea",
        }:
            return self.scroll_area(node, action)
        name = {
            "click": "AXPress",
            "scroll_down": "AXIncrement",
            "scroll_up": "AXDecrement",
        }[action]
        if self.AX.AXUIElementPerformAction(node, name):
            raise ValueError("该控件不支持此次操作，请重新观察或手动操作。")

    def scroll_area(self, node, action):
        # Native wheel fallback only for an observed AX scroll area in the selected foreground window.
        q = self.Quartz
        self.application.activateWithOptions_(1)
        if self.AX.AXUIElementPerformAction(self.window, "AXRaise"):
            raise ValueError("无法将所选窗口置前，请手动切换到该窗口。")
        time.sleep(0.15)
        x, y, w, h = self.visible_rect(node)
        if w < 20 or h < 20:
            raise ValueError("可见页面区域过小，请恢复窗口后重试。")
        point = (x + w / 2, y + h / 2)
        # CG lists also contain input-transparent desktop overlays. Ask AX which
        # application/window actually receives input here instead of guessing by layer.
        error, hit = self.AX.AXUIElementCopyElementAtPosition(
            self.AX.AXUIElementCreateSystemWide(), *point, None
        )
        if error or hit is None:
            raise ValueError("无法确认滚动区域，请手动滚动后重新观察。")
        error, pid = self.AX.AXUIElementGetPid(hit, None)
        hit_window = self.attr(hit, "AXWindow")
        if self.attr(hit, "AXRole") == "AXWindow":
            hit_window = hit
        if (
            error
            or pid != self.binding["pid"]
            or not self.application.isActive()
            or hit_window is None
            or any(abs(a - b) > 2 for a, b in zip(self.rect(hit_window), self.bounds))
        ):
            raise ValueError("所选滚动区域被其他窗口遮挡，请先移开遮挡窗口。")
        amount = round(min(h * 0.7, 500)) * (-1 if action == "scroll_down" else 1)
        event = q.CGEventCreateScrollWheelEvent(
            None, q.kCGScrollEventUnitPixel, 1, amount
        )
        q.CGEventSetLocation(event, point)
        q.CGEventPost(q.kCGHIDEventTap, event)
