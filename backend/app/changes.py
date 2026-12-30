"""What changed between two versions of a protocol. Plain text comparison: no model is involved."""
import re
from collections import Counter
from difflib import SequenceMatcher
from functools import lru_cache
from pathlib import Path

from .parse import Line, is_heading, read_lines

SENTENCE = re.compile(r"(?<=[.;:?!])\s+(?=[A-Z0-9•(\"“])|\s+(?=•)")
NUMBER = re.compile(r"\d+(?:[.,]\d+)*")
DASHES = str.maketrans("‐‑‒–—−“”‘’", "------\"\"''")
RELATED = 0.25  # below this share of common sentences, two files aren't versions of one protocol


def norm(text: str) -> str:
    """Line breaks fall differently in every version, so spacing never counts as a change."""
    return re.sub(r"\s+", "", text.translate(DASHES))


def split_sections(lines: list[Line]) -> list[dict]:
    """Each section as sentences that remember their page."""
    groups = [("Front matter", [])]
    for line in lines:
        if is_heading(line):
            groups.append((line.text, []))
        else:
            groups[-1][1].append(line)
    out = []
    for title, rows in groups:
        text, starts = "", []
        for row in rows:
            text += " " if text else ""
            starts.append((len(text), row.page))
            text += row.text
        sentences, at = [], 0
        for piece in SENTENCE.split(text):
            at = text.index(piece, at)
            if piece.strip():
                sentences.append((piece.strip(), next(p for s, p in reversed(starts) if s <= at)))
            at += len(piece)
        if sentences:
            out.append({"title": title, "sentences": sentences})
    return out


def pair_sections(old: list[dict], new: list[dict]) -> list[tuple[int | None, int | None]]:
    """Match by full heading, then by heading without its number, then by shared sentences."""
    left, right, pairs = list(range(len(old))), list(range(len(new))), []

    def take(key):
        waiting = {}
        for i in left:
            waiting.setdefault(key(old[i]), []).append(i)
        for j in list(right):
            if waiting.get(key(new[j])):
                i = waiting[key(new[j])].pop(0)
                pairs.append((i, j)); left.remove(i); right.remove(j)

    take(lambda s: norm(s["title"]).lower())
    take(lambda s: re.sub(r"^[\d.]+", "", norm(s["title"])).lower())
    bags = lambda s: {norm(t) for t, _ in s["sentences"]}
    old_bags = {i: bags(old[i]) for i in left}
    for j in list(right):
        bag = bags(new[j])
        score, i = max(((len(bag & old_bags[i]) / max(len(bag), len(old_bags[i])), i) for i in left), default=(0, None))
        if score >= 0.5:
            pairs.append((i, j)); left.remove(i); right.remove(j)
    placed = sorted(pairs, key=lambda p: p[1]) + [(None, j) for j in right]
    placed.sort(key=lambda p: p[1])
    for i in left:  # a removed section goes where it used to be
        before = [(p[0], n) for n, p in enumerate(placed) if p[0] is not None and p[0] < i]
        at = max(before)[1] + 1 if before else 0
        placed.insert(at, (i, None))
    return placed


def word_diff(old: str, new: str) -> tuple[list, list]:
    """Two lists of [changed?, text], one for each side."""
    a, b = old.split(), new.split()
    sides = ([], [])

    def add(side, changed, words):
        if words:
            text = " ".join(words)
            if side and side[-1][0] == changed:
                side[-1][1] += " " + text
            else:
                side.append([changed, text])

    for op, i1, i2, j1, j2 in SequenceMatcher(None, [norm(w) for w in a], [norm(w) for w in b], autojunk=False).get_opcodes():
        # "follow- up" and "follow-up" are the same words, broken across lines differently.
        changed = op != "equal" and norm("".join(a[i1:i2])) != norm("".join(b[j1:j2]))
        add(sides[0], changed, a[i1:i2])
        add(sides[1], changed, b[j1:j2])
    return sides


def compare_sections(old: list[dict], new: list[dict]) -> dict:
    total = sum(len(s["sentences"]) for s in old + new)
    changes, common = [], 0

    def record(section, before, after):
        a, b = " ".join(t for t, _ in before), " ".join(t for t, _ in after)
        if norm(a) == norm(b):
            return
        left, right = word_diff(a, b) if a and b else ([[True, a]] if a else [], [[True, b]] if b else [])
        changes.append({**section, "old": left, "new": right,
                        "old_page": before[0][1] if before else None, "new_page": after[0][1] if after else None,
                        "numbers": Counter(NUMBER.findall(a)) != Counter(NUMBER.findall(b))})

    for i, j in pair_sections(old, new):
        before, after = old[i] if i is not None else None, new[j] if j is not None else None
        section = {"section": (after or before)["title"], "was": before["title"] if before and after and norm(before["title"]) != norm(after["title"]) else None,
                   "kind": "changed" if before and after else "added" if after else "removed"}
        a, b = before["sentences"] if before else [], after["sentences"] if after else []
        for op, i1, i2, j1, j2 in SequenceMatcher(None, [norm(t) for t, _ in a], [norm(t) for t, _ in b], autojunk=False).get_opcodes():
            if op == "equal":
                common += 2 * (i2 - i1)
            else:
                record(section, a[i1:i2], b[j1:j2])
    related = total > 0 and common / total >= RELATED
    return {"related": related, "same": round(common / total, 3) if total else 0, "changes": changes if related else []}


@lru_cache(maxsize=8)
def compare_files(old: Path, new: Path, _digests: tuple[str, str]) -> dict:
    return compare_sections(split_sections(read_lines(old)), split_sections(read_lines(new)))
