"""Discover foreground agreement destinations after an authorized reading click.

Only window metadata is compared. No unrelated window body or screenshot is read.
Candidate bindings are kept by the session, never accepted from model arguments.
"""

import sys

from .window_policy import DOCUMENT


def foreground():
    if sys.platform == "darwin":
        from .window_macos import foreground_window
    elif sys.platform == "win32":
        from .window_win32 import foreground_window
    else:
        return None
    return foreground_window()


def discover(baseline, origin):
    item = foreground()
    if not item or item["handle"] == origin["handle"]:
        return []
    # Title must identify a document: an unrelated foreground app is not a destination.
    if not DOCUMENT.search(item["title"]):
        return []
    identifier = f"window:{item['handle']}:0"
    if baseline.get(identifier) == item["title"]:
        return []
    return [item]
