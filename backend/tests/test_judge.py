import json

import app.agent as agent
import app.judge as judge

PASSAGE = {"id": 1, "doc_id": "NCT1", "title": "T", "section": "S", "page_start": 1,
           "text": "Tumour scans take place every 6 weeks. Survival status is checked every 3 months."}
GOOD = {"source": 1, "quote": "Survival status is checked every 3 months", "claim": "Survival is checked every 3 months."}
BAD = {"source": 1, "quote": "Tumour scans take place every 6 weeks", "claim": "Survival is checked every 6 weeks."}


def verdicts(monkeypatch, fn):
    monkeypatch.setattr(agent, "ask_json", lambda *a, **k: {"answerable": True, "claims": [GOOD, BAD]})
    monkeypatch.setattr(judge, "ask_json", fn)
    return agent.answer_from("How often is survival checked?", [PASSAGE])


def test_unsupported_claim_is_removed_even_with_a_real_quote(monkeypatch):
    out = verdicts(monkeypatch, lambda s, user, *a: {"mismatch": "scan schedule", "verdict": "pass" if "every 3" in user.split("Claim:")[1] else "fail"})
    assert out["claims"] == [GOOD]
    assert "scan schedule" in out["dropped"][0]["problem"]


def test_refuses_when_no_claim_survives(monkeypatch):
    out = verdicts(monkeypatch, lambda *a: {"mismatch": "off topic", "verdict": "fail"})
    assert out["kind"] == "refusal" and len(out["dropped"]) == 2


def test_unreadable_verdict_counts_as_failure(monkeypatch):
    def broken(*a):
        raise json.JSONDecodeError("cut off", "", 0)
    assert verdicts(monkeypatch, broken)["kind"] == "refusal"
