"""Authenticated background downloads. Only a normal desktop exit installs a release."""
import base64
import ctypes
import os
from pathlib import Path
import platform
import plistlib
import ssl
import subprocess
import sys
import tempfile
import threading
import traceback
import urllib.request

from studio_release import ARM, BASE, INTEL, MAX_MANIFEST, PUBLIC_KEY, WINDOWS, describe, verified, version_number

VERSION = Path(__file__).with_name("studio_version.txt").read_text().strip()


def manifest(raw):
    from nacl.signing import VerifyKey
    key = VerifyKey(PUBLIC_KEY)
    return verified(raw, lambda signature, payload: key.verify(payload, signature))


def fetch(url):
    import certifi
    return urllib.request.urlopen(url, context=ssl.create_default_context(cafile=certifi.where()), timeout=45)


def download(release, name, cache):
    expected = release["files"][name]
    dest = cache / (release["version"] + "-" + name)
    if dest.is_file() and describe(dest) == expected:
        return dest
    url = f"{BASE}/releases/{release['version']}/{name}"
    with tempfile.TemporaryDirectory(dir=cache) as tmp:
        part = Path(tmp)/name
        with fetch(url) as response, part.open("xb") as file:
            left = expected["size"]
            while left:
                chunk = response.read(min(left, 256*1024))
                if not chunk:
                    raise ValueError("Incomplete download")
                file.write(chunk)
                left -= len(chunk)
            if response.read(1):
                raise ValueError("Excess update data")
        if describe(part) != expected:
            raise ValueError("Update integrity check failed")
        part.replace(dest)
    return dest


def install_mac(bundle, archive, version):
    with tempfile.TemporaryDirectory(dir=bundle.parent, prefix=".studio-") as tmp:
        subprocess.run(["/usr/bin/ditto", "-x", "-k", archive, tmp], check=True)
        candidate = Path(tmp)/"GPT Studio.app"
        info = plistlib.loads((candidate/"Contents/Info.plist").read_bytes())
        if (info["CFBundleIdentifier"] != "com.eder4ik.relaydesktop" or
                info["CFBundleShortVersionString"] != version):
            raise ValueError("Unexpected Mac application")
        subprocess.run(["/usr/bin/codesign", "--verify", "--deep", "--strict", candidate], check=True)
        # RENAME_SWAP is atomic on APFS. A failed exchange leaves the running copy intact.
        libc = ctypes.CDLL(None, use_errno=True)
        if libc.renamex_np(os.fsencode(candidate), os.fsencode(bundle), 2):
            raise OSError(ctypes.get_errno(), "Cannot exchange application bundles")


def install_windows(package, digest):
    # The embedded Python and its DLLs must be unlocked before Windows Installer runs.
    system = Path(os.environ["SystemRoot"])/"System32"
    script = r"""
$ErrorActionPreference = 'Stop'
$parent = Get-Process -Id $env:STUDIO_PID -ErrorAction SilentlyContinue
if ($parent) { $parent.WaitForExit() }
$msi = $env:STUDIO_MSI
if ((Get-FileHash -LiteralPath $msi -Algorithm SHA256).Hash -ne $env:STUDIO_DIGEST) { exit 1 }
$log = Join-Path (Split-Path -LiteralPath $msi) 'install.log'
$job = Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" -Wait -PassThru -ArgumentList ('/i "' + $msi + '" /qn /norestart MSIRESTARTMANAGERCONTROL=Disable REBOOT=ReallySuppress /L*v "' + $log + '"')
if ($job.ExitCode -eq 0) { Remove-Item -LiteralPath $msi }
exit $job.ExitCode
"""
    subprocess.Popen([system/"WindowsPowerShell/v1.0/powershell.exe", "-NoProfile", "-NonInteractive",
                      "-EncodedCommand", base64.b64encode(script.encode("utf-16le")).decode("ascii")],
                     env=dict(os.environ, STUDIO_PID=str(os.getpid()), STUDIO_MSI=str(package),
                              STUDIO_DIGEST=digest), cwd=package.parent, creationflags=subprocess.CREATE_NO_WINDOW,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


class Updater:
    def __init__(self, data, stop):
        self.cache = data/"updates"
        self.stop = stop
        self.pending = None
        self.bundle = None
        self.name = None

    def start(self):
        module = Path(__file__).resolve()
        if sys.platform == "darwin":
            bundle = next((p for p in module.parents if p.suffix == ".app"), None)
            if not bundle or bundle.parent not in (Path.home()/"Applications", Path("/Applications")):
                return
            self.bundle = bundle
            self.name = ARM if platform.machine() == "arm64" else INTEL
        elif os.name == "nt" and module.parent == Path(os.environ["LOCALAPPDATA"])/"Programs/Relay Desktop":
            self.name = WINDOWS
        else:
            return  # Development and portable copies must never replace an installation.
        threading.Thread(target=self.run, name="studio-updates", daemon=True).start()

    def log_error(self):
        try:
            self.cache.mkdir(parents=True, exist_ok=True)
            (self.cache/"error.log").write_text(traceback.format_exc(), encoding="utf-8")
        except OSError:
            pass

    def run(self):
        while not self.stop.is_set():
            try:
                self.cache.mkdir(mode=0o700, parents=True, exist_ok=True)
                with fetch(BASE+"/latest.json") as response:
                    release = manifest(response.read(MAX_MANIFEST+1))
                if version_number(release["version"]) > version_number(self.ready or VERSION):
                    package = download(release, self.name, self.cache)
                    self.pending = release, package
                for path in self.cache.glob("*-"+self.name):
                    if path.is_file() and (not self.pending or path != self.pending[1]):
                        path.unlink()
            except Exception:
                self.log_error()
            self.stop.wait(600)

    @property
    def ready(self):
        return self.pending[0]["version"] if self.pending else None

    def install(self):
        if not self.pending:
            return
        release, package = self.pending
        try:
            expected = release["files"][self.name]
            if describe(package) != expected:
                raise ValueError("Update changed after download")
            if self.name == WINDOWS:
                install_windows(package, expected["sha256"])
            else:
                install_mac(self.bundle, package, release["version"])
                package.unlink()
        except Exception:
            self.log_error()
