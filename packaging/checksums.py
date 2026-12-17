"""Assemble the website and checksums from the three completed builds."""
from pathlib import Path
import re
import shutil
import sys

folder = Path(__file__).resolve().parent
root = folder.parent
sys.path.insert(0, str(root))
from studio_release import PACKAGES, FILES, describe, version_number

output = root/"dist/downloads"
version = (root/"studio_version.txt").read_text().strip()
version_number(version)
for name in ("INSTALL.txt", "index.html"):
    text = (folder/name).read_text(encoding="utf-8").replace("2.1.3", version, 1 if name == "INSTALL.txt" else -1)
    if name == "index.html":
        for package in PACKAGES:
            size = round((output/package).stat().st_size / 1_000_000)
            text = re.sub(r'(' + re.escape(package) + r'[^\n]*?· )\d+ МБ', rf'\g<1>{size} МБ', text)
    (output/name).write_text(text, encoding="utf-8", newline="\n")
for name in ("gpt-studio-dark.svg", "gpt-studio-mark.svg"):
    shutil.copyfile(root/"assets/branding"/name, output/name)
with (output/"SHA256SUMS.txt").open("w", encoding="ascii", newline="\n") as sums:
    for name in FILES:
        if name != "SHA256SUMS.txt":
            sums.write(f"{describe(output/name)['sha256']}  {name}\n")
