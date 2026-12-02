"""Resolve page addresses from browser chrome, never from arbitrary page text."""

from .sources import public_url


MAC_BROWSERS = {
    "com.apple.Safari",
    "com.apple.SafariTechnologyPreview",
    "com.google.Chrome",
    "com.google.Chrome.beta",
    "com.microsoft.edgemac",
    "com.brave.Browser",
    "org.mozilla.firefox",
    "com.operasoftware.Opera",
    "company.thebrowser.Browser",
}
WINDOWS_BROWSERS = {"chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe"}


def page_url(values):
    """Ambiguous/relative/internal addresses are not a verified public page URL."""
    urls = set()
    for value in values:
        if not isinstance(value, str):
            continue
        try:
            urls.add(public_url(value))
        except ValueError:
            pass
    return next(iter(urls)) if len(urls) == 1 else ""


def mac_page_url(reader):
    if (
        not reader.application
        or reader.application.bundleIdentifier() not in MAC_BROWSERS
    ):
        return ""
    # AXDocument on the selected window describes the active document, not links
    # or background tabs. Safari publishes the full URL here even when its bar
    # displays only the hostname.
    document = reader.attr(reader.window, "AXDocument")
    url = page_url([str(document) if document else None])
    if url:
        return url
    values = []
    for node in reader.nodes:
        if reader.attr(node, "AXRole") != "AXWebArea":
            continue
        if reader.attr(node, "AXHidden") is True:
            continue
        value = reader.attr(node, "AXURL")
        if value:
            values.append(str(value))
    return page_url(values)


def windows_page_url(reader):
    import ctypes
    from ctypes import wintypes

    # Query only the selected window's process; do not inspect other windows.
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.QueryFullProcessImageNameW.argtypes = [
        wintypes.HANDLE,
        wintypes.DWORD,
        wintypes.LPWSTR,
        ctypes.POINTER(wintypes.DWORD),
    ]
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel.OpenProcess(0x1000, False, reader.binding["pid"])
    if not handle:
        return ""
    try:
        size = wintypes.DWORD(32768)
        name = ctypes.create_unicode_buffer(size.value)
        if not kernel.QueryFullProcessImageNameW(handle, 0, name, ctypes.byref(size)):
            return ""
        if name.value.rsplit("\\", 1)[-1].lower() not in WINDOWS_BROWSERS:
            return ""
    finally:
        kernel.CloseHandle(handle)
    return windows_address(reader.nodes)


def windows_address(nodes):
    values = []
    for node in nodes:
        try:
            info = node.element_info
            if info.control_type != "Edit" or info.element.CurrentIsOffscreen:
                continue
            # Known browser chrome identifiers. Page form fields must never be
            # mistaken for an address bar, even if their value looks like a URL.
            if info.automation_id not in {"addressEditBox", "urlbar-input", "omnibox"}:
                continue
            parent = node.parent()
            for _ in range(12):
                if parent is None or parent.element_info.control_type == "Document":
                    break
                if parent.element_info.control_type == "ToolBar":
                    values.append(node.iface_value.CurrentValue)
                    break
                parent = parent.parent()
        except Exception:
            continue
    return page_url(values)
