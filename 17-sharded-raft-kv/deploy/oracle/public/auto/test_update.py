import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import update


class UpdateTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(directory.name)
        self.candidate = {"commit": "a" * 40, "run": 2, "attempt": 1}
        self.stage = Path("staged")
        for root, label in ((Path("."), "old"), (self.stage, "new")):
            (root / "site").mkdir(parents=True)
            for name in ("guest", "raft", "site/index.html"):
                (root / name).write_text(label)
        (self.stage / update.LIVE).write_text(json.dumps(self.candidate))

    def check_live(self, label):
        for name in ("guest", "raft", "site/index.html"):
            self.assertEqual(Path(name).read_text(), label)

    def test_stale_or_duplicate_release(self):
        update.LIVE.write_text(json.dumps(self.candidate))
        self.assertFalse(update.newer(self.candidate, update.LIVE))
        self.assertFalse(update.newer(dict(self.candidate, run=1, attempt=10), update.LIVE))
        self.assertTrue(update.newer(dict(self.candidate, attempt=2), update.LIVE))

    @patch("update.run", side_effect=subprocess.CalledProcessError(1, "gh"))
    @patch("update.download", return_value=Path("download"))
    @patch("update.unpack")
    def test_invalid_signature_never_extracted(self, unpack, download, run):
        with self.assertRaises(subprocess.CalledProcessError):
            update.stage(self.stage, self.candidate)
        unpack.assert_not_called()
        self.check_live("old")

    def archive(self, extra=None):
        with tarfile.open("release.tgz", "w:gz") as tar:
            for part in update.FILES:
                tar.add(self.stage / part, arcname=part)
            if extra:
                tar.addfile(extra, io.BytesIO())
        return Path("release.tgz")

    def test_reject_bad_archive(self):
        for index, name in enumerate(("site/../../outside", "/tmp/unsafe", "compose.yaml", "site/link")):
            entry = tarfile.TarInfo(name)
            if name == "site/link":
                entry.type = tarfile.SYMTYPE
                entry.linkname = "../../outside"
            with self.assertRaises(ValueError):
                update.unpack(self.archive(entry), Path(f"new{index}"), self.candidate)
        with self.assertRaises(ValueError):
            update.unpack(self.archive(), Path("other"), dict(self.candidate, run=9))

    @patch("update.compose", return_value=b"container-id\n")
    @patch("update.run")
    def test_docker_idle_check(self, run, compose):
        run.return_value = b"PID COMMAND\n1 /sbin/docker-init -- /guest\n2 /guest\n"
        self.assertTrue(update.idle())
        run.assert_called_once_with("docker", "top", "container-id", "-eo", "pid,args")
        for mode in ("benchmark", "sharded"):
            run.return_value = f"PID COMMAND\n2 /guest\n3 /raft -mode={mode}\n".encode()
            self.assertFalse(update.idle())
        run.return_value = b"PID COMMAND\n"
        self.assertFalse(update.idle())

    @patch("update.compose")
    @patch("update.idle", side_effect=[True, False])
    def test_visitor_arriving_during_switch(self, idle, compose):
        update.deploy(self.stage, self.candidate)
        compose.assert_called_with("start", "https")
        self.assertFalse(update.SWITCH.exists())
        self.check_live("old")

    @patch("update.compose")
    @patch("update.idle", return_value=True)
    @patch("update.health", side_effect=RuntimeError("unhealthy"))
    def test_failed_health_restores_old_release(self, health, idle, compose):
        with self.assertRaises(RuntimeError):
            update.deploy(self.stage, self.candidate)
        self.check_live("old")
        self.assertFalse(update.newer(self.candidate, update.FAILED))
        self.assertFalse(update.SWITCH.exists())

    @patch("update.compose")
    def test_interrupted_switch(self, compose):
        update.SWITCH.mkdir()
        (update.SWITCH / "version.json").write_text(json.dumps(self.candidate))
        Path("guest").rename(update.SWITCH / "guest")
        (self.stage / "guest").rename("guest")
        update.restore()
        self.check_live("old")

    @patch("update.compose")
    @patch("update.idle", return_value=True)
    @patch("update.health")
    def test_success_keeps_one_backup(self, health, idle, compose):
        dest = Path("unpacked")
        update.unpack(self.archive(), dest, self.candidate)
        update.deploy(dest, self.candidate)
        self.check_live("new")
        self.assertEqual(Path(".previous/raft").read_text(), "old")
        self.assertEqual(update.version(update.LIVE), self.candidate)
        self.assertFalse(update.SWITCH.exists())
        health.assert_called_once()
