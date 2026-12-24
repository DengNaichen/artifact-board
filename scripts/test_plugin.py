"""Run with python3 scripts/test_plugin.py from a checkout (PyYAML for profile test)."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import tomllib
import unittest
from zipfile import ZipFile

from plugin import build, install, LOCAL


class RepoPlugin(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build()
        assets = Path(__file__).resolve().parents[1] / ".agents"
        version = json.loads((assets / "plugin.json").read_bytes())["version"]
        cls.archive = assets.parent / "dist" / f"artifact-board-plugin-{version}.zip"

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        old = Path.cwd()
        self.addCleanup(os.chdir, old)
        os.chdir(temp.name)
        subprocess.run(["git", "init", "-q"], check=True)
        self.package = ZipFile(self.archive)
        self.addCleanup(self.package.close)

    def test_all_clients(self):
        cfg = Path(".codex/config.toml")
        cfg.parent.mkdir()
        cfg.write_text('# Preserve this comment\nmodel = "existing"\n')
        gemini = Path(".gemini/settings.json")
        gemini.parent.mkdir()
        gemini.write_text('{"mcpServers":{"another":{"command":"existing"}}}')
        url = "https://board.example.org/mcp"
        cmd = [sys.executable, str(self.archive), "--url", url]
        env = {**os.environ, "ARTIFACT_BOARD_TOKEN": "local-test-only"}
        subprocess.check_output([*cmd, "--dry-run"], env=env)
        self.assertFalse(Path("plugins").exists())
        subprocess.check_output(cmd, env=env)
        self.assertIn(b"Already installed", subprocess.check_output(cmd, env=env))
        self.assertTrue(cfg.read_text().startswith("# Preserve"))
        self.assertEqual(tomllib.loads(cfg.read_text())["mcp_servers"]["artifact-board"],
                         {"url": url})
        self.assertIn("another", json.loads(gemini.read_text())["mcpServers"])
        for file, key in [(gemini, "httpUrl"), (Path(".kiro/settings/mcp.json"), "url")]:
            server = json.loads(file.read_text())["mcpServers"]["artifact-board"]
            self.assertEqual(server[key], url)
            self.assertNotIn("headers", server)
        for folder in ["plugins/artifact-board", ".gemini", ".kiro"]:
            for name in ["artifact-board", "artifact-board-init"]:
                file = f"skills/{name}/SKILL.md"
                self.assertEqual((Path(folder) / file).read_bytes(), self.package.read(file))

    def test_legacy_tokens(self):
        install(self.package, ["codex", "gemini"], "https://board.example.org/mcp", False, token_auth=True)
        config = tomllib.loads(Path(".codex/config.toml").read_text())
        self.assertEqual(config["mcp_servers"]["artifact-board"]["bearer_token_env_var"], "ARTIFACT_BOARD_TOKEN")
        client = json.loads(Path(".gemini/settings.json").read_text())["mcpServers"]["artifact-board"]
        self.assertEqual(client["headers"]["Authorization"], "Bearer ${ARTIFACT_BOARD_TOKEN}")

    def test_conflicts_and_boundaries(self):
        for url in ["https://token@example.org/mcp", "http://public.example/mcp",
                    "https://example.org/mcp?token=x", "https://example.org/mcp#secret"]:
            with self.assertRaises(ValueError):
                install(self.package, ["kiro"], url, False)
        self.assertFalse(Path(".kiro").exists())
        cfg = Path(".kiro/settings/mcp.json")
        cfg.parent.mkdir(parents=True)
        cfg.write_text('{"mcpServers":{"artifact-board":{"url":"existing"}}}')
        with self.assertRaises(ValueError):
            install(self.package, ["codex", "kiro"], LOCAL, False)
        self.assertFalse(Path("plugins").exists())
        if os.name != "nt":
            Path(".gemini").symlink_to(".kiro", target_is_directory=True)
            with self.assertRaises(ValueError):
                install(self.package, ["gemini"], LOCAL, False)
            self.assertFalse(Path(".kiro/skills").exists())

    def test_project_profiles(self):
        install(self.package, ["kiro"], LOCAL, False)
        self.assertFalse(Path(".codex").exists())
        self.assertFalse(Path(".gemini").exists())
        cfg = json.loads(Path(".kiro/settings/mcp.json").read_text())
        self.assertEqual(cfg["mcpServers"]["artifact-board"], {"url": LOCAL})
        script = Path(".kiro/skills/artifact-board-init/scripts/profile.py").resolve()
        with tempfile.TemporaryDirectory() as home:
            env = {**os.environ, "HOME": home, "USERPROFILE": home}

            def run(folder, op, data=None):
                return json.loads(subprocess.check_output(
                    [sys.executable, str(script), op, "people/test"],
                    cwd=folder, env=env, input=json.dumps(data).encode()))
            run(".", "merge", {"name": "Reviewer", "communication": "short"})
            self.assertEqual(run(".kiro", "read")["profile"]["name"], "Reviewer")
            self.assertNotIn("communication", run(".", "merge", {"ignore": True})["profile"])
            self.assertEqual(run(".", "merge", {"ignore": False})["profile"]["communication"], "short")
            subprocess.run(["git", "init", "-q", "other"], check=True)
            self.assertEqual(run("other", "read")["profile"], {})


if __name__ == "__main__":
    unittest.main()
