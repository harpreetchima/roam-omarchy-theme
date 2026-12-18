import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("omarchy_bridge", ROOT / "scripts" / "omarchy-bridge.py")
bridge = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bridge)


SAMPLE_DARK = (
    b"mode\tdark\n"
    b"background\t#222222\n"
    b"foreground\t#C2C2B0\n"
    b"accent\t#78824B\n"
    b"bg\t#222222\n"
    b"custom_field\t#123456\n"
)


class TestOmarchyBridge(unittest.TestCase):
    def test_parse_palette_validates_and_filters(self):
        parsed = bridge.parse_palette(SAMPLE_DARK)
        self.assertEqual(
            parsed,
            {
                "version": 1,
                "mode": "dark",
                "colors": {
                    "background": "#222222",
                    "foreground": "#c2c2b0",
                    "accent": "#78824b",
                },
            },
        )

    def test_parse_palette_rejects_bad_input(self):
        with self.assertRaises(bridge.PaletteError):
            bridge.parse_palette(b"mode\tdark\nbackground\t#222222\n")
        with self.assertRaises(bridge.PaletteError):
            bridge.parse_palette(b"mode\tsepia\nbackground\t#222222\nforeground\t#ffffff\n")
        with self.assertRaises(bridge.PaletteError):
            bridge.parse_palette(b"mode\tlight\nbackground\tnothex\nforeground\t#000000\n")

    def test_cors_origin_allowlist(self):
        self.assertTrue(bridge.is_allowed_origin(None))
        self.assertTrue(bridge.is_allowed_origin("https://roamresearch.com"))
        self.assertTrue(bridge.is_allowed_origin("https://staging.roamresearch.com"))
        self.assertFalse(bridge.is_allowed_origin("http://roamresearch.com"))
        self.assertFalse(bridge.is_allowed_origin("https://roamresearch.com.evil.test"))
        self.assertFalse(bridge.is_allowed_origin("https://example.com"))

    def test_http_palette_and_live_sse_broadcast(self):
        palettes = [
            {"version": 1, "mode": "dark", "colors": {"background": "#111111", "foreground": "#eeeeee"}},
            {"version": 1, "mode": "light", "colors": {"background": "#eff1f5", "foreground": "#4c4f69"}},
        ]
        idx = {"i": 0}

        def resolver():
            return palettes[idx["i"]]

        state = bridge.PaletteState(resolver)
        state.refresh()
        server = bridge.create_server(0, state)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        thread.start()
        try:
            # Allowed origin works on /palette.json
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/palette.json",
                headers={"Origin": "https://roamresearch.com"},
            )
            with urllib.request.urlopen(req, timeout=3) as resp:
                self.assertEqual(resp.status, 200)
                self.assertEqual(resp.headers.get("Access-Control-Allow-Origin"), "https://roamresearch.com")
                self.assertEqual(json.loads(resp.read().decode("utf-8")), palettes[0])

            # Foreign origin is rejected with 403
            bad_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/palette.json",
                headers={"Origin": "https://evil.example"},
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(bad_req, timeout=3)
            self.assertEqual(ctx.exception.code, 403)
            ctx.exception.close()

            # SSE receives initial palette and live push on refresh()
            sse_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/events",
                headers={"Origin": "https://roamresearch.com"},
            )
            with urllib.request.urlopen(sse_req, timeout=3) as stream:
                events = []

                def read_event():
                    event_name = None
                    data_line = None
                    while True:
                        line = stream.readline().decode("utf-8")
                        if not line:
                            return None
                        line = line.rstrip("\r\n")
                        if line.startswith("event: "):
                            event_name = line[7:]
                        elif line.startswith("data: "):
                            data_line = line[6:]
                        elif line == "" and event_name is not None:
                            return event_name, json.loads(data_line)

                events.append(read_event())
                idx["i"] = 1
                state.refresh()
                events.append(read_event())

            self.assertEqual(events[0], ("palette", palettes[0]))
            self.assertEqual(events[1], ("palette", palettes[1]))
        finally:
            state.close()
            server.shutdown()
            server.server_close()


class TestInstallBridgeRef(unittest.TestCase):
    """install-bridge downloads the bridge from the pinned git ref (dry run, offline)."""

    def dry_run(self, *args, env=None):
        script = (ROOT / "scripts" / "install-bridge").read_text()
        with tempfile.TemporaryDirectory() as home:
            bin_dir = Path(home) / "bin"
            bin_dir.mkdir()
            fake = bin_dir / "omarchy"
            fake.write_text("#!/bin/sh\nexit 0\n")
            fake.chmod(0o755)
            run_env = {"HOME": home, "PATH": f"{bin_dir}:/usr/bin:/bin", **(env or {})}
            # Piped like `curl ... | bash`, so no local checkout is used.
            return subprocess.run(
                ["bash", "-s", "--", "--dry-run", *args],
                input=script,
                capture_output=True,
                text=True,
                env=run_env,
                timeout=20,
            )

    def download_line(self, result):
        self.assertEqual(result.returncode, 0, result.stderr)
        return next(line for line in result.stdout.splitlines() if "Download" in line)

    def test_defaults_to_pinned_bridge(self):
        line = self.download_line(self.dry_run())
        pin = json.loads((ROOT / "package.json").read_text())["config"]["releaseRef"]
        self.assertRegex(pin, r"^[0-9a-f]{40}$")
        self.assertIn(f"roam-omarchy-theme/{pin}/scripts/omarchy-bridge.py (ref {pin})", line)

    def test_ref_from_environment_and_flag(self):
        line = self.download_line(self.dry_run(env={"ROAM_OMARCHY_REF": "v1.2.3"}))
        self.assertIn("roam-omarchy-theme/v1.2.3/scripts/omarchy-bridge.py (ref v1.2.3)", line)
        line = self.download_line(self.dry_run("--ref", "v2.0.0", env={"ROAM_OMARCHY_REF": "v1.2.3"}))
        self.assertIn("roam-omarchy-theme/v2.0.0/scripts/omarchy-bridge.py (ref v2.0.0)", line)

    def test_rejects_unsafe_refs(self):
        for ref in ["bad ref", "a;b", "../main", "$(id)", "-x", "a//b"]:
            result = self.dry_run("--ref", ref)
            self.assertEqual(result.returncode, 2, ref)
            self.assertIn("invalid ref", result.stderr)


if __name__ == "__main__":
    unittest.main()
