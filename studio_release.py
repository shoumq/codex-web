"""Public release metadata shared by the app, publisher and receiving server."""
import base64
import hashlib
import json
import re

PUBLIC_KEY = bytes.fromhex("2224f069fd1633d41dd769f2e521bcc5d794aa823eab3315e52847cee0240a55")
BASE = "https://186.243.219.143/relay"
WINDOWS = "GPT-Studio-Windows-x64.msi"
ARM = "GPT-Studio-macOS-Apple-Silicon.zip"
INTEL = "GPT-Studio-macOS-Intel.zip"
PACKAGES = (WINDOWS, ARM, INTEL)
FILES = (*PACKAGES, "gpt-studio-dark.svg", "gpt-studio-mark.svg", "INSTALL.txt",
         "SHA256SUMS.txt", "index.html")
MAX_FILE = 64 * 1024 * 1024
MAX_MANIFEST = 16384


def version_number(value):
    if not re.fullmatch(r"[1-9]\d{0,2}\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,4})", value, re.ASCII):
        raise ValueError("Invalid release version")
    parts = tuple(map(int, value.split(".")))
    if any(n > limit for n, limit in zip(parts, (255, 255, 65535))):
        raise ValueError("Version exceeds Windows Installer limits")
    return parts


def describe(path):
    with path.open("rb") as f:
        return {"sha256": hashlib.file_digest(f, "sha256").hexdigest(), "size": path.stat().st_size}


def verified(raw, verify):
    if len(raw) > MAX_MANIFEST:
        raise ValueError("Manifest too large")
    envelope = json.loads(raw)
    payload = base64.b64decode(envelope["payload"], validate=True)
    signature = base64.b64decode(envelope["signature"], validate=True)
    verify(signature, payload)  # Must raise on verification failure.
    release = json.loads(payload)
    version_number(release["version"])
    if not re.fullmatch(r"[a-f0-9]{40}", release["commit"]):
        raise ValueError("Invalid commit")
    if set(release["files"]) != set(FILES):
        raise ValueError("Incomplete release")
    for item in release["files"].values():
        if not (0 < item["size"] <= MAX_FILE and re.fullmatch("[a-f0-9]{64}", item["sha256"])):
            raise ValueError("Invalid file metadata")
    return release
