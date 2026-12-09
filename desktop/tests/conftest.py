import os
import shutil
from pathlib import Path

import pytest

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
os.environ.setdefault("QTWEBENGINE_CHROMIUM_FLAGS", "--no-sandbox --disable-gpu --autoplay-policy=no-user-gesture-required")

# Must run before pytest-qt creates the application.
from PySide6.QtWebEngineQuick import QtWebEngineQuick  # noqa: E402

QtWebEngineQuick.initialize()

from band_app.server import ROOT, BandServer, free_port  # noqa: E402


@pytest.fixture
def songs(tmp_path: Path) -> Path:
    """A copy of the demo songs, so tests never change the real ones."""
    for f in (ROOT / "songs").glob("*.yaml"):
        shutil.copy(f, tmp_path / f.name)
    return tmp_path


@pytest.fixture
def server(songs: Path):
    s = BandServer(port=free_port(), songs=songs)
    yield s
    s.stop()
