import numpy as np
import pytest

from app.agent import calculate, given_by_user
from app.db import chain_hash, verify_chain
from app.parse import Line, chunk_lines, clean
from app.retrieve import fuse, named_trial
from app.stats import simon_two_stage, single_arm_survival
from app.verify import check_claim, quote_in


# Published values: Simon R. Controlled Clinical Trials 1989;10:1-10 (alpha 0.05, power 0.80).
@pytest.mark.parametrize("p0,p1,optimal,minimax", [
    (0.05, 0.25, (0, 9, 2, 17), (0, 12, 2, 16)),
    (0.10, 0.30, (1, 10, 5, 29), (1, 15, 5, 25)),
    (0.20, 0.40, (3, 13, 12, 43), (4, 18, 10, 33)),
])
def test_simon_matches_published_designs(p0, p1, optimal, minimax):
    out = simon_two_stage(p0, p1)
    pick = lambda d: (d["r1"], d["n1"], d["r"], d["n"])
    assert pick(out["optimal"]) == optimal
    assert pick(out["minimax"]) == minimax


def test_simon_error_rates_hold_in_simulation():
    d, rng = simon_two_stage(0.1, 0.3)["optimal"], np.random.default_rng(1)
    for p, expected in ((0.1, d["alpha"]), (0.3, d["power"])):
        first = rng.binomial(d["n1"], p, 200_000)
        total = first + rng.binomial(d["n"] - d["n1"], p, 200_000)
        assert np.mean((first > d["r1"]) & (total > d["r"])) == pytest.approx(expected, abs=0.005)


def test_survival_power_holds_in_simulation():
    out, rng = single_arm_survival(6, 9, accrual=12, follow_up=12), np.random.default_rng(2)
    n, sims = out["n"], 20_000
    def reject_rate(median):
        t = rng.exponential(median / np.log(2), (sims, n))
        censor = 24 - rng.uniform(0, 12, (sims, n))
        events, exposure = (t <= censor).sum(1), np.minimum(t, censor).sum(1)
        z = (np.log(np.log(2) / 6) - np.log(events / exposure)) * np.sqrt(events)
        return np.mean(z > 1.6449)
    assert reject_rate(9) == pytest.approx(0.80, abs=0.03)
    assert reject_rate(6) == pytest.approx(0.05, abs=0.015)


@pytest.mark.parametrize("args", [(0.3, 0.1), (0, 0.2), (0.2, 0.2)])
def test_simon_rejects_bad_rates(args):
    with pytest.raises(ValueError):
        simon_two_stage(*args)


def test_quote_must_really_be_in_passage():
    passage = "Patients must have an ECOG performance\nstatus of 0–1 at screening."
    assert quote_in("ECOG performance status of 0-1", passage)
    assert not quote_in("ECOG performance status of 0-2", passage)
    assert not quote_in("ECOG", passage)


def test_wrong_number_is_caught():
    passage = "A total of 47 patients will be enrolled in this study."
    assert check_claim("47 patients are planned", "A total of 47 patients will be enrolled", passage) is None
    assert "number" in check_claim("74 patients are planned", "A total of 47 patients will be enrolled", passage)
    assert "quote" in check_claim("74 patients", "A total of 74 patients will be enrolled", passage)


def test_calculator_refuses_invented_inputs():
    q = "Simon design for a null rate of 10% and target of 30%?"
    assert calculate("simon_two_stage", {"p0": 0.1, "p1": 0.3}, q)["kind"] == "calculation"
    missing = calculate("simon_two_stage", {"p0": 0.1, "p1": 0.4}, q)
    assert missing["kind"] == "refusal" and "p1" in missing["reason"]
    assert given_by_user(0.05, "alpha 5%") and not given_by_user(0.05, "alpha 0.5")


def test_headers_and_contents_rows_removed_and_pages_kept():
    pages = [[Line(p, f"Protocol ABC Page {p}"), Line(p, f"{p}.1", True), Line(p, f"Objectives {'abcdefg'[p - 1]}", True),
              Line(p, f"Unique sentence {'x' * p} about the study aims and nothing else."),
              Line(p, "2.1 Contents ........ 9")] for p in range(1, 8)]
    lines = clean(pages)
    assert not any("Protocol ABC" in l.text or "...." in l.text for l in lines)
    chunks = chunk_lines(lines)
    assert [(c.section, c.page_start) for c in chunks] == [(f"{p}.1 Objectives {'abcdefg'[p - 1]}", p) for p in range(1, 8)]


def test_fusion_rewards_agreement():
    a, b, c = ({"id": i} for i in "abc")
    assert fuse([a, b], [b, c])[0]["id"] == "b"


def test_audit_chain_detects_edit():
    rows, prev = [], "genesis"
    for i in range(3):
        h = chain_hash(prev, "e", str(i))
        rows.append({"event": "e", "detail": str(i), "prev_hash": prev, "hash": h})
        prev = h
    assert verify_chain(rows)
    rows[1]["detail"] = "edited"
    assert not verify_chain(rows)


def test_trial_id_in_question_is_recognised():
    assert named_trial("NCT02155647: what is the dose?") == "NCT02155647"
    assert named_trial("dose in nct02155647?") == "NCT02155647"
    assert named_trial("compare NCT02155647 and NCT02272790") is None
    assert named_trial("what is the dose?") is None


def test_bullets_and_numbering_do_not_break_a_real_quote():
    passage = "1.1.1 Primary Objective:\n1.1.1.1 To assess the response rate\n•\nIFR, defined as the percentage of patients\n• completing 4 cycles"
    assert quote_in("Primary Objective: To assess the response rate", passage)
    assert quote_in("To assess the response rate • IFR defined as the percentage of patients completing 4 cycles", passage)
    assert not quote_in("To assess the complete response rate", passage)
    assert not quote_in("defined as the percentage of patients completing 6 cycles", passage)


def test_comparison_signs_still_matter():
    assert quote_in("platelets ≥ 100,000/µL", "• Platelets ≥100,000/µL")
    assert not quote_in("platelets ≤ 100,000/µL", "• Platelets ≥100,000/µL")
