"""P05-08 (binder P05 acceptance 4): a coordinator-labelled test set supports comparison with the baseline,
reporting observed results, failure and edge cases, how users challenge a result, and limitations."""
import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.modules.matching import evaluation


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("APP_DB", str(tmp_path / "test.db"))
    with TestClient(app) as c:
        yield c


def test_test_set_covers_every_student_and_open_listing(client):
    r = client.get("/api/p05/evaluation").json()
    assert r["test_set"]["students"] == 6 and r["test_set"]["listings"] == 4 and r["test_set"]["pairs"] == 24
    assert r["methods"] == {"rules": "rules-v3", "ai": "ai-insights-v1"}
    assert all(len(s["labels"]) == 4 for s in r["students"])


def test_observed_results_are_reported_for_both_methods(client):
    summary = client.get("/api/p05/evaluation").json()["summary"]
    for method in ("rules", "ai"):
        assert set(summary[method]) == {"mean_ndcg", "top1_hits", "students_with_a_good_option", "not_suitable_first",
                                        "best_label_first"}
        assert 0 <= summary[method]["mean_ndcg"] <= 1
    # Observed on the current labels: the rules never put a not-suitable listing first; AI relevance did once.
    assert summary["rules"]["not_suitable_first"] == 0 and summary["ai"]["not_suitable_first"] == 1
    assert summary["rules"]["mean_ndcg"] > summary["ai"]["mean_ndcg"]


def test_records_the_mandatory_condition_failure_case(client):
    r = client.get("/api/p05/evaluation").json()
    omar = next(d for d in r["disagreements"] if d["student_id"] == "COOP-B002")
    assert omar["ai_first"]["opportunity_id"] == "OP-033" and omar["ai_first"]["label"] == "not_suitable"
    assert omar["closer_to_label"] == "rules"
    assert any("cannot take it" in f for f in r["findings"])


def test_reports_where_the_baseline_itself_falls_short(client):
    """The report is honest about the baseline too: interest can outweigh a missing required skill."""
    findings = client.get("/api/p05/evaluation").json()["findings"]
    assert any(f.startswith("Rules ranked OP-031 (possible) first for Sara Novak") for f in findings)


def test_edge_cases_challenge_route_and_limitations_are_stated(client):
    r = client.get("/api/p05/evaluation").json()
    assert len(r["edge_cases"]) >= 2 and "Something looks wrong" in r["how_to_challenge"]
    assert any("not real-world hiring quality" in l for l in r["limitations"])


def test_changing_a_label_changes_the_report(tmp_path, monkeypatch):
    data = json.loads(evaluation.LABELS_FILE.read_text())
    for item in data["labels"]:
        if (item["student_id"], item["opportunity_id"]) == ("COOP-B002", "OP-033"):
            item["label"] = "suitable"
    changed = tmp_path / "labels.json"
    changed.write_text(json.dumps(data))
    monkeypatch.setattr(evaluation, "LABELS_FILE", changed)
    assert evaluation.evaluate()["summary"]["ai"]["not_suitable_first"] == 0


def test_same_inputs_give_the_same_report(client):
    assert client.get("/api/p05/evaluation").json() == client.get("/api/p05/evaluation").json()
