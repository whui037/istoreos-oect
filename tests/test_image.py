import importlib.util
from pathlib import Path
import struct
import tempfile
import unittest
import uuid

spec = importlib.util.spec_from_file_location("oec_image", Path(__file__).parents[1] / "scripts/oec-image.py")
image = importlib.util.module_from_spec(spec)
spec.loader.exec_module(image)


class ImageLayoutTests(unittest.TestCase):
    def make_fixture(self, path):
        with path.open("wb") as stream:
            stream.write(image.make_gpt(uuid.UUID("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeee00")))
            stream.seek(image.LAYOUT[5][0] * image.SECTOR + 54)
            stream.write(b"FAT16   ")
            stream.seek(image.LAYOUT[5][0] * image.SECTOR + 510)
            stream.write(b"\x55\xaa")
            stream.seek(image.LAYOUT[6][0] * image.SECTOR)
            stream.write(b"hsqs")
            stream.seek(image.LAYOUT[7][0] * image.SECTOR)
            stream.write(b"RESET000")
            stream.truncate(image.RAW_LENGTH)

    def test_expected_layout(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "image.img"
            self.make_fixture(path)
            image.verify_raw(path)

    def test_rejects_corrupt_gpt(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "image.img"
            self.make_fixture(path)
            with path.open("r+b") as stream:
                stream.seek(1024 + 128 * 4 + 32)
                stream.write(struct.pack("<Q", 303105))
            with self.assertRaisesRegex(ValueError, "GPT entry CRC"):
                image.verify_raw(path)

    def test_rejects_missing_rootfs(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "image.img"
            self.make_fixture(path)
            with path.open("r+b") as stream:
                stream.seek(image.LAYOUT[6][0] * image.SECTOR)
                stream.write(b"bad!")
            with self.assertRaisesRegex(ValueError, "p6"):
                image.verify_raw(path)

    def test_rejects_truncation(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "image.img"
            self.make_fixture(path)
            with path.open("r+b") as stream:
                stream.truncate(image.RAW_LENGTH - 512)
            with self.assertRaisesRegex(ValueError, "length"):
                image.verify_raw(path)


if __name__ == "__main__":
    unittest.main()
