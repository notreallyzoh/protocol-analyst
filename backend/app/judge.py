"""Second opinion on each claim. Exact-quote matching proves the words exist, not that they fit."""
import json
from concurrent.futures import ThreadPoolExecutor

from .llm import ask_json

SYSTEM = """Check one claim against a passage from a clinical trial protocol. Fill in the fields in order.
question_wants: the exact thing the question asks for (which measurement or event, which group, which cycle or period, planned or observed).
passage_says: what the quoted words are really about in the passage: which measurement or event, which group, which cycle or period, planned or observed.
mismatch: any difference between passage_says and either the claim or question_wants, or "none".
verdict: "pass" only if mismatch is "none" and the claim directly gives what the question wants. Otherwise "fail"."""

# Writing the comparison down before the verdict caught more bad claims than asking for a bare yes or no.
NOTES = ("question_wants", "passage_says", "mismatch")
SCHEMA = {
    "type": "object",
    "properties": {**{k: {"type": "string", "maxLength": 250} for k in NOTES}, "verdict": {"enum": ["pass", "fail"]}},
    "required": [*NOTES, "verdict"], "additionalProperties": False,
}


def judge(question: str, claim: dict, passage: dict) -> str | None:
    """Return why the claim fails, or None if it passes."""
    prompt = (f"Question: {question}\n\nSection: {passage['section']}\nPassage:\n{passage['text']}\n\n"
              f"Quote: {claim['quote']}\n\nClaim: {claim['claim']}")
    try:
        verdict = ask_json(SYSTEM, prompt, SCHEMA, 500)
    except json.JSONDecodeError:
        return "the second check gave no clear verdict"
    return None if verdict["verdict"] == "pass" else f"second check: {verdict['mismatch']}"


def review(question: str, claims: list[dict], passages: list[dict]) -> tuple[list[dict], list[dict]]:
    with ThreadPoolExecutor(4) as pool:
        problems = list(pool.map(lambda c: judge(question, c, passages[c["source"] - 1]), claims))
    return ([c for c, p in zip(claims, problems) if not p],
            [{**c, "problem": p} for c, p in zip(claims, problems) if p])
