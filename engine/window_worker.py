import json
import sys
from .windows import operate


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        request = json.loads(sys.stdin.readline())
        result = operate(
            request["target"],
            bind=request.get("bind", False),
            scroll=request.get("scroll", False),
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
