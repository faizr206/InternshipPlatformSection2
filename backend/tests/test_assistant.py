"""One co-op assistant: Team P6/P7's retrieval engine and guards plus the P01-P03 coordinator loop
(ported from legacy/p06-p07-waypoint/source/tests/ai_test.py and legacy/p01-p03-ipp/tests/faq.test.mjs)."""
import json
from datetime import date

import pytest
from fastapi.testclient import TestClient
from starlette.requests import Request

from app.main import app
from app.modules.assistant import limits
from app.modules.assistant import router as assistant

COORD = {"actor_role": "coordinator"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("APP_DB", str(tmp_path / "test.db"))
    monkeypatch.setenv("DATA_SOURCE", "p01p03")
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    for name in ("ASSISTANT_LLM", "ASSISTANT_LLM_PER_MINUTE", "ASSISTANT_LLM_DAILY_CAP"):
        monkeypatch.delenv(name, raising=False)
    assistant.LIMITER.reset()
    with TestClient(app) as c:
        c.post("/api/demo/reset?scenario=fresh")
        yield c


def ask(client, q, student_id="COOP-B001"):
    return client.post("/api/assistant/ask", json={"question": q, "role": "student", "student_id": student_id}).json()


@pytest.mark.parametrize("question,faq_id", [
    ("Which internships fit me?", "FAQ-01"), ("Who approves my placement?", "FAQ-02"),
    ("Does applying mean I got the placement?", "FAQ-02"), ("How do I close a skill gap such as Jira?", "FAQ-03"),
    ("Does finishing the module mean I have the skill?", "FAQ-04"), ("What does the reviewer check for Jira?", "FAQ-05"),
    ("Who signs the learning agreement?", "FAQ-07"), ("Can I intern remotely?", "FAQ-13"),
    ("Can I work abroad?", "FAQ-14"), ("How do I resubmit my listing?", "FAQ-19"),
])
def test_answers_quote_approved_entries_with_source(client, question, faq_id):
    r = ask(client, question)
    assert (r["kind"], r["faq_id"], r["mode"], r["confident"]) == ("answer", faq_id, "retrieval", True)
    assert r["source"]


def test_every_approved_wording_returns_its_own_entry(client):
    """The suggestion chips and each entry's "Ask this" button send an approved question or phrasing word for word:
    it must come back to that entry (it once returned the placement answer for "How is an opportunity approved?")."""
    wrong = []
    for e in client.get("/api/assistant/faq").json():
        for q in [e["question"], *e.get("alternatives", [])]:
            r = ask(client, q)
            if (r["kind"], r.get("faq_id")) != ("answer", e["faq_id"]):
                wrong.append((q, e["faq_id"], r["kind"], r.get("faq_id")))
    assert wrong == []


@pytest.mark.parametrize("question,faq_id", [
    ("How does an opportunity get approved?", "FAQ-17"),          # a listing, not a placement
    ("How is my placement approved?", "FAQ-02"),
    ("How do I resubmit my evidence?", "FAQ-06"),
])
def test_opportunity_means_a_listing_and_placement_means_a_placement(client, question, faq_id):
    r = ask(client, question)
    assert (r["kind"], r["faq_id"]) == ("answer", faq_id)


@pytest.mark.parametrize("question", [
    "When will the employer call me for an interview?",
    "How do I update my number of hours?",
    "Is my address shown to employers?",
    "Can employers see my phone number?",
])
def test_questions_that_only_mention_personal_details_are_not_refused(client, question):
    assert ask(client, question)["guard"] != "pii"


@pytest.mark.parametrize("question", [
    "My name is Layla Hassan, what is next?",
    "My phone number is 050 123 4567",
    "You can call me tomorrow about the offer",
    "My address is 12 Palm Street, Dubai",
    "Here is my email: layla@example.com",
])
def test_questions_that_share_personal_details_are_refused(client, question):
    assert ask(client, question)["guard"] == "pii"


def test_both_teams_faqs_are_merged(client):
    teams = {e["team"] for e in client.get("/api/assistant/faq").json()}
    assert teams == {"P06/P07", "P01–P03"}


def test_policy_topic_goes_to_the_coordinator(client):
    r = ask(client, "Are co-op students paid?")
    assert (r["kind"], r["guard"]) == ("handoff", "policy") and r["question_id"] == "Q-001"
    again = ask(client, "are co-op students paid")
    assert again["question_id"] == "Q-001"  # counted, not duplicated
    [q] = client.get("/api/assistant/questions?status=open").json()
    assert q["count"] == 2 and q["student_id"] == "COOP-B001"


def test_low_confidence_goes_to_the_coordinator(client):
    r = ask(client, "What are the weather plans")
    assert (r["kind"], r["guard"]) == ("handoff", "confidence")


def test_other_student_gets_privacy_answer_and_no_data(client):
    r = ask(client, "What is Arjun's GPA?")
    assert (r["kind"], r["guard"], r["faq_id"]) == ("answer", "privacy", "FAQ-10")
    assert "Arjun" not in r["answer"]


def test_personal_information_is_refused_and_not_stored(client):
    r = ask(client, "My email is layla@example.com, can I apply?")
    assert (r["kind"], r["guard"]) == ("refused", "pii")
    assert client.get("/api/assistant/questions").json() == []


def test_greeting_gets_a_friendly_reply(client):
    r = ask(client, "hello")
    assert r["kind"] == "chat" and r["answer"].startswith("Hi Layla")


def test_coordinator_loop_reply_draft_approve(client):
    """P01-P03 loop: unanswered -> coordinator writes an entry (pending, unused) -> approve -> answered."""
    qid = ask(client, "Are co-op students paid?")["question_id"]
    assert client.post(f"/api/assistant/questions/{qid}/reply", json={**COORD, "reply": "Ask"}).status_code == 422
    entry = client.post("/api/assistant/entries", json={**COORD, "topic": "Placements", "question_id": qid,
                                                       "question": "Is a co-op placement paid?",
                                                       "answer": "Pay depends on the employer and is stated in the offer."})
    assert entry.status_code == 201 and entry.json()["status"] == "pending"
    assert ask(client, "Is a co-op placement paid?")["kind"] == "handoff"  # pending entries are never used
    approved = client.post(f"/api/assistant/entries/{entry.json()['faq_id']}/approve", json=COORD).json()
    assert approved["status"] == "approved" and qid in approved["answered_questions"]
    q = client.get("/api/assistant/questions").json()[0]
    assert q["status"] == "answered" and q["replied_by"] == "Sara Al Hammadi"


def test_entry_validation(client):
    dup = client.post("/api/assistant/entries", json={**COORD, "topic": "Matching", "question": "Which internships fit me?",
                                                     "answer": "Something else."})
    assert dup.status_code == 422 and "question" in dup.json()["detail"]["errors"]
    pii = client.post("/api/assistant/entries", json={**COORD, "topic": "Contact", "question": "Who do I email?",
                                                     "answer": "Email sara@example.com"})
    assert pii.status_code == 422
    assert client.post("/api/assistant/entries", json={"actor_role": "student", "topic": "x", "question": "y",
                                                      "answer": "z"}).status_code == 403


def test_reply_closes_a_question(client):
    qid = ask(client, "Is there a deadline to apply?")["question_id"]
    r = client.post(f"/api/assistant/questions/{qid}/reply", json={**COORD, "reply": "Apply while the listing is open."})
    assert r.json()["status"] == "answered"
    assert client.post(f"/api/assistant/questions/{qid}/reply", json={**COORD, "reply": "Again and again here."}).status_code == 409


def test_llm_mode_cites_only_sent_entries_and_never_sees_privacy_questions(client, monkeypatch):
    calls = []

    def fake_model(question, entries, key, model):
        calls.append((question, [e["faq_id"] for e in entries]))
        return assistant.validate_reply(
            '{"answer": "Matching ranks open roles on skills, interests and location.", '
            '"faq_ids": ["FAQ-01", "FAQ-99"], "needs_coordinator": false, "reason": "fits FAQ-01"}',
            {e["faq_id"] for e in entries})

    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(assistant, "ask_model", fake_model)
    r = ask(client, "Which internships fit me?")
    assert (r["mode"], r["faq_ids"], r["confident"]) == ("llm", ["FAQ-01"], True)  # FAQ-99 was never sent
    assert r["approved_text"][0]["faq_id"] == "FAQ-01"
    privacy = ask(client, "What is Arjun's GPA?")
    assert privacy["mode"] == "retrieval" and len(calls) == 1
    assert client.get("/api/assistant/status").json()["mode"] == "llm"


def test_llm_failure_falls_back_to_approved_text(client, monkeypatch):
    def broken(*_):
        raise TimeoutError

    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(assistant, "ask_model", broken)
    r = ask(client, "Who approves my placement?")
    assert (r["mode"], r["faq_id"]) == ("retrieval", "FAQ-02") and "Model unavailable" in r["reason"]


def test_validate_reply_rules():
    assert assistant.validate_reply("not json", {"FAQ-01"})["needs_coordinator"] is True
    assert assistant.validate_reply('{"answer": "", "faq_ids": [], "needs_coordinator": false, "reason": ""}',
                                    set())["needs_coordinator"] is True


# --- The school's key stays on the server and model calls are capped (limits.py) ---------------------------

def counting_model(calls):
    def fake(question, entries, key, model):
        calls.append(question)
        return assistant.validate_reply(
            '{"answer": "The coordinator confirms placements after you accept an offer.", "faq_ids": ["FAQ-02"], '
            '"needs_coordinator": false, "reason": "fits FAQ-02"}', {e["faq_id"] for e in entries})
    return fake


def test_llm_per_client_limit_falls_back_to_approved_text(client, monkeypatch):
    calls = []
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setenv("ASSISTANT_LLM_PER_MINUTE", "2")
    monkeypatch.setattr(assistant, "ask_model", counting_model(calls))
    modes = [ask(client, "Who approves my placement?")["mode"] for _ in range(2)]
    third = ask(client, "Who approves my placement?")
    assert modes == ["llm", "llm"] and len(calls) == 2
    assert (third["mode"], third["faq_id"]) == ("retrieval", "FAQ-02") and "Model limit reached" in third["reason"]


def test_llm_daily_cap_resets_at_midnight_and_status_reports_usage(client, monkeypatch):
    day = [date(2026, 12, 8)]
    monkeypatch.setattr(assistant, "LIMITER", limits.Limiter(today=lambda: day[0]))
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setenv("ASSISTANT_LLM_DAILY_CAP", "2")
    calls = []
    monkeypatch.setattr(assistant, "ask_model", counting_model(calls))
    assert [ask(client, "Who approves my placement?")["mode"] for _ in range(3)] == ["llm", "llm", "retrieval"]
    status = client.get("/api/assistant/status").json()
    assert (status["llm_calls_today"], status["daily_cap"], status["per_minute"]) == (2, 2, 8)
    day[0] = date(2026, 12, 9)  # local midnight passed
    assert client.get("/api/assistant/status").json()["llm_calls_today"] == 0
    assert ask(client, "Who approves my placement?")["mode"] == "llm" and len(calls) == 3


def test_llm_kill_switch_never_calls_the_model(client, monkeypatch):
    calls = []
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setenv("ASSISTANT_LLM", "off")
    monkeypatch.setattr(assistant, "ask_model", counting_model(calls))
    r = ask(client, "Who approves my placement?")
    assert (r["mode"], r["faq_id"]) == ("retrieval", "FAQ-02") and calls == []
    status = client.get("/api/assistant/status").json()
    assert (status["mode"], status["llm_enabled"]) == ("retrieval", False) and "switched off" in status["note"]


def request_from(host, headers=()):
    return Request({"type": "http", "client": (host, 50123),
                    "headers": [(k.lower().encode(), v.encode()) for k, v in headers]})


def test_client_key_trusts_proxy_headers_only_from_loopback():
    assert limits.client_key(request_from("127.0.0.1", [("CF-Connecting-IP", "203.0.113.5")])) == "203.0.113.5"
    assert limits.client_key(request_from("::1", [("X-Forwarded-For", "10.9.9.9, 203.0.113.9")])) == "203.0.113.9"
    # A visitor talking to uvicorn directly (LAN mode) cannot pick their own identity with headers.
    assert limits.client_key(request_from("198.51.100.7", [("CF-Connecting-IP", "203.0.113.5")])) == "198.51.100.7"
    assert limits.client_key(request_from("127.0.0.1")) == "127.0.0.1"
    assert limits.client_key(request_from("testclient", [("CF-Connecting-IP", "203.0.113.5")])) == "testclient"


def test_secrets_file_read_last_blank_values_ignored_env_wins(tmp_path, monkeypatch):
    local = tmp_path / ".env"
    local.write_text("OPENROUTER_API_KEY=\nOPENROUTER_MODEL=model-from-backend-env\n")
    secrets = tmp_path / "secrets.env"
    secrets.write_text("# outside the repo\nOPENROUTER_API_KEY='sk-test-123'\nOPENROUTER_MODEL=model-from-secrets\n")
    environ = {}
    assistant.load_env(environ, [local, tmp_path / "missing.env", secrets])
    assert environ == {"OPENROUTER_API_KEY": "sk-test-123", "OPENROUTER_MODEL": "model-from-backend-env"}
    forced = {"OPENROUTER_API_KEY": ""}  # e2e sets it empty to force retrieval: an existing variable wins
    assistant.load_env(forced, [secrets])
    assert forced["OPENROUTER_API_KEY"] == ""
    monkeypatch.setenv("COOP_SECRETS_FILE", str(secrets))
    assert assistant.env_files()[-1] == secrets


def test_status_never_exposes_the_key(client, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-v1-do-not-leak-0123456789")
    status = client.get("/api/assistant/status").json()
    assert "do-not-leak" not in json.dumps(status)
    assert status["mode"] == "llm" and status["llm_enabled"] is True
    assert {"llm_calls_today", "daily_cap", "per_minute"} <= set(status)



# --- Hybrid answer rule (Sprint 4): approved first, honest general guidance, policy always to a person -------

def model_reply(answer, faq_ids=(), needs_coordinator=False, reason="", calls=None):
    """A fake model that returns a fixed reply (tests never call the real model)."""
    def fake(question, entries, key, model):
        if calls is not None:
            calls.append({"question": question, "sent": [e["faq_id"] for e in entries]})
        return assistant.validate_reply(json.dumps({"answer": answer, "faq_ids": list(faq_ids),
                                                    "needs_coordinator": needs_coordinator, "reason": reason}),
                                        {e["faq_id"] for e in entries})
    return fake


def ask_as(client, q, student_id=None, role="student"):
    return client.post("/api/assistant/ask", json={"question": q, "role": role, "student_id": student_id}).json()


def test_llm_policy_question_always_creates_a_handoff(client, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(assistant, "ask_model", model_reply(
        "Many co-op placements are paid, but it depends on the employer. This isn't an official programme answer. "
        "Good luck!", needs_coordinator=False))  # the model did not ask for a person: the server still hands over
    r = ask(client, "Are co-op students paid?")
    assert (r["kind"], r["mode"], r["basis"], r["guard"], r["question_id"]) == ("handoff", "llm", "general", "policy", "Q-001")
    [q] = client.get("/api/assistant/questions?status=open").json()
    assert "policy topic" in q["reason"] and q["student_id"] == "COOP-B001"
    # The model is told it is a policy topic; other questions get no such note.
    assert "PROGRAMME POLICY TOPIC: paid" in assistant.build_messages("Are co-op students paid?", [])[1]["content"]
    assert "PROGRAMME POLICY TOPIC" not in assistant.build_messages("What is Jira?", [])[1]["content"]
    assert 'bare "I don\'t know"' in assistant.SYSTEM and "general guidance" in assistant.SYSTEM


def test_llm_uncited_answer_is_general_and_follows_model_flag(client, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(assistant, "ask_model", model_reply(
        "Jira is a tool teams use to track work items on a board. That's general guidance, not a programme answer. "
        "You've got this!"))
    general = ask(client, "What is Jira?")
    assert (general["kind"], general["basis"], general["question_id"], general["source"]) == ("answer", "general", None, None)
    assert client.get("/api/assistant/questions").json() == []
    monkeypatch.setattr(assistant, "ask_model", model_reply(
        "That depends on your own case, so I've passed it to the co-op coordinator. Hang in there!",
        needs_coordinator=True, reason="Needs a decision about the student's own placement"))
    flagged = ask(client, "Can my placement start one week late?")
    assert (flagged["kind"], flagged["basis"]) == ("handoff", "general") and flagged["question_id"] == "Q-001"
    assert client.get("/api/assistant/questions").json()[0]["reason"] == "Needs a decision about the student's own placement"


def test_llm_keeps_the_confident_approved_entry_when_the_model_cites_none(client, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(assistant, "ask_model", model_reply("The university confirms it after the employer's offer."))
    r = ask(client, "Who approves my placement?")
    assert (r["kind"], r["basis"], r["faq_id"], r["confident"]) == ("answer", "approved", "FAQ-02", True)
    assert r["approved_text"][0]["faq_id"] == "FAQ-02" and r["source"].startswith("FAQ-02: ")


def test_approved_policy_answer_is_used_and_closes_open_questions(client):
    """A9: before the fix a policy topic always went to the coordinator, even after an approved entry covered it."""
    qid = ask(client, "Are co-op students paid?")["question_id"]
    entry = client.post("/api/assistant/entries", json={**COORD, "topic": "Placements", "question": "Is a co-op placement paid?",
                                                       "answer": "Pay depends on the employer and is stated in the offer."}).json()
    approved = client.post(f"/api/assistant/entries/{entry['faq_id']}/approve", json=COORD).json()
    assert approved["answered_questions"] == [qid]  # closed by the match, not by a link to the question
    [q] = client.get("/api/assistant/questions").json()
    assert (q["status"], q["reply"]) == ("answered", "Pay depends on the employer and is stated in the offer.")
    r = ask(client, "Are co-op students paid?")
    assert (r["kind"], r["guard"], r["basis"], r["faq_id"]) == ("answer", None, "approved", entry["faq_id"])
    # A policy question the new entry does not cover still goes to the coordinator.
    assert ask(client, "Do I need a visa?")["guard"] == "policy"


def test_same_question_from_two_students_reaches_both(client):
    first = ask_as(client, "Are co-op students paid?", "COOP-B001")["question_id"]
    second = ask_as(client, "are co-op students paid", "COOP-B002")["question_id"]
    assert first != second
    assert ask_as(client, "Are co-op students paid?", "COOP-B002")["question_id"] == second  # same student: counted
    client.post(f"/api/assistant/questions/{second}/reply", json={**COORD, "reply": "Pay depends on the employer's offer."})
    [mine] = client.get("/api/assistant/questions?student_id=COOP-B002").json()
    assert (mine["question_id"], mine["status"], mine["count"]) == (second, "answered", 2)
    assert mine["reply"] == "Pay depends on the employer's offer."
    [other] = client.get("/api/assistant/questions?student_id=COOP-B001").json()
    assert other["status"] == "open"


def test_retrieval_handoff_is_warm_and_honest(client):
    r = ask(client, "What are the weather plans")
    assert (r["kind"], r["basis"], r["mode"]) == ("handoff", "none", "retrieval")
    assert r["answer"] == ("Good question! There's no approved answer for this yet, so I've passed it to the co-op "
                           "coordinator (Q-001). You'll see their reply here — keep going!")
    policy = ask(client, "Is there a deadline to apply?")["answer"]
    assert policy.startswith("Good question! Rules like this are set by the programme") and "(Q-002) to confirm" in policy
    employer = ask_as(client, "What are the weather plans", None, role="employer")["answer"]
    assert employer.endswith("Thanks for asking!") and "You'll see" not in employer
    for answer in (r["answer"], policy, employer):
        assert "I don't know" not in answer and "I never guess" not in answer


def test_small_talk_gets_a_short_friendly_reply_and_no_handoff(client):
    replies = {q: ask(client, q) for q in ("thanks!", "hey, how are you?", "bye")}
    assert all(r["kind"] == "chat" and r["basis"] == "none" for r in replies.values())
    assert replies["thanks!"]["answer"].startswith("You're welcome, Layla!")
    assert "doing well" in replies["hey, how are you?"]["answer"]
    assert client.get("/api/assistant/questions").json() == []


def test_status_note_follows_the_mode(client, monkeypatch):
    retrieval = client.get("/api/assistant/status").json()
    assert retrieval["note"] == "Answers come only from approved entries; anything else goes to the coordinator."
    assert "secrets.env" in retrieval["setup_hint"]
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")
    llm = client.get("/api/assistant/status").json()
    assert "general guidance" in llm["note"] and llm["setup_hint"] is None
    monkeypatch.setenv("ASSISTANT_LLM", "off")
    off = client.get("/api/assistant/status").json()
    assert "switched off" in off["note"] and "ASSISTANT_LLM=off" in off["setup_hint"]


def test_dismiss_and_discard_are_logged_and_dismiss_needs_an_open_question(client):
    qid = ask(client, "What are the weather plans")["question_id"]
    assert client.post(f"/api/assistant/questions/{qid}/dismiss", json=COORD).json()["status"] == "dismissed"
    assert client.post(f"/api/assistant/questions/{qid}/dismiss", json=COORD).status_code == 409
    entry = client.post("/api/assistant/entries", json={**COORD, "topic": "Weather", "question": "What are the weather plans?",
                                                       "answer": "Placements run whatever the weather."}).json()
    assert client.post(f"/api/assistant/entries/{entry['faq_id']}/discard", json=COORD).json()["discarded"] is True
    actions = {(e["action"], e["ref"]) for e in client.get("/api/events?limit=50").json()}
    assert {("assistant_question_dismissed", qid), ("assistant_entry_discarded", entry["faq_id"])} <= actions
