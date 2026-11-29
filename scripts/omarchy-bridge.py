#!/usr/bin/python3
"""Read-only, zero-polling loopback SSE bridge for roam-omarchy-theme.

Binds strictly to 127.0.0.1 and serves the active Omarchy palette from
`omarchy theme color --all`. Refreshes on startup and whenever SIGUSR1 is
received (sent by the Omarchy theme-set hook).
"""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import threading


DEFAULT_PORT = 47391
MAX_OUTPUT_BYTES = 64 * 1024
RESOLVER_TIMEOUT = 3.0
SSE_KEEPALIVE_SECONDS = 30.0
COLOR_KEYS = frozenset(
    "background foreground accent muted selection_background selection_foreground "
    "dark_background darker_background lighter_background dark_foreground "
    "light_foreground bright_foreground red orange yellow green cyan blue magenta "
    "brown bright_red bright_yellow bright_green bright_cyan bright_blue "
    "bright_magenta".split()
)
HEX_COLOR = re.compile(r"#[0-9a-fA-F]{6}\Z")
ALLOWED_ORIGIN = re.compile(
    r"\Ahttps://(?:[a-z0-9-]+\.)?roamresearch\.com\Z",
    re.IGNORECASE,
)


class PaletteError(ValueError):
    pass


def parse_palette(output):
    if len(output) > MAX_OUTPUT_BYTES:
        raise PaletteError("Resolver output too large")
    try:
        text = output.decode("utf-8")
    except UnicodeError as error:
        raise PaletteError("Invalid resolver encoding") from error
    colors = {}
    mode = None
    for line in text.splitlines():
        if not line:
            continue
        key, separator, value = line.partition("\t")
        if not separator:
            raise PaletteError("Invalid resolver line")
        if key == "mode":
            if mode is not None or value not in {"light", "dark"}:
                raise PaletteError("Invalid mode")
            mode = value
        elif key in COLOR_KEYS:
            if key in colors or HEX_COLOR.fullmatch(value) is None:
                raise PaletteError("Invalid color")
            colors[key] = value.lower()
    if mode is None or not {"background", "foreground"} <= colors.keys():
        raise PaletteError("Incomplete palette")
    return {"version": 1, "mode": mode, "colors": colors}


