import importlib.util
import gzip
from pathlib import Path
import shutil
import struct
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("oec_image", Path(__file__).parents[1] / "scripts/oec-image.py")
image = importlib.util.module_from_spec(spec)
spec.loader.exec_module(image)
BOOT_PREFIX = Path(__file__).parents[1] / "device/oec-boot-prefix.img.gz"


class ImageLayoutTests(unittest.TestCase):
    def make_fixture(self, path):
        with path.open("wb") as stream:
            with gzip.open(BOOT_PREFIX, "rb") as source:
                shutil.copyfileobj(source, stream)
            stream.seek(image.LAYOUT[5][0] * image.SECTOR + 54)
            stream.write(b"FAT16   ")
            stream.seek(image.LAYOUT[5][0] * image.SECTOR + 510)
            stream.write(b"\x55\xaa")
            stream.seek(image.LAYOUT[6][0] * image.SECTOR)
            stream.write(b"hsqs")
            stream.seek(image.LAYOUT[7][0] * image.SECTOR)
            stream.write(image.RESET_MARKER)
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

    def test_rejects_corrupt_bootloader(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "image.img"
            self.make_fixture(path)
            with path.open("r+b") as stream:
                stream.seek(image.LAYOUT[1][0] * image.SECTOR)
                stream.write(b"\x00")
            with self.assertRaisesRegex(ValueError, "boot prefix SHA-256"):
                image.verify_raw(path)

    def test_pack_includes_reference_boot_prefix(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            kernel = directory / "kernel.fat"
            rootfs = directory / "rootfs.squashfs"
            output = directory / "image.img"
            with kernel.open("wb") as stream:
                stream.seek(54)
                stream.write(b"FAT16   ")
                stream.seek(510)
                stream.write(b"\x55\xaa")
                stream.truncate(image.LAYOUT[5][1] * image.SECTOR)
            rootfs.write_bytes(b"hsqs")
            image.pack(kernel, rootfs, output, BOOT_PREFIX)
            with output.open("rb") as stream:
                image.validate_boot_prefix(stream)
                stream.seek(image.LAYOUT[6][0] * image.SECTOR)
                self.assertEqual(stream.read(4), b"hsqs")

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
