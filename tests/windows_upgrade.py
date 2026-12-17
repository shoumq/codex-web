"""Install a previous MSI, then upgrade via the installed app on a disposable runner."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root), str(root/"packaging")]
from studio_release import WINDOWS, describe

if sys.platform != "win32" or os.getenv("GITHUB_ACTIONS") != "true":
    sys.exit("Requires an isolated Windows Actions runner")

import windows

app = Path(os.environ["LOCALAPPDATA"])/"Programs/Relay Desktop"
if app.exists():
    sys.exit("Runner already has a desktop installation")

stamp = root/"studio_version.txt"
version = stamp.read_bytes()
with tempfile.TemporaryDirectory() as temp:
    folder = Path(temp)
    candidate = folder/WINDOWS
    shutil.copyfile(windows.DIST/WINDOWS, candidate)
    windows.DIST = folder/"previous"
    windows.VERSION = "2.1.2"
    try:
        stamp.write_text(windows.VERSION, encoding="ascii")
        windows.build()
    finally:
        stamp.write_bytes(version)
    subprocess.run(["msiexec.exe", "/i", windows.DIST/WINDOWS, "/qn", "/norestart"], check=True)
    python = app/"python.exe"
    code = """import sys, updates, threading
from pathlib import Path
manager = updates.Updater(Path.cwd(), threading.Event())
manager.stop.set()
manager.start()
assert manager.name == updates.WINDOWS and updates.VERSION == '2.1.2'
updates.install_windows(Path(sys.argv[1]), sys.argv[2])
"""
    subprocess.run([python, "-B", "-c", code, candidate, describe(candidate)["sha256"]], cwd=app, check=True)
    for _ in range(120):
        if (folder/"apply-error.log").exists():
            sys.exit((folder/"apply-error.log").read_text())
        if not candidate.exists():
            time.sleep(1)
            break
        time.sleep(1)
    else:
        log = folder/"install.log"
        if log.exists():
            print(log.read_text(encoding="utf-8", errors="replace")[-2000:])
        sys.exit("Windows Installer failed to complete the upgrade")
    assert (app/"studio_version.txt").read_bytes() == version
    subprocess.run([python, "-B", "-c", "import updates, desktop, server, nacl.signing, certifi; print(updates.VERSION)"],
                   cwd=app, check=True)
