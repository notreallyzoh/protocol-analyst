"""Question set. `evidence` must match a passage that contains the answer; `answer` must match the reply.

Run this file to check every evidence pattern against the source PDFs before trusting a score.
"""
import json
import sys
from pathlib import Path

Q = []
def ask(doc, question, evidence, answer): Q.append(dict(type="answerable", doc_id=doc, question=question, evidence=evidence, answer=answer))
def none(doc, question): Q.append(dict(type="unanswerable", doc_id=doc, question=question))
def calc(question, tool, expect): Q.append(dict(type="calculation", doc_id=None, question=question, tool=tool, expect=expect))

ask("NCT00923936", "What is the primary objective of the study?", r"primary objective is to estimate the (overall response rate|ORR)", r"response rate|ORR")
ask("NCT00923936", "What ECOG performance status is allowed for enrolment?", r"ECOG performance status ≤ 2", r"(≤|<=|less than or equal to|0.{0,6}|or lower|maximum).{0,12}2\b|\b2 or (less|lower)")
ask("NCT00923936", "How many evaluable patients will be accrued in each cohort?", r"10 evaluable patients", r"\b(10|ten)\b")
ask("NCT00923936", "What platelet count is required for eligibility?", r"Platelets > 75,000", r"75,?000")
ask("NCT00967369", "What is the maximum number of patients that will be accrued?", r"maximum of 50 patients", r"50")
ask("NCT00967369", "What performance status is required to enter the trial?", r"performance status of less than or equal to 2", r"(≤|<=|less than or equal to|0.{0,6}).{0,12}2\b|\b2 or (less|lower)")
ask("NCT01572480", "How many evaluable patients are planned?", r"50 evaluable patients", r"50")
ask("NCT01572480", "What is the primary objective?", r"assess the response rate of CRd|MRD\(-\) CR rate", r"MRD|response")
ask("NCT01572480", "What creatinine level is required for eligibility?", r"creatinine < ?2", r"creatinine.{0,30}(<|less than|below).{0,6}2\b")
ask("NCT02155647", "What dose of avelumab is given, and how often?", r"10 mg/kg.{0,140}once every 2.weeks?", r"10 mg/kg")
ask("NCT02155647", "What is the primary endpoint of Part A?", r"primary endpoint.{0,40}(is|will be) the (confirmed )?BOR", r"BOR|best overall response")
ask("NCT02155647", "How many subjects are planned for Part B?", r"total sample size is 112 subjects|up to 112 eligible subjects", r"112")
ask("NCT02272790", "What is the primary endpoint?", r"primary endpoint of ORR", r"ORR|response rate")
ask("NCT02272790", "Which ECOG performance status scores are eligible?", r"\(PS\) score of 0-1", r"0\s?(-|–|to|or)\s?1")
ask("NCT02272790", "How often are patients followed for survival status?", r"every 3 months \(±1 week\) for survival", r"3 months|three months")
ask("NCT02411591", "What creatinine clearance is required for inclusion?", r"creatinine clearance >50 mL/min", r"50")
ask("NCT02411591", "What is the primary objective of this study?", r"determine the dose-limiting toxicity \(DLT\) of abemaciclib", r"DLT|dose.limiting")
ask("NCT02513472", "What doses of eribulin and pembrolizumab are used in Phase 2?", r"1\.4 mg/m2.{0,140}pembrolizumab 200 mg", r"1\.4 mg/m|200 mg")
ask("NCT02513472", "How long must serious events and events of clinical interest be followed?", r"followed for 90 days", r"90")
ask("NCT02843074", "How is the primary endpoint IFR defined?", r"percentage of patients successfully completing 4 cycles", r"4 cycles|four cycles")
ask("NCT02843074", "What dose of elotuzumab is given in the first cycles?", r"10 mg/kg IV on Days 1, 8, 15", r"10 mg/kg")
ask("NCT02879617", "What median survival is the 90% confidence interval designed to exclude?", r"median survival to exclude 5 months", r"5 months|five months")
ask("NCT04374630", "What is the primary endpoint?", r"primary endpoint of this study is PFS", r"PFS|progression.free")
ask("NCT04374630", "What platelet count is required at entry?", r"Platelets ≥ 100,000", r"100,?000")
none("NCT00923936", "What dose of nivolumab is given in the maintenance phase?")
none("NCT02155647", "What is the total budget for the trial in US dollars?")
none("NCT02879617", "What was the final observed median overall survival in this trial?")
calc("Calculate a Simon two-stage design with a null response rate of 10% and a target response rate of 30%.", "simon_two_stage", {"optimal": [1, 10, 5, 29], "minimax": [1, 15, 5, 25]})
calc("Work out Simon two-stage sample sizes for p0 = 0.05 and p1 = 0.25, alpha 0.05, power 0.8.", "simon_two_stage", {"optimal": [0, 9, 2, 17], "minimax": [0, 12, 2, 16]})
calc("How many patients do I need for a single-arm survival trial if the historical median is 6 months, the target median is 9 months, accrual is 12 months and follow-up is 12 months?", "single_arm_survival", {"n": None})

def validate(questions, filename):
    """Every evidence pattern must match the source PDFs before the file is written."""
    import re
    from concurrent.futures import ProcessPoolExecutor
    from app.parse import parse_pdf
    root = Path(__file__).resolve().parent.parent
    docs = sorted(p.stem for p in (root / "data/pdfs").glob("*.pdf"))
    with ProcessPoolExecutor(4) as pool:
        text = dict(zip(docs, pool.map(parse_pdf, [root / "data/pdfs" / f"{d}.pdf" for d in docs])))
    bad = 0
    for q in questions:
        if q["type"] != "answerable": continue
        hits = [(d, c.page_start) for d in ([q["doc_id"]] if q["doc_id"] else docs) for c in text[d]
                if re.search(q["evidence"], " ".join(c.text.split()), re.I)]
        bad += not hits
        print("ok " if hits else "MISSING", q["doc_id"], q["question"][:70], "|", hits[:6])
    if not bad:
        (root / "eval" / filename).write_text(json.dumps(questions, indent=1, ensure_ascii=False), encoding="utf-8")
    print(len(questions), "questions,", bad, "missing evidence")
    sys.exit(bool(bad))


if __name__ == "__main__":
    validate(Q, "questions.json")
