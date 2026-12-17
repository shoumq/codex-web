"""Sign one release, then stream it to the restricted SSH receiver."""
import base64
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from cryptography.hazmat.primitives.serialization import load_pem_private_key
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from studio_release import FILES, PUBLIC_KEY, describe, verified

HOST = "186.243.219.143"
HOST_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKsPVIWCJmRe3F962QkzOwkim7XEAjUCBndsL7Z7EK6j"


def publish():
    folder = ROOT/"dist/downloads"
    key = load_pem_private_key(os.environ.pop("STUDIO_SIGNING_KEY").encode(), password=None)
    version = (ROOT/"studio_version.txt").read_text().strip()
    payload = json.dumps(dict(version=version, commit=os.environ["GITHUB_SHA"],
                              files={n: describe(folder/n) for n in FILES}), sort_keys=True).encode()
    envelope = json.dumps(dict(payload=base64.b64encode(payload).decode(),
                               signature=base64.b64encode(key.sign(payload)).decode())).encode()
    verified(envelope, Ed25519PublicKey.from_public_bytes(PUBLIC_KEY).verify)
    with tempfile.TemporaryDirectory() as tmp:
        identity, hosts = Path(tmp)/"id", Path(tmp)/"hosts"
        identity.write_text(os.environ.pop("STUDIO_SSH_KEY").strip()+"\n")
        identity.chmod(0o600)
        hosts.write_text(f"{HOST} {HOST_KEY}\n")
        for attempt in range(3):
            with subprocess.Popen(["ssh", "-T", "-F", "/dev/null", "-i", identity, "-o", "BatchMode=yes",
                                   "-o", "IdentitiesOnly=yes", "-o", "StrictHostKeyChecking=yes",
                                   "-o", f"UserKnownHostsFile={hosts}", "-o", "ConnectTimeout=50",
                                   "-o", "ServerAliveInterval=20", "studio-publish@"+HOST],
                                  stdin=subprocess.PIPE) as ssh:
                try:
                    ssh.stdin.write(envelope + b"\n")
                    for name in FILES:
                        with (folder/name).open("rb") as f:
                            shutil.copyfileobj(f, ssh.stdin)
                    ssh.stdin.close()
                except BrokenPipeError:
                    pass
                if ssh.wait() == 0:
                    return
        raise RuntimeError("Publication failed")


if __name__ == "__main__":
    publish()
