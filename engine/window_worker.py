import json
import sys
from .windows import operate, list_windows


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        request = json.loads(sys.stdin.readline())
        if request.get("discover_navigation"):
            from .window_navigation import discover

            print(
                json.dumps(
                    {"candidates": discover(request["baseline"], request["target"])}
                )
            )
            return
        if request.get("permissions"):
            if sys.platform == "darwin":
                import ApplicationServices as AX
                import Quartz

                result = {
                    "accessibility": bool(AX.AXIsProcessTrusted()),
                    "screen_capture": bool(Quartz.CGPreflightScreenCaptureAccess()),
                }
            else:
                result = {"accessibility": None, "screen_capture": None}
            print(json.dumps(result))
            return
        result = (
            list_windows()
            if request.get("list")
            else operate(
                request["target"],
                bind=request.get("bind", False),
                scroll=request.get("scroll", False),
                action=request.get("action"),
                expected=request.get("expected"),
                element_id=request.get("element_id"),
                screenshot=request.get("screenshot", False),
                visual=request.get("visual"),
                expected_image=request.get("expected_image"),
                expected_title=request.get("expected_title"),
                focus_window=request.get("focus_window", False),
            )
        )
    except ValueError as exc:
        result = {"error": str(exc)}
    except ImportError:
        result = {
            "error": "平台读取组件未安装。请使用完整安装包或按部署说明安装平台依赖。"
        }
    except Exception:
        result = {"error": "窗口读取失败或不支持此控件。请提交截图、正文或文件。"}
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
