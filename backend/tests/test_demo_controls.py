"""Demo controls on a shared link (scripts/serve.sh --tunnel/--lan sets DEMO_CONTROLS=local): visitors can use the
app, but only the serving machine can reset the shared demo data or move the demo clock."""
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.modules.demo import router as demo

TUNNELLED = {"X-Forwarded-For": "203.0.113.7"}  # what cloudflared/ngrok add (documentation address)


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("APP_DB", str(tmp_path / "test.db"))
    monkeypatch.setenv("DATA_SOURCE", "p01p03")
    with TestClient(app) as c:
        c.post("/api/demo/reset?scenario=midpoint")
        yield c


def test_controls_are_open_by_default_for_development_and_tests(client):
    assert client.get("/api/demo/settings").json()["controls"] is True
    assert client.put("/api/demo/today", json={"today": "2027-03-19"}).status_code == 200


def test_local_mode_blocks_visitors_from_resetting_or_moving_the_clock(client, monkeypatch):
    monkeypatch.setenv("DEMO_CONTROLS", "local")
    monkeypatch.setattr(demo, "LOOPBACK", demo.LOOPBACK | {"testclient"})  # TestClient's address = this machine
    before = client.get("/api/demo/settings").json()
    visitor = client.get("/api/demo/settings", headers=TUNNELLED).json()
    assert visitor["controls"] is False
    reset = client.post("/api/demo/reset?scenario=fresh", headers=TUNNELLED)
    clock = client.put("/api/demo/today", json={"today": "2027-06-04"}, headers=TUNNELLED)
    assert (reset.status_code, clock.status_code) == (403, 403)
    assert "switched off on this link" in reset.json()["detail"]
    after = client.get("/api/demo/settings").json()
    assert (after["scenario"], after["today"]) == (before["scenario"], before["today"]) == ("midpoint", "2027-03-18")
    # The presenter on the serving machine (no proxy headers) still can.
    assert client.get("/api/demo/settings").json()["controls"] is True
    assert client.put("/api/demo/today", json={"today": "2027-03-19"}).status_code == 200


def test_local_mode_blocks_other_machines_on_the_network(client, monkeypatch):
    monkeypatch.setenv("DEMO_CONTROLS", "local")  # TestClient's "testclient" address is not this machine
    assert client.post("/api/demo/reset?scenario=fresh").status_code == 403


def test_off_mode_blocks_everyone(client, monkeypatch):
    monkeypatch.setenv("DEMO_CONTROLS", "off")
    monkeypatch.setattr(demo, "LOOPBACK", demo.LOOPBACK | {"testclient"})
    assert client.post("/api/demo/reset?scenario=fresh").status_code == 403


def test_demo_date_must_be_a_real_date(client):
    assert client.put("/api/demo/today", json={"today": "2027-02-30"}).status_code == 422
    assert client.put("/api/demo/today", json={"today": "18/03/2027"}).status_code == 422
