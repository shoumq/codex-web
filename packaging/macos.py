"""Assemble the Finder application and verify native binary architecture on any host."""
from pathlib import Path
import hashlib
import os
import plistlib
import struct
import subprocess
import tarfile
import urllib.request
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT=Path(__file__).resolve().parents[1]
CACHE=ROOT/".local/release"
DIST=ROOT/"dist/downloads"
PYTHON = "3.13.18"
BUILD = "20261215"
TARGETS={
    "aarch64":("arm64","Apple-Silicon",0x0100000C,"d48c41b0e03bb060c3a87e18b00e4b1947671fb0286fa6c9066e1637f40c82c8"),
    "x86_64":("amd64","Intel",0x01000007,"f42a1c210e73a27dcbecb5bafc0ef6733b5d9f2606c73fc714ecef3e3428cfc0")
}
APP="GPT Studio.app/Contents/"
SITE="Resources/python/lib/python3.13/site-packages/"


def mac_binary(data,cpu):
    magic = data[:4]
    if magic==b"\xcf\xfa\xed\xfe":
        return struct.unpack_from("<I",data,4)[0]==cpu
    if magic==b"\xca\xfe\xba\xbe":
        count=struct.unpack_from(">I",data,4)[0]
        return any(struct.unpack_from(">I",data,8+20*i)[0]==cpu for i in range(count))
    return False


def build(arch):
    goarch,label,cpu,digest=TARGETS[arch]
    target=arch+"-apple-darwin"
    name=f"cpython-{PYTHON}%2B{BUILD}-{target}-install_only_stripped.tar.gz"
    tar=CACHE/name
    if not tar.exists():
        url=f"https://releases.astral.sh/github/python-build-standalone/releases/download/{BUILD}/{name}"
        urllib.request.urlretrieve(url,tar)
    if hashlib.sha256(tar.read_bytes()).hexdigest()!=digest:
        raise ValueError(f"Incorrect Python checksum for {arch}")
    launcher=CACHE/("Relay-"+goarch)
    env=dict(os.environ,GOOS="darwin",CGO_ENABLED="0",GOARCH=goarch)
    subprocess.run(["go","build","-trimpath","-o",launcher,ROOT/"packaging/launcher.go"],env=env,check=True)
    site=CACHE/arch/"site"
    info=dict(CFBundleName="GPT Studio",CFBundleDisplayName="GPT Studio",
              CFBundleIdentifier="com.eder4ik.relaydesktop",CFBundleExecutable="Relay",
              CFBundlePackageType="APPL",CFBundleInfoDictionaryVersion="6.0",
              CFBundleShortVersionString="2.1.1",CFBundleVersion="211",CFBundleIconFile="Studio.icns",
              NSHighResolutionCapable=True,LSMinimumSystemVersion="13.0",
              NSAppTransportSecurity={"NSAllowsLocalNetworking":True})
    output=DIST/f"GPT-Studio-macOS-{label}.zip"
    with ZipFile(output,"w") as archive:
        def add(path,data,executable=False):
            if ".." in path.split("/") or path.startswith("/") or APP+path in archive.NameToInfo:
                raise ValueError(path)
            if executable or path.endswith((".so",".dylib")):
                if not mac_binary(data,cpu):
                    raise ValueError("Wrong Mach-O architecture: "+path)
            entry=ZipInfo(APP+path,date_time=(2026,12,17,0,0,0))
            entry.create_system=3
            entry.external_attr=(0o100755 if executable else 0o100644)<<16
            archive.writestr(entry,data,compress_type=ZIP_DEFLATED,compresslevel=6)

        add("Info.plist",plistlib.dumps(info))
        add("Resources/Studio.icns",(ROOT/"assets/branding/gpt-studio.icns").read_bytes())
        add("MacOS/Relay",launcher.read_bytes(),True)
        with tarfile.open(tar,"r|gz") as source:
            for member in source:
                n=member.name
                if not member.isfile():
                    continue
                if n=="python/bin/python3.13":
                    add("MacOS/python3.13",source.extractfile(member).read(),True)
                elif n.startswith("python/lib/python3.13/") and not n.startswith(
                        ("python/lib/python3.13/site-packages/","python/lib/python3.13/ensurepip/",
                         "python/lib/python3.13/idlelib/","python/lib/python3.13/tkinter/",
                         "python/lib/python3.13/config-","python/lib/python3.13/lib-dynload/_tkinter.")):
                    add("Resources/"+n,source.extractfile(member).read())
        for file in sorted(site.rglob("*")):
            path=file.relative_to(site).as_posix()
            if (not file.is_file() or path.startswith(("bin/","webview/lib/",".lock"))
                    or file.suffix in (".exe",".dll",".pyc",".pyd")):
                continue
            add(SITE+path,file.read_bytes())
        for n in ("desktop.py","server.py","codex_client.py","accounts.py","storage.py","projects.py"):
            add(SITE+n,(ROOT/n).read_bytes())
        for f in sorted((ROOT/"frontend/out").rglob("*")):
            if f.is_file():
                add(SITE+f.relative_to(ROOT).as_posix(),f.read_bytes())
    with ZipFile(output) as archive:
        assert archive.testzip() is None
        for path in ("MacOS/python3.13","MacOS/Relay"):
            assert archive.getinfo(APP+path).external_attr>>16 & 0o111
        for path in ("desktop.py","frontend/out/index.html","webview/platforms/cocoa.py",
                     "AppKit/__init__.py","WebKit/__init__.py","Foundation/__init__.py",
                     "objc/__init__.py","fastapi/__init__.py"):
            assert archive.getinfo(APP+SITE+path).file_size
        assert any(n.startswith(APP+SITE+"pydantic_core/_pydantic_core") and n.endswith(".so")
                   for n in archive.namelist())
        assert not any(n.endswith(("auth.json",".sqlite3",".jsonl",".exe",".dll")) for n in archive.namelist())
        print(output.name,len(archive.namelist()),"files,",output.stat().st_size,"bytes")


if __name__=="__main__":
    DIST.mkdir(parents=True,exist_ok=True)
    CACHE.mkdir(parents=True,exist_ok=True)
    for arch in TARGETS:
        build(arch)