"""Build or install the repository-scoped Artifact Board plugin. Python 3.11+."""
import argparse
import json
from pathlib import Path
import re
import sys
import tomllib
from urllib.parse import urlsplit
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

NAME = "artifact-board"
SKILLS = ["skills/artifact-board/SKILL.md", "skills/artifact-board/assets/person.yaml",
          "skills/artifact-board-init/SKILL.md", "skills/artifact-board-init/scripts/profile.py"]
LOCAL = "http://127.0.0.1:19486/mcp"


def build():
    root = Path(__file__).resolve().parents[1]
    assets = root / ".agents"
    version = json.loads((assets / "plugin.json").read_bytes())["version"]
    archive = root / "dist" / f"{NAME}-plugin-{version}.zip"
    archive.parent.mkdir(exist_ok=True)
    files = {name: assets / name for name in ["plugin.json", *SKILLS]}
    files.update({"__main__.py": Path(__file__), "LICENSE": root / "LICENSE",
                  "README.md": root / "docs/plugin.md"})
    with ZipFile(archive, "w") as package:
        for name, source in files.items():
            package.writestr(ZipInfo(name), source.read_bytes(), compress_type=ZIP_DEFLATED)
    print(archive)


def install(package, clients, url, preview, token_auth=False):
    remote = url != LOCAL
    u = urlsplit(url)
    if remote and (u.scheme != "https" or not u.hostname or u.username is not None
                   or u.query or u.fragment or not re.fullmatch(r'https://[a-zA-Z0-9.:-]+/([a-zA-Z0-9_-]+/)*mcp', url)):
        raise ValueError("Use a plain HTTPS /mcp URL without credentials, or omit --url for local demo")
    root = Path.cwd().resolve()
    if not (root / ".git").exists() or root == Path.home().resolve():
        raise ValueError("Run from the target Git repository root, never your home directory")
    changes = {}

    def current(name):
        path = root / name
        if any(p.is_symlink() for p in [path, *path.parents] if p.is_relative_to(root)):
            raise ValueError(f"Refusing symlink in {name}")
        if not path.exists():
            return None
        if not path.is_file() or path.stat().st_nlink != 1:
            raise ValueError(f"Expected regular file at {name}")
        return path.read_bytes()

    def plan(name, data, merge=False):
        old = current(name)
        if old == data:
            return
        if old is not None and not merge:
            raise ValueError(f"Conflict at {name}. Review the existing file before installing.")
        changes[name] = data

    def write_json(name, obj):
        plan(name, (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode(), True)

    def config(name):
        data = current(name)
        return {} if data is None else json.loads(data)

    def add(table, key, entry, name):
        if key in table:
            if table[key] != entry:
                raise ValueError(f"Conflicting {key} in {name}")
            return False
        table[key] = entry
        return True

    if "codex" in clients:
        folder = f"plugins/{NAME}"
        for file in ["plugin.json", *SKILLS, "LICENSE"]:
            plan(f"{folder}/{file}", package.read(file))
        mp = ".agents/plugins/marketplace.json"
        market = config(mp) if current(mp) is not None else {"name": "board-local", "plugins": []}
        if not re.fullmatch(r"[\w.-]+", market["name"]):
            raise ValueError("Invalid marketplace name")
        entry = {"name": NAME, "source": {"source": "local", "path": "./" + folder},
                 "policy": {"installation": "AVAILABLE", "authentication": "ON_INSTALL"},
                 "category": "Productivity"}
        same = [x for x in market["plugins"] if x["name"] == NAME]
        if same and same != [entry]:
            raise ValueError(f"Conflict in {mp}")
        if not same:
            market["plugins"].append(entry)
            write_json(mp, market)
        cfg = ".codex/config.toml"
        raw = (current(cfg) or b"").decode()
        settings = tomllib.loads(raw)
        plugin = NAME + "@" + market["name"]
        additions = []
        if add(settings.setdefault("plugins", {}), plugin, {"enabled": True}, cfg):
            additions.append(f'[plugins."{plugin}"]\nenabled = true')
        server = {"url": url}
        if remote and token_auth:
            server["bearer_token_env_var"] = "ARTIFACT_BOARD_TOKEN"
        if add(settings.setdefault("mcp_servers", {}), NAME, server, cfg):
            additions.append(f"[mcp_servers.{NAME}]\n" + "\n".join(
                f"{k} = {json.dumps(v)}" for k, v in server.items()))
        if additions:
            combined = raw + ("\n\n" if raw else "") + "\n\n".join(additions) + "\n"
            tomllib.loads(combined)
            plan(cfg, combined.encode(), True)

    for client, cfg, key in (("gemini", ".gemini/settings.json", "httpUrl"),
                             ("kiro", ".kiro/settings/mcp.json", "url")):
        if client not in clients:
            continue
        for file in [*SKILLS, "LICENSE"]:
            plan(f".{client}/{file}" if file != "LICENSE" else
                 f".{client}/skills/artifact-board/LICENSE", package.read(file))
        settings = config(cfg)
        server = {key: url}
        if remote and token_auth:
            server["headers"] = {"Authorization": "Bearer ${ARTIFACT_BOARD_TOKEN}"}
        if add(settings.setdefault("mcpServers", {}), NAME, server, cfg):
            write_json(cfg, settings)

    for name, data in changes.items():
        print("Would write" if preview else "Writing", name)
        if not preview:
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
    if not changes:
        print("Already installed.")


def main():
    if Path(sys.argv[0]).suffix == ".py":
        return build()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--clients", nargs="+", choices=["codex", "gemini", "kiro"],
                        default=["codex", "gemini", "kiro"])
    parser.add_argument("--url", default=LOCAL, help="Shared HTTPS MCP URL (default: local worker)")
    parser.add_argument("--token-auth", action="store_true", help="Use ARTIFACT_BOARD_TOKEN instead of browser OAuth")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    with ZipFile(sys.argv[0]) as package:
        install(package, args.clients, args.url, args.dry_run, args.token_auth)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError, AttributeError) as exc:
        sys.exit(f"Plugin setup failed: {exc}")
