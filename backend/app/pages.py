"""Show the real PDF page behind a quote, and where on the page the quote sits."""
import re
from pathlib import Path

import pymupdf

from .parse import PDF_LOCK, SYMBOLS

TOKEN = re.compile(r"[^\W_]+|[<>=≤≥±%]")


def tokens(text: str) -> list[str]:
    return TOKEN.findall(text.translate(SYMBOLS).lower())


def render(path: Path, number: int) -> bytes | None:
    with PDF_LOCK, pymupdf.open(path) as doc:
        if not 1 <= number <= len(doc):
            return None
        return doc[number - 1].get_pixmap(dpi=130).tobytes("jpeg", jpg_quality=85)


def locate(path: Path, quote: str, first: int, last: int) -> dict:
    """Page and boxes (as fractions of the page) for a quote; no boxes if it can't be placed."""
    wanted, found, where = tokens(quote), [], []
    with PDF_LOCK, pymupdf.open(path) as doc:
        for number in range(max(first, 1), min(last, len(doc)) + 1):
            page = doc[number - 1]
            w, h = page.rect.width, page.rect.height
            for x0, y0, x1, y1, word, block, line, _ in page.get_text("words"):
                for t in tokens(word):
                    found.append(t)
                    where.append((number, block, line, x0 / w, y0 / h, x1 / w, y1 / h))
    size = len(wanted)
    start = next((i for i in range(len(found) - size + 1) if found[i:i + size] == wanted), None) if size else None
    if start is None:
        return {"page": first, "boxes": []}
    hit, lines = where[start:start + size], {}
    for number, block, line, x0, y0, x1, y1 in hit:
        if number == hit[0][0]:
            old = lines.get((block, line), (x0, y0, x1, y1))
            lines[block, line] = (min(old[0], x0), min(old[1], y0), max(old[2], x1), max(old[3], y1))
    return {"page": hit[0][0], "boxes": [{"x": a, "y": b, "w": c - a, "h": d - b} for a, b, c, d in lines.values()]}
