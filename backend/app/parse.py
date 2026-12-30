"""PDF -> section-aware chunks that remember which page every line came from."""
import re
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

HEADING = re.compile(r"^(\d{1,2}(?:\.\d{1,2}){0,4})\.?\s+([A-Z][^\n]{2,110})$")
NUMBER_ONLY = re.compile(r"^\d{1,2}(?:\.\d{1,2}){0,4}\.?$")
PDF_LOCK = Lock()  # PyMuPDF is not thread-safe
PARSER_VERSION = 2  # bump to re-ingest unchanged PDFs after a parsing change
# Word's Symbol-font characters arrive as private-use code points.
SYMBOLS = {0xF0B7: "•", 0xF0A7: "•", 0xF0B3: "≥", 0xF0A3: "≤", 0xF0B1: "±", 0xF0B4: "×", 0xF06D: "μ", 0xF062: "β", 0xF0B0: "°", 0xF02D: "-", 0xF02A: "*", 0xF020: " "}
TOC_LINE = re.compile(r"\.{4,}|(?:\. ){4,}|…{2,}")


@dataclass
class Line:
    page: int
    text: str
    bold: bool = False


@dataclass
class Chunk:
    section: str
    page_start: int
    page_end: int
    text: str


def _shape(text: str) -> str:
    """Header/footer signature: digits vary by page, everything else repeats."""
    return re.sub(r"\d+", "#", text.lower()).strip()


def read_lines(path: Path) -> list[Line]:
    import pymupdf

    pages: list[list[Line]] = []
    with PDF_LOCK, pymupdf.open(path) as doc:
        for number, page in enumerate(doc, 1):
            rows: list[Line] = []
            for block in page.get_text("dict", sort=True)["blocks"]:
                for line in block.get("lines", []):
                    spans = [s for s in line["spans"] if s["text"].strip()]
                    text = " ".join("".join(s["text"] for s in line["spans"]).translate(SYMBOLS).split())
                    if text:
                        rows.append(Line(number, text, all(s["flags"] & 16 for s in spans)))
            pages.append(rows)
    return clean(pages)


def clean(pages: list[list[Line]]) -> list[Line]:
    """Drop running headers/footers and table-of-contents rows; rejoin split headings."""
    edges = Counter()
    for rows in pages:
        edges.update({_shape(r.text) for r in rows[:6] + rows[-6:]})
    limit = max(3, len(pages) * 0.3)
    out: list[Line] = []
    for rows in pages:
        last = len(rows)
        kept = [
            r for i, r in enumerate(rows)
            if not ((i < 6 or i >= last - 6) and edges[_shape(r.text)] > limit
                    # "4.2" alone at a page edge is a section number, not a header.
                    and not (r.bold and "." in r.text and NUMBER_ONLY.match(r.text)))
            and not TOC_LINE.search(r.text)
        ]
        i = 0
        while i < len(kept):
            row = kept[i]
            nxt = kept[i + 1] if i + 1 < len(kept) else None
            if NUMBER_ONLY.match(row.text) and nxt and nxt.bold and nxt.text[:1].isupper():
                out.append(Line(row.page, f"{row.text} {nxt.text}", True))
                i += 2
            else:
                out.append(row)
                i += 1
    return out


def is_heading(line: Line) -> bool:
    return bool(line.bold and HEADING.match(line.text) and not line.text.endswith((",", ";")))


def chunk_lines(lines: list[Line], target: int = 1400, overlap: int = 200) -> list[Chunk]:
    chunks: list[Chunk] = []
    section, buffer = "Front matter", []

    def flush(keep_overlap: bool) -> list[Line]:
        if not buffer:
            return []
        text = "\n".join(l.text for l in buffer)
        if len(text) >= 40:
            chunks.append(Chunk(section, buffer[0].page, buffer[-1].page, text))
        if not keep_overlap:
            return []
        tail, size = [], 0
        for line in reversed(buffer):
            if size + len(line.text) > overlap:
                break
            tail.insert(0, line)
            size += len(line.text)
        return tail

    size = 0
    for line in lines:
        if is_heading(line):
            flush(False)
            section, buffer, size = line.text, [], 0
            continue
        if size + len(line.text) > target and buffer:
            buffer = flush(True)
            size = sum(len(l.text) for l in buffer)
        buffer.append(line)
        size += len(line.text)
    flush(False)
    return chunks


def parse_pdf(path: Path) -> list[Chunk]:
    return chunk_lines(read_lines(path))
