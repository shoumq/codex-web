"""Offline release protocol tests with disposable keys and no installed app."""
import base64
import io
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization
from nacl.exceptions import BadSignatureError

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root), str(root/"packaging")]
import receive
import updates
from studio_release import FILES, ARM, describe, version_number


class Releases(unittest.TestCase):
    def setUp(self):
        self.private = Ed25519PrivateKey.generate()
        self.key = self.private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for name in FILES:
            (self.root/name).write_bytes(name.encode())
        self.folder = self.root/"releases"
        self.folder.mkdir()
        self.data = b"".join(name.encode() for name in FILES)

    def signed(self, version):
        raw = json.dumps(dict(commit="b"*40, version=version,
                              files={n: describe(self.root/n) for n in FILES})).encode()
        return json.dumps(dict(signature=base64.b64encode(self.private.sign(raw)).decode(),
                               payload=base64.b64encode(raw).decode())).encode()+b"\n"

    def test_receive(self):
        for version in ("2.1.9", "2.1.10", "2.1.9"):
            receive.receive(io.BytesIO(self.signed(version)+self.data), self.folder, self.key)
        with self.assertRaises(ValueError):
            receive.receive(io.BytesIO(self.signed("2.1.11")+self.data[:-1]), self.folder, self.key)
        self.assertEqual((self.folder/"current").resolve().name, "2.1.10")
        self.assertFalse((self.folder/"2.1.11").exists())

    def test_client(self):
        raw = self.signed("2.1.10")
        with self.assertRaises(BadSignatureError):
            updates.manifest(raw)
        with patch.object(updates, "PUBLIC_KEY", self.key):
            release = updates.manifest(raw)
        with patch.object(updates, "fetch", return_value=io.BytesIO(b"x"*len(ARM))):
            with self.assertRaises(ValueError):
                updates.download(release, ARM, self.root)
        with patch.object(updates, "fetch", return_value=io.BytesIO(ARM.encode())):
            package = updates.download(release, ARM, self.root)
        manager = updates.Updater(self.root, threading.Event())
        manager.name = ARM
        manager.pending = release, package
        package.write_bytes(b"tampered")
        with patch.object(updates, "install_mac") as install:
            manager.install()
            install.assert_not_called()
        self.assertTrue((manager.cache/"error.log").exists())

    def test_versions(self):
        self.assertGreater(version_number("2.1.10"), version_number("2.1.9"))
        for bad in ["../2.1.9", "2.1.3a", "2.1.70000", "2.01.1"]:
            with self.assertRaises(ValueError):
                version_number(bad)


if __name__ == "__main__":
    unittest.main()
