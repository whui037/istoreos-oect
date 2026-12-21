#!/usr/bin/env python3
"""Build a self-contained APK using the APK v2 package format."""
import gzip
import hashlib
import io
import re
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FILES = ROOT / "files"
NAME = "luci-app-maofan-oect"
ARCH = "aarch64_generic"
DEPENDENCIES = ["luci-base", "luci-compat", "luci-app-quickstart", "ucode", "ucode-mod-fs", "ucode-mod-ubus", "ucode-mod-uci", "rpcd"]


def archive(entries, *, end_markers=True):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w", format=tarfile.PAX_FORMAT) as tar:
        for name, data, mode in entries:
            info = tarfile.TarInfo(name)
            info.mode = mode
            if data is None:
                info.type = tarfile.DIRTYPE
                tar.addfile(info)
            else:
                info.size = len(data)
                if end_markers:
                    info.pax_headers = {"APK-TOOLS.checksum.SHA1": hashlib.sha1(data).hexdigest()}
                tar.addfile(info, io.BytesIO(data))
        offset = tar.offset
    return gzip.compress(buffer.getvalue() if end_markers else buffer.getvalue()[:offset], mtime=0)


def main():
    makefile = (ROOT / "Makefile").read_text()
    version = re.search(r"^PKG_VERSION:=(.+)$", makefile, re.M).group(1)
    release = re.search(r"^PKG_RELEASE:=(.+)$", makefile, re.M).group(1)
    version = f"{version}-r{release}"
    entries = [
        (path.relative_to(FILES).as_posix(), path.read_bytes() if path.is_file() else None,
         path.stat().st_mode & 0o777)
        for path in sorted(FILES.rglob("*"))
        if not path.name.startswith(".")
    ]
    data = archive(entries)
    metadata = [
        f"pkgname = {NAME}",
        f"pkgver = {version}",
        "pkgdesc = MaoFan theme and dashboard for iStoreOS OECT",
        "url = https://github.com/huladabang/luci-theme-maofan",
        f"arch = {ARCH}",
        "license = Apache-2.0",
        f"size = {sum(len(content) for _, content, _ in entries if content is not None)}",
        f"datahash = {hashlib.sha256(data).hexdigest()}",
        *[f"depend = {dependency}" for dependency in DEPENDENCIES],
    ]
    def lifecycle(name):
        script = re.search(rf"define Package/{NAME}/{name}\n(.*?)\nendef", makefile, re.S)
        return script.group(1).replace("$$", "$").encode() + b"\n"
    control = archive([
        (".PKGINFO", ("\n".join(metadata) + "\n").encode(), 0o644),
        (".pre-install", lifecycle("preinst"), 0o755),
        (".pre-upgrade", lifecycle("preinst"), 0o755),
        (".post-install", lifecycle("postinst"), 0o755),
        (".post-upgrade", lifecycle("postinst"), 0o755),
    ], end_markers=False)
    output = ROOT / ".build" / f"{NAME}-{version}-{ARCH}.apk"
    output.parent.mkdir(exist_ok=True)
    output.write_bytes(control + data)
    print(output)


if __name__ == "__main__":
    main()
