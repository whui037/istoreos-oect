"""Report space in the two partitions extracted by oec-image.py."""
from pathlib import Path
import struct
import sys


def fat_free(stream):
    # FAT16 BPB starts at offset 11. Only count clusters in the data area.
    stream.seek(11)
    sector, cluster, reserved, copies, entries, small, _, sectors_per_fat, _, _, _, large = (
        struct.unpack("<HBHBHHBHHHII", stream.read(25))
    )
    root = (entries * 32 + sector - 1) // sector
    data = (small or large) - reserved - copies * sectors_per_fat - root
    count = data // cluster
    if not 4085 <= count < 65525 or (count + 2) * 2 > sectors_per_fat * sector:
        raise ValueError("Invalid FAT16 cluster count")
    stream.seek(reserved * sector + 4)  # skip reserved entries 0 and 1
    table = struct.unpack(f"<{count}H", stream.read(count * 2))
    return table.count(0) * sector * cluster


def report(directory, image):
    kernel = directory / "kernel.fat"
    root = directory / "rootfs.squashfs"
    with kernel.open("rb") as stream:
        kernel_free = fat_free(stream)
    with root.open("rb") as stream:
        stream.seek(40)  # SquashFS v4 bytes_used excludes partition padding
        used, = struct.unpack("<Q", stream.read(8))
    mib = 1024 ** 2
    print("### 固件空间")
    print(f"\n升级包大小 {image.stat().st_size / mib:.2f} MiB\n")
    print("| 分区 | 容量 (MiB) | 已用 (MiB) | 剩余 (MiB) | 使用率 |")
    print("|---|---:|---:|---:|---:|")
    for name, path, free in (("p5 FAT16", kernel, kernel_free),
                             ("p6 SquashFS", root, root.stat().st_size - used)):
        total = path.stat().st_size
        if not 0 <= free < total:
            raise ValueError(f"Invalid space usage for {name}")
        taken = total - free
        print(f"| {name} | {total / mib:.2f} | {taken / mib:.2f} | "
              f"{free / mib:.2f} | {taken / total:.1%} |")
    print("\np5 已用包含文件系统开销。p6 剩余表示固件扩容余量，不代表运行时可写空间。")


if __name__ == "__main__":
    report(Path(sys.argv[1]), Path(sys.argv[2]))
