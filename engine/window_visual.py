"""Validate screenshot-relative actions; native adapters perform bounded input."""

import base64
from io import BytesIO
import math

from PIL import Image, ImageChops, ImageStat

from .window_policy import reading_actions, check_action


def image_data(data):
    if (
        not isinstance(data, str)
        or "," not in data
        or not data.startswith("data:image/")
    ):
        raise ValueError("窗口截图格式无效，请重新观察。")
    try:
        return Image.open(
            BytesIO(base64.b64decode(data.split(",", 1)[1], validate=True))
        ).convert("RGB")
    except Exception:
        raise ValueError("窗口截图无法读取，请重新观察。") from None


def image_size(data):
    with image_data(data) as image:
        return list(image.size)


def validate_point(target, visual, expected_image, current_image, bounds):
    action, label = visual.get("action"), visual.get("label")
    check_action(target, action)
    if not target.get("allow_capture") or not expected_image:
        raise ValueError(
            "截图操作需要已授权的最新窗口截图，请先 observe_window(screenshot=true)。"
        )
    if action not in {"click", "scroll_down", "scroll_up"}:
        raise ValueError("截图操作只支持协议入口点击和滚动。")
    if not isinstance(label, str) or not label.strip() or len(label) > 160:
        raise ValueError("请描述截图中的目标文字或阅读区域。")
    if action == "click" and not reading_actions("link", label, ["click"]):
        raise ValueError("只能点击截图中可见的协议阅读入口，不得同意、付款或提交。")
    x, y = visual.get("x"), visual.get("y")
    if any(type(v) not in (int, float) or not math.isfinite(v) for v in (x, y)):
        raise ValueError("坐标须为截图内的有限数值。")
    with image_data(expected_image) as old, image_data(current_image) as new:
        w, h = old.size
        if new.size != old.size or not (0 <= x < w and 0 <= y < h):
            raise ValueError("截图尺寸或目标位置已失效，请重新观察。")
        # A changed target must not be clicked even when most of the page stayed still.
        diff = ImageChops.difference(old, new)
        patch = diff.crop(
            (
                max(0, int(x) - 24),
                max(0, int(y) - 24),
                min(w, int(x) + 25),
                min(h, int(y) + 25),
            )
        )
        if max(ImageStat.Stat(diff).mean) > 2 or max(ImageStat.Stat(patch).mean) > 1:
            raise ValueError("截图画面已变化，未执行操作；请重新观察后定位。")
        bx, by, bw, bh = bounds
        if bw <= 0 or bh <= 0 or abs((w / h) / (bw / bh) - 1) > 0.02:
            raise ValueError("截图与窗口边界不能可靠对应，请改用控件或手动打开。")
        return bx + x * bw / w, by + y * bh / h
