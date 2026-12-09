"""Starts and stops the band server (Node) for the desktop app.

If a band server already runs on the port (e.g. `npm run dev` in a terminal), the app uses it
instead of starting a second one, and leaves it running on exit.
"""

from __future__ import annotations

import json
import os
import shutil
import signal
import socket
import subprocess
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PORT = 8080


class ServerError(RuntimeError):
    pass


def server_info(base: str, timeout: float = 0.5) -> dict | None:
    """The server's /api/info, or None if nothing (or something else) answers."""
    try:
        with urllib.request.urlopen(f"{base}/api/info", timeout=timeout) as r:
            data = json.load(r)
        return data if data.get("app") == "band-app" else None
    except (OSError, ValueError):
        return None


def port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind(("0.0.0.0", port))
            return True
        except OSError:
            return False


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("", 0))
        return s.getsockname()[1]


class BandServer:
    def __init__(self, root: Path = ROOT, port: int = DEFAULT_PORT, songs: Path | None = None):
        self.root = root
        self.port = port
        self.songs = songs
        self.proc: subprocess.Popen | None = None
        self.external = False
        self.log: list[str] = []

    @property
    def base(self) -> str:
        return f"http://localhost:{self.port}"

    def start(self, timeout: float = 60) -> str:
        """Starts the server (or finds a running one) and returns its base URL."""
        if server_info(self.base):
            self.external = True
            return self.base
        if not port_free(self.port):
            self.port = free_port()  # something else uses 8080: take any free port
        node = shutil.which("node") or "/usr/bin/node"
        if not Path(node).exists():
            raise ServerError("Node.js is not installed (needed to run the band server).")
        if not (self.root / "node_modules").exists():
            raise ServerError(f"Run `npm install` in {self.root} first.")
        env = {**os.environ, "PORT": str(self.port)}
        if self.songs:
            env["BAND_SONGS"] = str(self.songs)
        self.proc = subprocess.Popen(
            [node, "--import", "tsx", "server/index.ts"],
            cwd=self.root,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            start_new_session=True,  # own process group: stop() ends Vite's children too
        )
        threading.Thread(target=self._read_output, daemon=True).start()
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            if self.proc.poll() is not None:
                raise ServerError("The band server stopped:\n" + "\n".join(self.log[-15:]))
            if server_info(self.base):
                return self.base
            time.sleep(0.15)
        self.stop()
        raise ServerError("The band server did not start in time:\n" + "\n".join(self.log[-15:]))

    def _read_output(self) -> None:
        assert self.proc and self.proc.stdout
        for line in self.proc.stdout:
            self.log.append(line.rstrip())
            del self.log[:-200]

    def players(self) -> list[str]:
        info = server_info(self.base, timeout=2) or {}
        return list(info.get("players", []))

    def stop(self) -> None:
        if self.external or not self.proc or self.proc.poll() is not None:
            return
        try:
            os.killpg(self.proc.pid, signal.SIGTERM)
            self.proc.wait(timeout=5)
        except (ProcessLookupError, subprocess.TimeoutExpired):
            try:
                os.killpg(self.proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
