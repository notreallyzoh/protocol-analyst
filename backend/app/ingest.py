import hashlib
import json
import time

from .config import PDF_DIR
from .db import audit, pool
from .models import embed
from .parse import PARSER_VERSION, parse_pdf


def ingest_all() -> None:
    titles = json.loads((PDF_DIR.parent / "manifest.json").read_text(encoding="utf-8"))
    for path in sorted(PDF_DIR.glob("*.pdf")):
        doc_id, digest = path.stem, f"{hashlib.sha256(path.read_bytes()).hexdigest()}:v{PARSER_VERSION}"
        with pool().connection() as conn:
            old = conn.execute("SELECT sha256 FROM documents WHERE id=%s", (doc_id,)).fetchone()
        if old and old["sha256"] == digest:
            print(f"{doc_id}: unchanged")
            continue
        start, chunks, title = time.time(), parse_pdf(path), titles[doc_id]["title"]
        vectors = embed([f"{title}\n{c.section}\n{c.text}" for c in chunks])
        with pool().connection() as conn:
            conn.execute("DELETE FROM documents WHERE id=%s", (doc_id,))
            conn.execute("INSERT INTO documents VALUES (%s,%s,%s,%s,%s)",
                         (doc_id, title, path.name, digest, max(c.page_end for c in chunks)))
            with conn.cursor() as cur:
                cur.executemany(
                    "INSERT INTO chunks(doc_id,section,page_start,page_end,text,embedding) VALUES (%s,%s,%s,%s,%s,%s::vector)",
                    [(doc_id, c.section, c.page_start, c.page_end, c.text, str(v.tolist())) for c, v in zip(chunks, vectors)])
            audit(conn, "document_ingested", {"doc_id": doc_id, "sha256": digest, "chunks": len(chunks)})
        print(f"{doc_id}: {len(chunks)} chunks in {time.time() - start:.1f}s", flush=True)


if __name__ == "__main__":
    ingest_all()
