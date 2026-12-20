#!/usr/bin/env python3
"""Build and validate the OEC GPT sysupgrade container, never a factory image."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import struct
import tempfile
import uuid
import zlib

SECTOR = 512
LAYOUT = {
    1: (16384, 8192, "uboot"),
    2: (24576, 8192, "misc"),
    3: (32768, 262144, "boot"),
    4: (294912, 8192, "env"),
    5: (303104, 131072, "kernel_op"),
    6: (434176, 524288, "rootfs"),
    7: (958464, 4194304, "userdata"),
    128: (34, 16350, ""),
}
LINUX_GUID = uuid.UUID("0fc63daf-8483-4772-8e79-3d69d8477de4")
BIOS_GUID = uuid.UUID("21686148-6449-6e6f-744e-656564454649")
LAST_LBA = 5152800
RAW_LENGTH = (LAYOUT[7][0] + 1) * SECTOR
HEADER = struct.Struct("<8sIIIIQQQQ16sQIII")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def make_gpt(disk_id):
    table = bytearray(128 * 128)
    for number, (start, length, name) in LAYOUT.items():
        position = (number - 1) * 128
        type_id = BIOS_GUID if number == 128 else LINUX_GUID
        partition_id = uuid.UUID(int=disk_id.int | number)
        struct.pack_into("<16s16sQQQ", table, position, type_id.bytes_le,
                         partition_id.bytes_le, start, start + length - 1,
                         4 if number == 1 else 0)
        encoded = name.encode("utf-16-le")
        table[position + 56:position + 56 + len(encoded)] = encoded

    mbr = bytearray(SECTOR)
    struct.pack_into("<B3sB3sII", mbr, 446, 0, b"\x00\x02\x00", 0xee,
                     b"\xff\xff\xff", 1, LAST_LBA)
    mbr[510:512] = b"\x55\xaa"
    header = bytearray(SECTOR)
    HEADER.pack_into(header, 0, b"EFI PART", 0x10000, HEADER.size, 0, 0,
                     1, LAST_LBA, 34, LAYOUT[7][0] + LAYOUT[7][1] - 1,
                     disk_id.bytes_le, 2, 128, 128, zlib.crc32(table))
    struct.pack_into("<I", header, 16, zlib.crc32(header[:HEADER.size]))
    return mbr + header + table


def pack(kernel, rootfs, output):
    require(kernel.stat().st_size == LAYOUT[5][1] * SECTOR, "kernel FAT must be exactly 64 MiB")
    require(0 < rootfs.stat().st_size <= LAYOUT[6][1] * SECTOR,
            "SquashFS exceeds the 256 MiB rootfs partition")
    with rootfs.open("rb") as stream:
        require(stream.read(4) == b"hsqs", "rootfs is not SquashFS")
    disk_id = uuid.UUID(int=uuid.uuid5(uuid.NAMESPACE_URL, digest(kernel) + digest(rootfs)).int & ~255)
    with output.open("wb") as stream:
        stream.write(make_gpt(disk_id))
        # The reserved regions contain no bootloader. Only p5/p6 are upgrade payloads.
        for number, payload in ((5, kernel), (6, rootfs)):
            stream.seek(LAYOUT[number][0] * SECTOR)
            with payload.open("rb") as source:
                shutil.copyfileobj(source, stream)
        stream.seek(LAYOUT[7][0] * SECTOR)
        stream.write(b"RESET000")
        stream.truncate(RAW_LENGTH)
    verify_raw(output)


def verify_raw(image):
    with image.open("rb") as stream:
        mbr = stream.read(SECTOR)
        require(len(mbr) == SECTOR and mbr[510:512] == b"\x55\xaa" and mbr[450] == 0xee,
                "missing GPT protective MBR")
        header = bytearray(stream.read(SECTOR))
        signature, version, size, checksum, _, current, alternate, first, last, _, table_lba, count, entry_size, table_crc = HEADER.unpack_from(header)
        require((signature, version, size, current, alternate, first, last, table_lba, count, entry_size) ==
                (b"EFI PART", 0x10000, 92, 1, LAST_LBA, 34, 5152767, 2, 128, 128), "unexpected GPT header")
        struct.pack_into("<I", header, 16, 0)
        require(zlib.crc32(header[:size]) == checksum, "GPT header CRC mismatch")
        table = stream.read(count * entry_size)
        require(len(table) == count * entry_size and zlib.crc32(table) == table_crc, "GPT entry CRC mismatch")
        actual = {}
        for index in range(count):
            entry = table[index * entry_size:(index + 1) * entry_size]
            if not any(entry[:16]):
                continue
            start, last_sector, _ = struct.unpack_from("<QQQ", entry, 32)
            name = entry[56:].decode("utf-16-le").rstrip("\0")
            actual[index + 1] = (start, last_sector - start + 1, name)
        require(actual == LAYOUT, f"unexpected partition layout: {actual}")
        require(image.stat().st_size == RAW_LENGTH, "incorrect sysupgrade container length")
        stream.seek(LAYOUT[5][0] * SECTOR)
        boot_sector = stream.read(SECTOR)
        require(boot_sector[510:512] == b"\x55\xaa" and boot_sector[54:62] == b"FAT16   ", "p5 is not FAT16")
        stream.seek(LAYOUT[6][0] * SECTOR)
        require(stream.read(4) == b"hsqs", "p6 is not SquashFS")
        stream.seek(LAYOUT[7][0] * SECTOR)
        require(stream.read(8) == b"RESET000", "missing p7 marker")
    print("GPT CRCs, layout, p5 FAT16, p6 SquashFS and p7 marker verified")


def verify_compressed(image, extract):
    decompressor = zlib.decompressobj(31)
    with tempfile.TemporaryDirectory() as temporary:
        raw = Path(temporary) / "oec.img"
        with image.open("rb") as source, raw.open("wb") as destination:
            while block := source.read(1024 * 1024):
                destination.write(decompressor.decompress(block))
                require(destination.tell() <= RAW_LENGTH, "image exceeds expected decompressed length")
                if decompressor.eof:
                    trailer = decompressor.unused_data + source.read(65536)
                    require(not source.read(1), "unexpectedly large firmware trailer")
                    break
            else:
                raise ValueError("truncated gzip stream")
        verify_raw(raw)
        require(len(trailer) >= 24 and trailer[-16:-12] == b"FWx0", "fwtool metadata trailer missing")
        metadata = json.loads(trailer[8:-16])
        require(set(metadata["supported_devices"]) == {"onething,oec"} and metadata["compat_version"] == "1.0",
                "wrong device or compatibility version")
        require(metadata["version"]["target"] == "rockchip/armv8", "incorrect firmware target")
        print(json.dumps(metadata, ensure_ascii=False, indent=2))
        if extract:
            extract.mkdir(parents=True, exist_ok=True)
            with raw.open("rb") as source:
                for number, name in ((5, "kernel.fat"), (6, "rootfs.squashfs")):
                    start, size, _ = LAYOUT[number]
                    source.seek(start * SECTOR)
                    remaining = size * SECTOR
                    with (extract / name).open("wb") as destination:
                        while remaining:
                            block = source.read(min(remaining, 1024 * 1024))
                            require(block, "incomplete partition")
                            destination.write(block)
                            remaining -= len(block)
    print("firmware SHA-256:", digest(image))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    build = commands.add_parser("pack")
    for name in ("kernel", "rootfs", "output"):
        build.add_argument(f"--{name}", required=True, type=Path)
    verify = commands.add_parser("verify")
    verify.add_argument("image", type=Path)
    verify.add_argument("--extract", type=Path)
    args = parser.parse_args()
    if args.command == "pack":
        pack(args.kernel, args.rootfs, args.output)
    else:
        verify_compressed(args.image, args.extract)


if __name__ == "__main__":
    main()