def resolve_palette(omarchy_bin):
    try:
        completed = subprocess.run(
            [str(omarchy_bin), "theme", "color", "--all"],
            capture_output=True,
            timeout=RESOLVER_TIMEOUT,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise PaletteError(f"Failed to run omarchy resolver: {error}") from error
    if completed.returncode != 0:
        raise PaletteError(f"Omarchy resolver exited with status {completed.returncode}")
    return parse_palette(completed.stdout)


def is_allowed_origin(origin):
    if not origin:
        return True
    return ALLOWED_ORIGIN.fullmatch(origin) is not None


class PaletteState:
    def __init__(self, resolver):
        self._resolver = resolver
        self._cond = threading.Condition()
        self._palette = None
        self._revision = 0
        self._closing = False

    def refresh(self):
        try:
            next_palette = self._resolver()
        except PaletteError as error:
            print(f"roam-omarchy-bridge: {error}", file=sys.stderr, flush=True)
            next_palette = None
        with self._cond:
            changed = next_palette != self._palette or self._revision == 0
            self._palette = next_palette
            if changed:
                self._revision += 1
                self._cond.notify_all()
            return self._revision, self._palette

    def current(self):
        with self._cond:
            return self._revision, self._palette

    def wait_for_change(self, last_revision, timeout=SSE_KEEPALIVE_SECONDS):
        with self._cond:
            if self._closing:
                return None, None
            if self._revision == last_revision:
                self._cond.wait(timeout=timeout)
            if self._closing:
                return None, None
            return self._revision, self._palette

    def close(self):
        with self._cond:
            self._closing = True
            self._cond.notify_all()


def encode_sse_event(palette):
    if palette is None:
        payload = json.dumps({"version": 1, "status": "unavailable"}, separators=(",", ":"))
        return f"event: unavailable\ndata: {payload}\n\n".encode("utf-8")
    payload = json.dumps(palette, separators=(",", ":"), allow_nan=False)
    return f"event: palette\ndata: {payload}\n\n".encode("utf-8")


def make_handler(state):
    class BridgeHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format, *args):
            pass

        def _cors_headers(self):
            origin = self.headers.get("Origin")
            if origin and not is_allowed_origin(origin):
                return False, None
            return True, origin

        def _send_cors(self, origin):
            if origin:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
            self.send_header("Cache-Control", "no-store")

        def do_OPTIONS(self):
            allowed, origin = self._cors_headers()
            if not allowed:
                self.send_response(403)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            self.send_response(204)
            self._send_cors(origin)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            allowed, origin = self._cors_headers()
            if not allowed:
                self.send_response(403)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return

            path = self.path.split("?", 1)[0]
            if path == "/palette.json":
                _, palette = state.current()
                if palette is None:
                    _, palette = state.refresh()
                if palette is None:
                    body = json.dumps({"version": 1, "status": "unavailable"}, separators=(",", ":")).encode("utf-8")
                    self.send_response(503)
                else:
                    body = json.dumps(palette, separators=(",", ":"), allow_nan=False).encode("utf-8")
                    self.send_response(200)
                self._send_cors(origin)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

            if path == "/events":
                self.send_response(200)
                self._send_cors(origin)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Connection", "keep-alive")
                self.send_header("X-Accel-Buffering", "no")
                self.end_headers()
                try:
                    self.wfile.write(b"retry: 3000\n\n")
                    revision, palette = state.current()
                    if revision == 0:
                        revision, palette = state.refresh()
                    self.wfile.write(encode_sse_event(palette))
                    self.wfile.flush()
                    while True:
                        next_rev, next_palette = state.wait_for_change(revision)
                        if next_rev is None:
                            break
                        if next_rev != revision:
                            revision = next_rev
                            self.wfile.write(encode_sse_event(next_palette))
                        else:
                            self.wfile.write(b": keepalive\n\n")
                        self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError, OSError):
                    pass
                return

            self.send_response(404)
            self._send_cors(origin)
            self.send_header("Content-Length", "0")
            self.end_headers()

    return BridgeHandler


class BridgeServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def create_server(port, state):
    return BridgeServer(("127.0.0.1", port), make_handler(state))


def main(argv=None):
    parser = argparse.ArgumentParser(description="Read-only loopback SSE bridge for roam-omarchy-theme.")
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("ROAM_OMARCHY_PORT", DEFAULT_PORT)),
    )
    parser.add_argument(
        "--omarchy",
        default=os.environ.get("ROAM_OMARCHY_BIN") or shutil.which("omarchy") or "/usr/bin/omarchy",
    )
    args = parser.parse_args(argv)

    if not 1024 <= args.port <= 65535:
        print(f"Invalid port: {args.port}", file=sys.stderr)
        return 2

    state = PaletteState(lambda: resolve_palette(args.omarchy))
    state.refresh()

    refresh_event = threading.Event()
    stop_event = threading.Event()

    def refresh_worker():
        while not stop_event.is_set():
            refresh_event.wait()
            if stop_event.is_set():
                break
            refresh_event.clear()
            state.refresh()

    worker = threading.Thread(target=refresh_worker, daemon=True)
    worker.start()

    server = create_server(args.port, state)

    def handle_usr1(_signum, _frame):
        refresh_event.set()

    def handle_stop(_signum, _frame):
        stop_event.set()
        refresh_event.set()
        state.close()
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGUSR1, handle_usr1)
    signal.signal(signal.SIGTERM, handle_stop)
    signal.signal(signal.SIGINT, handle_stop)

    try:
        server.serve_forever(poll_interval=0.5)
    finally:
        stop_event.set()
        refresh_event.set()
        state.close()
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
