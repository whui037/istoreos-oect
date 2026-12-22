"""Record build inputs and verify the final OECT firmware against them."""
import json
from pathlib import Path
import re
import subprocess
import sys


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def snapshot(src):
    upstream = (src.parent / "upstream.txt").read_text()
    sha = output("git", "-C", src, "rev-parse", "HEAD")
    if upstream.splitlines()[0] != f"iStoreOS source: {sha}":
        raise ValueError("Upstream checkout differs from selected SHA")
    names = subprocess.check_output(["./scripts/feeds", "list", "-n"], cwd=src, text=True).split()
    if not names:
        raise ValueError("No feeds configured")
    lines = [upstream.rstrip()]
    for name in sorted(names):
        feed = src / "feeds" / name
        # Otherwise git may silently resolve HEAD from the parent iStoreOS repo.
        if not (feed / ".git").exists():
            raise ValueError(f"Missing Git checkout for feed {name}")
        lines.append(f"{name} " + output("git", "-C", feed, "rev-parse", "HEAD"))
    return "\n".join(lines) + "\n"


def verify_release(record, config, release, metadata):
    lines = record.splitlines()
    sha = lines[0].split()[-1]
    version = lines[2].split(": ", 1)[1]
    code = re.findall(r'^CONFIG_VERSION_CODE="([0-9]{10})"$', config, re.M)
    if len(code) != 1:
        raise ValueError("Missing or ambiguous build timestamp")
    revision = metadata["revision"]
    match = re.fullmatch(r"r\d+(?:\+\d+)?-([0-9a-f]{7,40})", revision)
    if not match or not sha.startswith(match.group(1)):
        raise ValueError(f"Firmware revision {revision} does not match {sha}")
    if metadata["version"] != version or metadata["dist"] != "iStoreOS":
        raise ValueError(f"Firmware metadata does not match iStoreOS {version}")
    expected = {
        "DISTRIB_ID": "iStoreOS", "DISTRIB_RELEASE": version,
        "DISTRIB_REVISION": revision, "DISTRIB_TARGET": "rockchip/armv8",
        "DISTRIB_DESCRIPTION": f"iStoreOS {version} {code[0]}",
    }
    for key, value in expected.items():
        actual = [line for line in release.splitlines() if line.startswith(key + "=")]
        if actual != [f"{key}='{value}'"]:
            raise ValueError(f"Expected {key}={value}, got {actual}")


def main(src, phase):
    record = snapshot(src)
    saved = src.parent / "source-revisions.txt"
    if phase == "record":
        saved.write_text(record)
        embedded = src / "files/etc/oect-source-revisions"
        embedded.parent.mkdir(parents=True, exist_ok=True)
        embedded.write_text(record)
        return
    if record != saved.read_text():
        raise ValueError("Source or feed revisions changed after prepare")
    if phase == "verify":
        if (src.parent / "embedded-revisions").read_bytes() != saved.read_bytes():
            raise ValueError("Embedded source or feed revisions differ from prepare")
        out = src.parent / "artifacts"
        verify_release(record, (src / ".config").read_text(),
                       (out / "openwrt_release").read_text(),
                       json.loads((out / "metadata.json").read_text())["version"])
        print("Verified upstream SHA, feed revisions, release and firmware metadata")


if __name__ == "__main__":
    main(Path.cwd(), sys.argv[1])
