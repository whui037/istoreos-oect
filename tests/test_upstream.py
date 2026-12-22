from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts.upstream import checkout


class UpstreamTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.heads = {"25.12": "25.12.6", "26.06": "26.06.0-rc1",
                      "27.01-dev": "27.01.0", "26.06.1": "26.06.1"}
        self.calls = []
        mock = patch("scripts.upstream.subprocess.check_output", self.git)
        mock.start()
        self.addCleanup(mock.stop)

    def git(self, command, text):
        action, *args = command[3:]
        self.calls.append(action)
        if action == "ls-remote":
            return "\n".join(f"{key}\trefs/heads/istoreos-{key}" for key in self.heads)
        if action == "fetch":
            self.fetched = args[-1]
        if action == "rev-parse":
            return self.fetched
        if action == "show":
            version = self.heads.get(self.fetched, "SNAPSHOT")
            return "VERSION_NUMBER:=$(if $(VERSION_NUMBER),$(VERSION_NUMBER)," + version + ")"
        if action == "checkout":
            self.assertEqual(args, ["--detach", self.fetched])
        return ""

    def test_skip_prerelease_and_non_series(self):
        checkout(self.root / "src", "")
        self.assertEqual(self.fetched, "25.12")
        self.assertIn("ref (auto): istoreos-25.12", (self.root / "upstream.txt").read_text())

    def test_new_stable_series(self):
        self.heads["26.06"] = "26.06.0"
        checkout(self.root / "src", "")
        self.assertEqual(self.fetched, "26.06")

    def test_manual_override(self):
        for ref in ("istoreos-25.12", "refs/tags/v1", "a" * 40):
            checkout(self.root / "src", ref)
            self.assertEqual(self.fetched, ref)
        self.assertNotIn("ls-remote", self.calls)

    def test_no_stable_release(self):
        self.heads["25.12"] = "SNAPSHOT"
        with self.assertRaisesRegex(ValueError, "No stable"):
            checkout(self.root / "src", "")
        self.assertNotIn("checkout", self.calls)
