from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts.provenance import main, verify_release


SHA = "d981564d7e2fd77612a948f983dc4815c374f888"
UPSTREAM = f"iStoreOS source: {SHA}\niStoreOS ref (auto): istoreos-25.12\niStoreOS version: 25.12.6\n"
CONFIG = 'CONFIG_VERSION_CODE="2026122209"'
METADATA = {"dist": "iStoreOS", "version": "25.12.6", "revision": "r0-d981564"}
RELEASE = """DISTRIB_ID='iStoreOS'
DISTRIB_RELEASE='25.12.6'
DISTRIB_REVISION='r0-d981564'
DISTRIB_TARGET='rockchip/armv8'
DISTRIB_DESCRIPTION='iStoreOS 25.12.6 2026122209'
"""


class ProvenanceTests(unittest.TestCase):
    def test_release(self):
        verify_release(UPSTREAM, CONFIG, RELEASE, METADATA)
        for field, wrong in (("version", "25.12.7"), ("revision", "r0-abcdef0")):
            with self.subTest(field=field), self.assertRaises(ValueError):
                verify_release(UPSTREAM, CONFIG, RELEASE, {**METADATA, field: wrong})
        for value in ("25.12.6", "r0-d981564", "2026122209"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                verify_release(UPSTREAM, CONFIG, RELEASE.replace(value, "old"), METADATA)

    @patch("scripts.provenance.subprocess.check_output")
    def test_source_and_feed_drift(self, run):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root / "istoreos"
            (root / "upstream.txt").write_text(UPSTREAM)
            heads = {src: SHA, src / "feeds/luci": "a" * 40, src / "feeds/packages": "b" * 40}
            for repo in heads:
                (repo / ".git").mkdir(parents=True)

            def command(args, **kwargs):
                if args[0] == "git":
                    return heads[args[2]]
                return "packages\nluci\n"

            run.side_effect = command
            main(src, "record")
            main(src, "check")
            record = (root / "source-revisions.txt").read_text()
            self.assertEqual(record, (src / "files/etc/oect-source-revisions").read_text())
            self.assertIn("luci " + "a" * 40, record)
            self.assertIn("packages " + "b" * 40, record)
            (root / "embedded-revisions").write_text(record.replace("a" * 40, "c" * 40))
            with self.assertRaisesRegex(ValueError, "Embedded"):
                main(src, "verify")
            for repo in heads:
                with patch.dict(heads, {repo: "c" * 40}), self.assertRaises(ValueError):
                    main(src, "check")
            (src / "feeds/luci/.git").rmdir()
            with self.assertRaisesRegex(ValueError, "Missing Git checkout"):
                main(src, "check")
