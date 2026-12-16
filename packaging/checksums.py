"""Generate a checksum file only for the public release payloads."""
from pathlib import Path
import hashlib
import shutil

folder = Path(__file__).resolve().parent
output = folder.parent/"dist/downloads"
shutil.copyfile(folder/"INSTALL.txt",output/"INSTALL.txt")
logos = ["gpt-studio-dark.svg", "gpt-studio-mark.svg"]
for name in logos:
    shutil.copyfile(folder.parent/"assets/branding"/name,output/name)
names = logos + ["GPT-Studio-Windows-x64.msi","GPT-Studio-macOS-Apple-Silicon.zip","GPT-Studio-macOS-Intel.zip","INSTALL.txt"]
with (output/"SHA256SUMS.txt").open("w",encoding="ascii",newline="\n") as sums:
    for name in names:
        with (output/name).open("rb") as file:
            digest=hashlib.file_digest(file,"sha256").hexdigest()
        sums.write(f"{digest}  {name}\n")