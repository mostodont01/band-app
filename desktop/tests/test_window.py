from PySide6.QtCore import Q_RETURN_ARG, QMetaObject, QUrl
from PySide6.QtQml import QQmlApplicationEngine

from band_app.app import HERE, Backend
from band_app.server import BandServer


def call(obj, name: str):
    """Calls a JavaScript function of the QML window and returns its result."""
    value = QMetaObject.invokeMethod(obj, name, Q_RETURN_ARG("QVariant"))
    return value.toVariant() if hasattr(value, "toVariant") else value


def test_window_starts_server_and_shows_the_views(qtbot, server: BandServer):
    backend = Backend(server)
    engine = QQmlApplicationEngine()
    engine.rootContext().setContextProperty("backend", backend)
    engine.load(QUrl.fromLocalFile(str(HERE / "Main.qml")))
    win = engine.rootObjects()[0]
    backend.start()
    qtbot.waitUntil(lambda: backend.baseUrl != "", timeout=60_000)
    assert backend.qr.startswith("data:image/svg+xml")

    expected = ["Band – Conductor", "Band – Song editor", "Band – whole band test view"]
    qtbot.waitUntil(lambda: sorted(call(win, "viewTitles")) == expected, timeout=60_000)

    # Switching views is the sidebar index.
    win.setProperty("current", 1)
    assert call(win, "stackIndex") == 1

    # Tear down the window before the backend it reads from.
    win.close()
    engine.deleteLater()
    qtbot.wait(300)
    del backend
