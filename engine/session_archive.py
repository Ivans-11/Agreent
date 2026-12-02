"""Portable, atomic ZIP archives. No extraction, executable objects or credentials."""

import base64
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import tempfile
import zipfile

FORMAT = "agreement-agent-session"
VERSION = 2
MAX_UNPACKED = 512 * 1024 * 1024


def save_archive(filename, state):
    assets = {}

    def encode(value):
        if isinstance(value, str) and re.match(
            r"data:(?:image/(?:png|jpeg|webp)|application/octet-stream);base64,", value
        ):
            prefix, data = value.split(",", 1)
            try:
                raw = base64.b64decode(data, validate=True)
            except ValueError:
                return value  # A quoted data URL may be ordinary source text.
            digest = sha256(raw).hexdigest()
            assets[digest] = raw
            return {"$asset": digest, "prefix": prefix}
        if isinstance(value, dict):
            return {k: encode(v) for k, v in value.items()}
        if isinstance(value, (list, tuple)):
            return [encode(v) for v in value]
        return value

    payload = json.dumps(encode(state), ensure_ascii=False, allow_nan=False).encode()
    manifest = {
        "format": FORMAT,
        "version": VERSION,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "session_sha256": sha256(payload).hexdigest(),
    }
    if len(payload) + sum(map(len, assets.values())) > MAX_UNPACKED:
        raise ValueError("会话归档展开后超过 512 MB，请减少材料后保存。")
    destination = Path(filename)
    fd, temporary = tempfile.mkstemp(prefix=".ars-", dir=destination.parent)
    try:
        with os.fdopen(fd, "wb") as output:
            with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
                archive.writestr("manifest.json", json.dumps(manifest))
                archive.writestr("session.json", payload)
                for digest, data in assets.items():
                    archive.writestr(f"assets/{digest}", data)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, destination)
    finally:
        Path(temporary).unlink(missing_ok=True)


def load_archive(filename):
    try:
        with zipfile.ZipFile(filename) as archive:
            entries = archive.infolist()
            if (
                len({e.filename for e in entries}) != len(entries)
                or sum(e.file_size for e in entries) > MAX_UNPACKED
            ):
                raise ValueError("归档包含重复项目或展开后超过 512 MB。")
            manifest = json.loads(archive.read("manifest.json"))
            if manifest.get("format") != FORMAT or manifest.get("version") != VERSION:
                raise ValueError("归档格式或版本不受当前应用支持。")
            payload = archive.read("session.json")
            if sha256(payload).hexdigest() != manifest.get("session_sha256"):
                raise ValueError("归档内容校验失败，文件可能已损坏。")
            assets = {}
            uris = {}

            def decode(value):
                if isinstance(value, dict) and "$asset" in value:
                    digest, prefix = value.get("$asset"), value.get("prefix", "")
                    if not isinstance(digest, str) or not re.fullmatch(
                        r"[0-9a-f]{64}", digest
                    ):
                        raise ValueError("归档附件标识无效。")
                    if not isinstance(prefix, str) or not re.fullmatch(
                        r"data:[\w.+/-]+;base64", prefix
                    ):
                        raise ValueError("归档附件类型无效。")
                    if digest not in assets:
                        raw = archive.read(f"assets/{digest}")
                        if sha256(raw).hexdigest() != digest:
                            raise ValueError("归档附件校验失败。")
                        assets[digest] = base64.b64encode(raw).decode()
                    key = (digest, prefix)
                    if key not in uris:
                        uris[key] = prefix + "," + assets[digest]
                    return uris[key]
                if isinstance(value, dict):
                    return {k: decode(v) for k, v in value.items()}
                if isinstance(value, list):
                    return [decode(v) for v in value]
                return value

            return decode(json.loads(payload))
    except (
        OSError,
        zipfile.BadZipFile,
        KeyError,
        TypeError,
        AttributeError,
        RecursionError,
    ) as exc:
        raise ValueError("会话归档无法读取或已损坏。") from exc
