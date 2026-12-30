"""Protocols added through the app. Files stay in a local volume next to the database."""
import hashlib
import json
import re
from threading import Lock, Thread

import pymupdf

from .config import PDF_DIR, UPLOAD_DIR
from .db import audit, pool
from .ingest import ingest
from .parse import PDF_LOCK

MAX_BYTES, MAX_PAGES = 50 * 1024 * 1024, 600
jobs: dict[str, dict] = {}  # uploads being read, or that failed; finished ones live in the database
_one_at_a_time, _jobs_lock = Lock(), Lock()


class Rejected(ValueError):
    pass


def path_of(row: dict):
    return (UPLOAD_DIR if row["uploaded"] else PDF_DIR) / row["filename"]


def check_pdf(data: bytes) -> int:
    """Refuse files the reader can't use, with a reason a person can act on."""
    if not data.startswith(b"%PDF-"):
        raise Rejected("That file isn't a PDF.")
    try:
        with PDF_LOCK, pymupdf.open(stream=data, filetype="pdf") as doc:
            if doc.needs_pass:
                raise Rejected("This PDF is password-protected. Remove the password and try again.")
            pages, text = len(doc), sum(len(p.get_text().strip()) for p in doc.pages(0, min(len(doc), 30)))
    except (pymupdf.FileDataError, pymupdf.EmptyFileError, RuntimeError) as error:
        raise Rejected("This PDF is damaged and can't be read.") from error
    if pages > MAX_PAGES:
        raise Rejected(f"This PDF has {pages} pages. The limit is {MAX_PAGES}.")
    if text < 200:
        raise Rejected("This PDF has no readable text. Scanned documents need text recognition (OCR) first.")
    return pages


def make_id(name: str, data: bytes, taken: set[str] = frozenset()) -> str:
    """The trial ID when the file name has one. A second version of the same trial becomes NCT…-v2."""
    trial = re.search(r"NCT\d{8}", name, re.I)
    base = trial.group().upper() if trial else f"DOC-{hashlib.sha256(data).hexdigest()[:8].upper()}"
    return next(i for i in (base, *(f"{base}-v{n}" for n in range(2, 1000))) if i not in taken)


def add(name: str, title: str, data: bytes) -> dict:
    pages, digest = check_pdf(data), hashlib.sha256(data).hexdigest()
    with _jobs_lock:
        with pool().connection() as conn:
            rows = conn.execute("SELECT id, sha256 FROM documents").fetchall()
        reading = {j["id"]: j["digest"] for j in jobs.values() if j["state"] == "reading"}
        same = next((i for i, d in [*((r["id"], r["sha256"].split(":")[0]) for r in rows), *reading.items()] if d == digest), None)
        if same:
            raise Rejected(f"This file is already in your library as {same}.")
        doc_id = make_id(name, data, {r["id"] for r in rows} | set(reading))
        jobs[doc_id] = {"id": doc_id, "title": title, "pages": pages, "uploaded": True, "state": "reading", "error": None, "digest": digest}
    path = UPLOAD_DIR / f"{doc_id}.pdf"
    path.write_bytes(data)
    path.with_suffix(".json").write_text(json.dumps({"title": title}), encoding="utf-8")
    Thread(target=_read, args=(doc_id, path, title), daemon=True).start()
    return jobs[doc_id]


def _discard(path) -> None:
    path.unlink(missing_ok=True)
    path.with_suffix(".json").unlink(missing_ok=True)


def _read(doc_id: str, path, title: str) -> None:
    try:
        with _one_at_a_time:
            ingest(path, title, uploaded=True)
        jobs.pop(doc_id, None)
    except Exception as error:  # the thread has no caller, so the failure must reach the screen
        print(f"{doc_id}: {error!r}", flush=True)
        _discard(path)
        jobs[doc_id] |= {"state": "failed", "error": "This PDF couldn't be processed."}


def remove(doc_id: str) -> bool:
    if jobs.get(doc_id, {}).get("state") == "failed":
        jobs.pop(doc_id)
        return True
    with pool().connection() as conn:
        row = conn.execute("DELETE FROM documents WHERE id=%s AND uploaded RETURNING filename", (doc_id,)).fetchone()
        if not row:
            return False
        conn.execute("DELETE FROM questions WHERE doc_id=%s", (doc_id,))
        audit(conn, "document_removed", {"doc_id": doc_id})
    _discard(UPLOAD_DIR / row["filename"])
    return True
