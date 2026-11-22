#!/usr/bin/env python3
"""Extract only regular files and directories from an untrusted vault archive."""
from pathlib import Path
import shutil
import sys
import tarfile


def extract(archive: Path, destination: Path) -> None:
    if not destination.is_dir() or any(destination.iterdir()):
        raise ValueError("destination must be an existing empty directory")
    with tarfile.open(archive, mode="r:") as tar:
        members = tar.getmembers()
        if not members:
            raise ValueError("archive is empty")
        seen = set()
        for member in members:
            name = member.name.rstrip("/")
            parts = name.split("/")
            if (not name or "\\" in name or any(part in ("", ".", "..") for part in parts)
                    or parts[0] != "storage" or not (member.isdir() or member.isreg())):
                raise ValueError(f"unsafe archive member: {member.name!r}")
            if name in seen:
                raise ValueError(f"duplicate archive member: {member.name!r}")
            seen.add(name)
        for member in members:
            target = destination.joinpath(*member.name.rstrip("/").split("/"))
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                source = tar.extractfile(member)
                if source is None:
                    raise ValueError(f"missing archive data: {member.name!r}")
                with source, target.open("xb") as output:
                    shutil.copyfileobj(source, output)
        if not (destination / "storage").is_dir():
            raise ValueError("archive does not contain storage/")


if __name__ == "__main__":
    try:
        if len(sys.argv) != 3:
            raise ValueError("usage: safe_vault_extract.py ARCHIVE EMPTY_DESTINATION")
        extract(Path(sys.argv[1]), Path(sys.argv[2]))
    except (OSError, ValueError, tarfile.TarError) as error:
        print(f"UNSAFE VAULT ARCHIVE: {error}", file=sys.stderr)
        sys.exit(1)
