"""Checks run on every model claim before a user sees it."""
import re
import unicodedata

NUMBER = re.compile(r"\d+(?:[.,]\d+)*")
WORD_NUMBERS = {w: str(i) for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve".split())}


def normalise(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).lower()
    text = re.sub(r"[‐-―−]", "-", text)
    text = re.sub(r"[“”\"'‘’`]", "", text)
    return re.sub(r"\s+", " ", text).strip(" .;,:")


TOKEN = re.compile(r"\d+(?:[.,]\d+)*|[^\W\d_]+|[<>=≤≥±%]")
LIST_MARKER = re.compile(r"^\s*(?:o|[a-z][.)]|\d+[.)]|\d+(?:\.\d+){2,}\.?)\s+", re.M | re.I)


def tokens(text: str) -> str:
    """Words, numbers and comparison signs only, so bullets and punctuation can't break a match."""
    return " " + " ".join(TOKEN.findall(normalise(text))) + " "


def quote_in(quote: str, passage: str) -> bool:
    if len(normalise(quote)) < 12:  # very short quotes match by accident
        return False
    # Second try drops list numbering at line starts, which models skip when copying.
    return any(tokens(q) in tokens(p) for q, p in (
        (quote, passage), (LIST_MARKER.sub("", quote), LIST_MARKER.sub("", passage))))


def numbers(text: str) -> set[str]:
    text = normalise(text)
    found = {n.replace(",", "").rstrip(".") for n in NUMBER.findall(text)}
    return found | {v for w, v in WORD_NUMBERS.items() if re.search(rf"\b{w}\b", text)}


def check_claim(claim: str, quote: str, passage: str, question: str = "") -> str | None:
    """Return why a claim fails, or None if it passes."""
    if not quote_in(quote, passage):
        return "quote not found in the cited passage"
    digits = {n.replace(",", "").rstrip(".") for n in NUMBER.findall(normalise(claim))}
    if digits - numbers(quote) - numbers(question):
        return "number in the claim is missing from its quote"
    return None
