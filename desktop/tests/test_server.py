from band_app.server import BandServer, server_info


def test_starts_reuses_and_stops(server: BandServer):
    base = server.start()
    assert server_info(base)["songs"] == 2
    assert all(p.startswith("http://") for p in server.players())

    # A second app finds the running server and leaves it alone on exit.
    other = BandServer(port=server.port)
    assert other.start() == base
    assert other.external
    other.stop()
    assert server_info(base) is not None

    server.stop()
    assert server_info(base) is None
