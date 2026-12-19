"""Exercise the real bridge scripts in a temporary HOME, never the user's service."""

import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SERVICE = "roam-omarchy-bridge.service"


class BridgeUninstall(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.bin = self.home / "bin"
        self.bin.mkdir()
        self.env = {"HOME": str(self.home), "PATH": f"{self.bin}:/usr/bin:/bin"}
        self.unit = self.home / ".config/systemd/user" / SERVICE
        self.link = self.unit.parent / "default.target.wants" / SERVICE
        self.hook = self.home / ".config/omarchy/hooks/theme-set.d/20-roam-omarchy-bridge"
        self.lib = self.home / ".local/lib/roam-omarchy-theme"
        self.bridge = self.lib / "omarchy-bridge.py"
        self.log = self.home / "commands"
        self.tool("curl", "exit 0")
        self.tool("omarchy", """
test "$1 $2 $3" = "hook install theme-set"
mkdir -p "$HOME/.config/omarchy/hooks/theme-set.d"
cp "$4" "$HOME/.config/omarchy/hooks/theme-set.d/"
""")
        self.tool("systemctl", """
echo "$*" >> "$HOME/commands"
test "$1" = --user
if [ "$2" = "${FAIL:-}" ]; then exit 1; fi
unit="$HOME/.config/systemd/user/roam-omarchy-bridge.service"
link="$HOME/.config/systemd/user/default.target.wants/roam-omarchy-bridge.service"
case "$2" in
  enable) mkdir -p "$(dirname "$link")"; ln -s "$unit" "$link"; touch "$HOME/active" ;;
  disable) test "$3" = --now; test -f "$unit"; rm -f "$link" "$HOME/active" ;;
  show) if test -e "$HOME/active"; then echo active; else echo inactive; fi ;;
  stop) rm -f "$HOME/active" ;;
  daemon-reload|restart) ;;
  *) exit 2 ;;
esac
""")
        self.script("install-bridge")
        self.assertTrue(self.unit.is_file() and self.link.is_symlink())
        self.assertTrue(self.hook.is_file() and self.bridge.is_file())
        self.log.write_text("")

    def tool(self, name, body):
        path = self.bin / name
        path.write_text("#!/bin/sh\nset -eu\n" + body + "\n")
        path.chmod(0o755)

    def script(self, name="uninstall-bridge", *args, fail=""):
        result = subprocess.run(
            [str(ROOT / "scripts" / name), *args], capture_output=True, text=True,
            env={**self.env, "FAIL": fail}, timeout=10, check=False,
        )
        if fail:
            self.assertNotEqual(result.returncode, 0)
            self.assertNotIn("Removed", result.stdout)
        else:
            self.assertEqual(result.returncode, 0, result.stderr)
        return result

    def assert_removed(self):
        for path in (self.unit, self.link, self.hook, self.bridge, self.home / "active"):
            self.assertFalse(os.path.lexists(path), path)

    def test_dry_run_then_uninstall_twice(self):
        result = self.script("uninstall-bridge", "--dry-run")
        self.assertIn(str(self.hook), result.stdout)
        self.assertEqual(self.log.read_text(), "")
        self.assertTrue(self.bridge.is_file())
        self.script()
        self.assert_removed()
        self.assertFalse(self.lib.exists())
        self.assertIn(f"--user disable --now {SERVICE}", self.log.read_text())
        self.assertTrue(self.log.read_text().endswith("--user daemon-reload\n"))
        self.script()
        self.assert_removed()

    def test_partial_install_and_unrelated_files(self):
        self.unit.unlink()
        keep = [self.lib / "config.json", self.hook.parent / "10-unrelated"]
        for file in keep:
            file.write_text("keep")
        self.script()
        self.assert_removed()
        self.assertTrue(all(file.read_text() == "keep" for file in keep))

    def test_failed_stop_preserves_installation_for_retry(self):
        self.script(fail="disable")
        self.assertTrue(all(path.exists() for path in (self.unit, self.link, self.hook, self.bridge)))
        self.script()
        self.assert_removed()

    def test_running_service_after_previous_uninstaller_removed_files(self):
        self.unit.unlink()
        self.bridge.unlink()
        self.hook.unlink()
        self.script(fail="stop")
        self.assertTrue((self.home / "active").exists())
        self.script()
        self.assert_removed()

    def test_preserves_unrelated_link(self):
        self.unit.unlink()
        self.link.unlink()
        self.link.symlink_to(self.home / "another-unit")
        self.script()
        self.assertTrue(self.link.is_symlink())

    def test_reload_failure_is_reported_and_retryable(self):
        self.script(fail="daemon-reload")
        self.script()
        self.assert_removed()
