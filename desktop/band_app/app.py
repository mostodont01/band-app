"""Band app window: starts the server, then shows Stage / Editor / Whole band side by side in one
window (every view stays loaded, so the click keeps playing while you edit a song)."""

from __future__ import annotations

import os
import sys
import threading
from pathlib import Path

import segno
from PySide6.QtCore import Property, QObject, QUrl, Signal, Slot
from PySide6.QtGui import QGuiApplication, QIcon
from PySide6.QtQml import QQmlApplicationEngine
from PySide6.QtWebEngineQuick import QtWebEngineQuick

from .server import BandServer, ServerError

HERE = Path(__file__).resolve().parent


class Backend(QObject):
    """What the QML window needs: the server address, where players connect, errors."""

    changed = Signal()

    def __init__(self, server: BandServer):
        super().__init__()
        self._server = server
        self._base = ""
        self._players: list[str] = []
        self._error = ""

    def start(self) -> None:
        def run() -> None:
            try:
                base = self._server.start()
                players = self._server.players()
            except ServerError as e:
                self._set(error=str(e))
                return
            self._set(base=base, players=players)

        threading.Thread(target=run, daemon=True).start()

    def _set(self, base: str = "", players: list[str] | None = None, error: str = "") -> None:
        # Called from the start thread; Qt queues the signal to the GUI thread.
        self._base, self._players, self._error = base, players or [], error
        self.changed.emit()

    @Property(str, notify=changed)
    def baseUrl(self) -> str:  # noqa: N802 (Qt naming)
        return self._base

    @Property(list, notify=changed)
    def players(self) -> list[str]:
        return self._players

    @Property(str, notify=changed)
    def error(self) -> str:
        return self._error

    @Property(str, notify=changed)
    def qr(self) -> str:
        """QR code (SVG data URI) of the first player address, for phones to scan."""
        if not self._players:
            return ""
        return segno.make(self._players[0], error="m").svg_data_uri(dark="#f2f4f7", light="#151a20", scale=6, border=2)

    @Slot(str)
    def copy(self, text: str) -> None:
        QGuiApplication.clipboard().setText(text)


def main() -> int:
    # Click and voice cues must play without a click on the page first.
    os.environ.setdefault("QTWEBENGINE_CHROMIUM_FLAGS", "--autoplay-policy=no-user-gesture-required")
    QtWebEngineQuick.initialize()
    app = QGuiApplication(sys.argv)
    app.setApplicationName("Band")
    app.setDesktopFileName("band-app")
    app.setWindowIcon(QIcon(str(HERE / "icon.svg")))

    server = BandServer()
    backend = Backend(server)
    engine = QQmlApplicationEngine()
    engine.rootContext().setContextProperty("backend", backend)
    engine.load(QUrl.fromLocalFile(str(HERE / "Main.qml")))
    if not engine.rootObjects():
        return 1
    backend.start()
    app.aboutToQuit.connect(server.stop)
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
