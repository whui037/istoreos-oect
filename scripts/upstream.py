"""Resolve and check out a single iStoreOS revision for all build phases."""
from pathlib import Path
import re
import subprocess
import sys


def candidates(heads):
    branches = []
    for line in heads.splitlines():
        sha, ref = line.split()
        match = re.fullmatch(r"refs/heads/istoreos-(\d{2})\.(\d{2})", ref)
        if match:
            branches.append((ref.split("/", 2)[2], sha))
    # Both components are zero-padded, so lexical order is chronological.
    return sorted(branches, reverse=True)


def checkout(src, override):
    def git(*args):
        return subprocess.check_output(["git", "-C", src, *args], text=True).strip()

    if override:
        if override.startswith("-"):
            raise ValueError("Invalid upstream ref")
        git("check-ref-format", "refs/" + override)
        choices = [(override, override)]
    else:
        choices = candidates(git("ls-remote", "--heads", "origin", "refs/heads/istoreos-*"))

    for name, ref in choices:
        # Fetch the advertised SHA so a concurrent branch update cannot change it.
        git("fetch", "--depth=1", "origin", ref)
        sha = git("rev-parse", "FETCH_HEAD^{commit}")
        if not override and sha != ref:
            raise ValueError(f"Fetched commit differs from advertised head of {name}")
        definitions = git("show", sha + ":include/version.mk")
        match = re.search(
            r"^VERSION_NUMBER\s*:=\s*\$\(if\s+\$\(VERSION_NUMBER\),\$\(VERSION_NUMBER\),([^)]*)\)",
            definitions, re.MULTILINE)
        version = match.group(1).strip() if match else "unknown"
        if not version or version == "unknown":
            raise ValueError(f"Cannot determine release version for {name}")
        if not override:
            series = name.split("-", 1)[1]
            if not re.fullmatch(re.escape(series) + r"\.\d+", version):
                print(f"Skipping {name} ({version})", flush=True)
                continue
        git("checkout", "--detach", sha)
        mode = "manual" if override else "auto"
        record = (f"iStoreOS source: {sha}\niStoreOS ref ({mode}): {name}\n"
                  f"iStoreOS version: {version}\n")
        (src.parent / "upstream.txt").write_text(record)
        print(record, end="")
        return
    raise ValueError("No stable iStoreOS series found. Specify OEC_UPSTREAM_REF explicitly.")


if __name__ == "__main__":
    try:
        checkout(Path(sys.argv[1]), sys.argv[2])
    except (ValueError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
