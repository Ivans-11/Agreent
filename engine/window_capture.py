"""Capture only the selected native window; never fall back to the whole screen."""

import base64
import io
from pathlib import Path
import subprocess
import sys
import tempfile

from PIL import Image, ImageGrab


def capture(binding):
    try:
        if sys.platform == "darwin":
            import Quartz

            if not Quartz.CGPreflightScreenCaptureAccess():
                raise ValueError("重新截图需要屏幕录制权限；辅助功能文字仍可继续读取。")
            with tempfile.TemporaryDirectory(prefix="agreement-window-") as folder:
                file = Path(folder) / "window.png"
                process = subprocess.run(
                    [
                        "/usr/sbin/screencapture",
                        "-x",
                        "-o",
                        "-l",
                        str(binding["handle"]),
                        str(file),
                    ],
                    capture_output=True,
                    timeout=8,
                )
                if process.returncode or not file.is_file():
                    raise ValueError("所选窗口截图失败；未捕获整个桌面。")
                with Image.open(file) as source:
                    image = source.convert("RGB")
        elif sys.platform == "win32":
            image = ImageGrab.grab(window=binding["handle"]).convert("RGB")
        else:
            raise ValueError("当前系统不支持连续窗口截图。")
        if image.width < 2 or image.height < 2:
            raise ValueError("窗口截图为空，请恢复目标窗口。")
        image.thumbnail((2000, 2000))
        output = io.BytesIO()
        image.save(output, format="JPEG", quality=85)
        return "data:image/jpeg;base64," + base64.b64encode(output.getvalue()).decode()
    except ValueError:
        raise
    except Exception:
        raise ValueError("窗口截图失败，请检查屏幕录制权限或改用文字读取。") from None
