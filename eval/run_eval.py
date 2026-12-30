"""Scores retrieval, answers, refusals and calculations. Run inside the api container.

  python /eval/run_eval.py retrieval   compare the four search modes (no language model)
  python /eval/run_eval.py answers     full pipeline on every question
"""
import json
import re
import statistics
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from app.agent import ask
from app.retrieve import MODES, search
from app.stats import single_arm_survival

ROOT = Path(__file__).resolve().parent
FILE = next((a for a in sys.argv[2:] if a.endswith(".json")), "questions.json")
QUESTIONS = json.loads((ROOT / FILE).read_text(encoding="utf-8"))
flat = lambda text: " ".join(text.split())
found = lambda pattern, text: re.search(pattern, flat(text), re.I) is not None


def retrieval() -> dict:
    """Scored against the current answer key and, for a fair before/after, the original one."""
    qs = [q for q in QUESTIONS if q["type"] == "answerable"]
    old = ROOT / "results/questions_1_original.json"
    keys = {"corrected_key": [q["evidence"] for q in qs]}
    if FILE == "questions.json" and old.exists():
        keys["original_key"] = [q["evidence"] for q in json.loads(old.read_text(encoding="utf-8")) if q["type"] == "answerable"]
    table = {}
    for scope in ("one_protocol", "all_protocols"):
        for mode in MODES:
            results = [search(q["question"] if scope == "one_protocol" else f"{q['doc_id']}: {q['question']}",
                              q["doc_id"] if scope == "one_protocol" else None, 6, mode) for q in qs]
            for key, patterns in keys.items():
                ranks = [next((i for i, r in enumerate(rows, 1) if r["doc_id"] == q["doc_id"] and found(e, r["text"])), None)
                         for q, rows, e in zip(qs, results, patterns)]
                row = {"top3": sum(r is not None and r <= 3 for r in ranks), "top6": sum(r is not None for r in ranks),
                       "mrr": round(sum(1 / r for r in ranks if r) / len(qs), 3)}
                print(f"{scope:14}{mode:15}{key:14}", row, flush=True)
                table[f"{scope}/{mode}/{key}"] = row | {"missed": [f"{q['doc_id']}: {q['question']}" for q, r in zip(qs, ranks) if r is None]}
    return {"questions": len(qs), "modes": table}


def score(q: dict) -> dict:
    out = ask(q["question"], q["doc_id"])
    row = {"type": q["type"], "doc_id": q["doc_id"], "question": q["question"], "outcome": out["kind"], "tool": out["tool"],
           "seconds": out["seconds"], "claims": out.get("claims", []), "dropped": out.get("dropped", []), "reason": out.get("reason")}
    if q["type"] == "unanswerable":
        row["correct"] = out["kind"] == "refusal"
    elif q["type"] == "calculation":
        if q["tool"] == "single_arm_survival":
            row["correct"] = out.get("result") == single_arm_survival(6, 9, 12, 12)
        else:
            got = {k: [out["result"][k][f] for f in ("r1", "n1", "r", "n")] for k in q["expect"]} if out.get("result") else None
            row["correct"] = got == q["expect"]
    else:
        row["retrieved"] = any(found(q["evidence"], p["text"]) for p in out["passages"])
        text = " ".join(f"{c['claim']} {c['quote']}" for c in out.get("claims", []))
        row["correct"] = out["kind"] == "answer" and found(q["answer"], text)
        # Stricter: at least one cited passage is a passage known to hold the answer.
        row["cites_evidence"] = any(found(q["evidence"], out["passages"][c["source"] - 1]["text"]) for c in out.get("claims", []))
    return row


def answers() -> dict:
    with ThreadPoolExecutor(3) as pool:
        rows = list(pool.map(score, QUESTIONS))
    group = lambda kind: [r for r in rows if r["type"] == kind]
    rate = lambda items, key: f"{sum(bool(r[key]) for r in items)}/{len(items)}"
    ans = group("answerable")
    summary = {
        "answer matches expected": rate(ans, "correct"),
        "cites a passage known to hold the answer": rate(ans, "cites_evidence"),
        "wrongly refused": f"{sum(r['outcome'] == 'refusal' for r in ans)}/{len(ans)}",
        "correctly refused": rate(group("unanswerable"), "correct"),
        "calculation exact": rate(group("calculation"), "correct"),
        "claims kept / removed by checks": f"{sum(len(r['claims']) for r in rows)} / {sum(len(r['dropped']) for r in rows)}",
        "median seconds (3 at once)": statistics.median(r["seconds"] for r in rows),
    }
    print(json.dumps(summary, indent=1))
    for r in rows:
        if not r["correct"] or not r.get("cites_evidence", True):
            print("CHECK", r["doc_id"], "|", r["question"], "|", r["outcome"], r["reason"] or "", [c["claim"][:140] for c in r["claims"]],
                  "retrieved" if r.get("retrieved") else "", [(d["claim"][:80], d["problem"]) for d in r["dropped"]])
    return {"summary": summary, "rows": rows}


if __name__ == "__main__":
    part = sys.argv[1]
    result = {"retrieval": retrieval, "answers": answers}[part]()
    print("RESULT_JSON " + json.dumps(result, ensure_ascii=False)) if "--json" in sys.argv else None
