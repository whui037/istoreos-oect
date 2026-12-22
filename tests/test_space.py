import importlib.util
import io
from contextlib import redirect_stdout
from pathlib import Path
import struct
import tempfile
import unittest

spec = importlib.util.spec_from_file_location(
    "space", Path(__file__).parents[1] / "scripts/firmware-space.py"
)
space = importlib.util.module_from_spec(spec)
spec.loader.exec_module(space)


class SpaceTests(unittest.TestCase):
    def test_space_excludes_fat_padding_and_squashfs_padding(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            kernel = directory / "kernel.fat"
            with kernel.open("wb") as stream:
                stream.seek(11)
                # 8192 sectors, 1 reserved, 2 FATs of 32 sectors, 31 root sectors.
                stream.write(struct.pack("<HBHBHHBHHHII", 512, 1, 1, 2, 496,
                                         8192, 248, 32, 0, 0, 0, 0))
                stream.seek(512 + 4)
                stream.write(b"\xff\xff" * 1952)
                stream.truncate(4 * 1024**2)
            with (directory / "rootfs.squashfs").open("wb") as stream:
                stream.seek(40)
                stream.write(struct.pack("<Q", 3 * 1024**2))
                stream.truncate(4 * 1024**2)
            output = io.StringIO()
            with redirect_stdout(output):
                space.report(directory, kernel)
            self.assertIn("p5 FAT16 | 4.00 | 1.00 | 3.00 | 25.0%", output.getvalue())
            self.assertIn("p6 SquashFS | 4.00 | 3.00 | 1.00 | 75.0%", output.getvalue())
