"""Build the portable Windows x64 distribution with the official embedded CPython."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
cache = ROOT / ".local"
cache.mkdir(exist_ok=True)
archive = cache / "py.zip"
if not archive.exists():
    urllib.request.urlretrieve(
        "https://www.python.org/ftp/python/3.13.12/python-3.13.12-embed-amd64.zip", archive)
if hashlib.sha256(archive.read_bytes()).hexdigest() != "76f238f606250c87c6beac75dccd35ee99070a13490555936abb6cb64ecce3d0":
    sys.exit("Unexpected Python archive checksum")
pip = [sys.executable, "-m", "pip", "--disable-pip-version-check"]
subprocess.run(pip + ["wheel","--no-deps","-w",str(cache/"wheels"),"proxy-tools==0.1.0"],check=True)
dist = ROOT / "dist"
dist.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=cache) as tmp:
    app = Path(tmp) / "Relay"
    runtime = app / "runtime"
    with ZipFile(archive) as source:
        source.extractall(runtime)
    subprocess.run(pip + ["install","--no-compile","--target",str(runtime),"--python-version","3.13",
                   "--only-binary=:all:","--find-links",str(cache/"wheels"),"-r","requirements.txt"],check=True)
    for name in ("accounts.py","storage.py","codex_client.py","projects.py","server.py","desktop.py","updates.py","studio_release.py","studio_tools.py","studio_version.txt","relay.ico"):
        shutil.copy2(ROOT/name,runtime/name)
    shutil.copytree("frontend/out",runtime/"frontend/out")
    shutil.copy2("README.md",app/"README.md")
    (app/"start.bat").write_text('@echo off\ncd /d "%~dp0runtime"\nstart "" "%~dp0runtime\\pythonw.exe" -B -X utf8 desktop.py\n',encoding="ascii")
    subprocess.run([runtime/"python.exe","-B","-c","import clr, webview, desktop, server, updates, nacl.signing, certifi"],check=True,cwd=runtime)
    shutil.make_archive(str(dist/"GPT-Studio-Windows-x64"),"zip",tmp,"Relay")
    # Overlay only generated files. Do not remove any user-created files on rebuild.
    shutil.copytree(app,dist/"Relay",dirs_exist_ok=True)
print(dist/"Relay"/"start.bat")