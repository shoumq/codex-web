"""Forced SSH command. No client-supplied paths, commands or archive extraction."""
import fcntl
import os
from pathlib import Path
import shutil
import sys
import tempfile

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

sys.path.insert(0, str(Path(__file__).resolve().parent))
from studio_release import FILES, MAX_MANIFEST, PUBLIC_KEY, describe, verified, version_number

ROOT = Path("/opt/aidiplom/certbot/www/relay/releases")


def receive(stream, root=ROOT, key=PUBLIC_KEY):
    verify = Ed25519PublicKey.from_public_bytes(key).verify
    raw = stream.readline(MAX_MANIFEST+1)
    release = verified(raw, verify)
    version = release["version"]
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        stage = Path(tmp)
        for name in FILES:
            expected = release["files"][name]
            with (stage/name).open("xb") as file:
                left = expected["size"]
                while left:
                    block = stream.read(min(left, 1024*1024))
                    if not block:
                        raise ValueError("Truncated transfer")
                    file.write(block)
                    left -= len(block)
            if describe(stage/name) != expected:
                raise ValueError("Digest mismatch: "+name)
        if stream.read(1):
            raise ValueError("Unexpected data")
        (stage/"latest.json").write_bytes(raw)
        with (root/".publish.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            current = root/"current"
            if current.exists():
                previous = verified((current/"latest.json").read_bytes(), verify)
                if version_number(previous["version"]) > version_number(version):
                    print("Superseded by", previous["version"])
                    return
            target = root/version
            if target.exists():
                prior = verified((target/"latest.json").read_bytes(), verify)
                if prior["commit"] != release["commit"]:
                    raise ValueError("Version already used by another commit")
            else:
                stage.chmod(0o755)
                stage.rename(target)
            link = root/".next"
            link.unlink(missing_ok=True)
            link.symlink_to(version)
            link.replace(current)
            print("Published", version, release["commit"])
            versions = [d for d in root.iterdir() if d.name[0].isdigit() and d.is_dir() and not d.is_symlink()]
            for old in sorted(versions, key=lambda p: version_number(p.name))[:-20]:
                if old != target:
                    shutil.rmtree(old)


if __name__ == "__main__":
    os.umask(0o022)
    receive(sys.stdin.buffer)
