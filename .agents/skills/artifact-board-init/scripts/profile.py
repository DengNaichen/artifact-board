"""Read one local profile or merge an explicitly requested JSON patch from stdin."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import yaml


def profile(root, key, patch=None):
    if not re.fullmatch(r"me|people/[\w-]{1,80}", key):
        raise ValueError("Use me or people/<stable-id>")
    path = root / (key + ".yaml")
    if root.is_symlink() or path.parent.is_symlink() or path.is_symlink():
        raise ValueError("Refusing a linked profile path")
    fields = ("name", "role", "communication") if key == "me" else (
        "name", "role", "relationship", "communication", "ignore")
    current = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else {}
    if not isinstance(current, dict):
        raise ValueError("Expected a YAML mapping")
    if patch is not None:
        if not isinstance(patch, dict) or not patch or set(patch) - set(fields):
            raise ValueError("Supply a nonempty patch of profile fields")
        if any(isinstance(v, str) and not v.strip() for v in patch.values()):
            raise ValueError("Omit missing fields or explicitly use 未知")
        current.update(patch)
    for field in fields:
        if field in current and type(current[field]) is not (bool if field == "ignore" else str):
            raise ValueError("Invalid type for " + field)
    if patch is not None:
        if not current.get("name", "").strip():
            raise ValueError("Name required when saving")
        for directory in {root, path.parent}:
            directory.mkdir(mode=0o700, parents=True, exist_ok=True)
            directory.chmod(0o700)
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                         delete=False) as tmp:
            try:
                yaml.safe_dump(current, tmp, allow_unicode=True, sort_keys=False)
                tmp.close()
                os.replace(tmp.name, path)
            finally:
                Path(tmp.name).unlink(missing_ok=True)
    ignored = key != "me" and current.get("ignore", False)
    visible = ("name", "ignore") if ignored else fields
    return {"profile": {f: current[f] for f in visible if f in current},
            "missing": [f for f in visible if f != "ignore" and not current.get(f, "").strip()]}


def project_dir():
    repo = subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).rstrip("\n")
    key = hashlib.sha256(os.fsencode(Path(repo).resolve())).hexdigest()[:24]
    return Path.home() / ".config" / "artifact-board" / "projects" / key


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["read", "merge", "directory"])
    parser.add_argument("key", nargs="?")
    args = parser.parse_args()
    try:
        root = project_dir()
        if args.action == "directory":
            print(root)
            sys.exit(0)
        if not args.key:
            parser.error("Specify me or people/<stable-id>")
        result = profile(root, args.key,
                         json.load(sys.stdin) if args.action == "merge" else None)
    except (ValueError, OSError, subprocess.CalledProcessError, yaml.YAMLError) as exc:
        sys.exit(f"Profile error ({type(exc).__name__}). Check ID, fields, YAML and permissions.")
    print(json.dumps(result, ensure_ascii=False))
