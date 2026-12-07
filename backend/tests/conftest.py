import pytest


@pytest.fixture(autouse=True)
def _own_fixture_data(monkeypatch):
    """The Sprint 1-3 tests use our own synthetic set (6 profiles, 6 listings with built-in
    test cases). tests/test_p01p03_data.py switches to the P01-P03 export explicitly."""
    monkeypatch.setenv("DATA_SOURCE", "fixtures")
    # Never reach the public job boards from tests; the live-feed tests switch it on and stub httpx.
    monkeypatch.setenv("LIVE_JOBS", "off")
    # Never call the real model: the assistant loads a key from the server's secrets file at import, so a
    # developer machine with a key would otherwise spend it in tests. LLM tests set a fake key and stub ask_model.
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
