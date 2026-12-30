import hashlib
import json
import time
from pathlib import Path

from .config import PDF_DIR, UPLOAD_DIR
from .db import audit, pool
from .models import embed
from .parse import PARSER_VERSION, parse_pdf


def ingest(path: Path, title: str, uploaded: bool = False) -> None:
    doc_id, digest = path.stem, f"{hashlib.sha256(path.read_bytes()).hexdigest()}:v{PARSER_VERSION}"
    with pool().connection() as conn:
        old = conn.execute("SELECT sha256 FROM documents WHERE id=%s", (doc_id,)).fetchone()
    if old and old["sha256"] == digest:
        print(f"{doc_id}: unchanged")
        return
    start, chunks = time.time(), parse_pdf(path)
    vectors = embed([f"{title}\n{c.section}\n{c.text}" for c in chunks])
    with pool().connection() as conn:
        conn.execute("DELETE FROM documents WHERE id=%s", (doc_id,))
        conn.execute("INSERT INTO documents(id,title,filename,sha256,pages,uploaded) VALUES (%s,%s,%s,%s,%s,%s)",
                     (doc_id, title, path.name, digest, max(c.page_end for c in chunks), uploaded))
        with conn.cursor() as cur:
            cur.executemany(
                "INSERT INTO chunks(doc_id,section,page_start,page_end,text,embedding) VALUES (%s,%s,%s,%s,%s,%s::vector)",
                [(doc_id, c.section, c.page_start, c.page_end, c.text, str(v.tolist())) for c, v in zip(chunks, vectors)])
        audit(conn, "document_ingested", {"doc_id": doc_id, "sha256": digest, "chunks": len(chunks)})
    print(f"{doc_id}: {len(chunks)} chunks in {time.time() - start:.1f}s", flush=True)


def ingest_all() -> None:
    titles = json.loads((PDF_DIR.parent / "manifest.json").read_text(encoding="utf-8"))
    for path in sorted(PDF_DIR.glob("*.pdf")):
        ingest(path, titles[path.stem]["title"])
    # Also finishes any upload that was interrupted by a restart.
    for path in sorted(UPLOAD_DIR.glob("*.pdf")):
        try:
            ingest(path, json.loads(path.with_suffix(".json").read_text(encoding="utf-8"))["title"], uploaded=True)
        except Exception as error:  # one bad upload must not stop the app from starting
            print(f"{path.stem}: skipped, {error!r}", flush=True)


if __name__ == "__main__":
    ingest_all()
