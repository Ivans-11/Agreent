import json
from pathlib import Path
import sys

from .sources import MAX_BYTES, parse_file


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        path = Path(json.loads(sys.stdin.readline())["path"])
        with path.open("rb") as f:
            data = f.read(MAX_BYTES + 1)
        source = parse_file(data, path.name)
        result = {**source.model_dump(), "original": source.original}
    except ValueError as exc:
        result = {"error": str(exc)[:1000]}
    except Exception:
        result = {"error": "文件无法解析，请检查格式或换成文本／图片提交。"}
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
