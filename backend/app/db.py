import hashlib
import json
from functools import lru_cache

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import DATABASE_URL

SCHEMA = """
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS documents (
    id text PRIMARY KEY, title text NOT NULL, filename text NOT NULL,
    sha256 text NOT NULL, pages int NOT NULL);
CREATE TABLE IF NOT EXISTS chunks (
    id serial PRIMARY KEY,
    doc_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    section text NOT NULL, page_start int NOT NULL, page_end int NOT NULL,
    text text NOT NULL, embedding vector(384) NOT NULL,
    tsv tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('english', section), 'A') || setweight(to_tsvector('english', text), 'B')) STORED);
CREATE INDEX IF NOT EXISTS chunks_tsv ON chunks USING gin(tsv);
CREATE INDEX IF NOT EXISTS chunks_doc ON chunks(doc_id);
CREATE TABLE IF NOT EXISTS proposals (
    id serial PRIMARY KEY, doc_id text NOT NULL, summary text NOT NULL, payload jsonb NOT NULL,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    decided_by text, decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE documents ADD COLUMN IF NOT EXISTS uploaded boolean NOT NULL DEFAULT false;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS note text;
CREATE TABLE IF NOT EXISTS questions (
    id serial PRIMARY KEY, question text NOT NULL, doc_id text, reply jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE questions ADD COLUMN IF NOT EXISTS in_table boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS questions_lookup ON questions(doc_id, question, id DESC);
CREATE TABLE IF NOT EXISTS audit_log (
    id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(),
    event text NOT NULL, detail text NOT NULL, prev_hash text NOT NULL, hash text NOT NULL);
"""


@lru_cache
def pool() -> ConnectionPool:
    p = ConnectionPool(DATABASE_URL, min_size=1, max_size=8, kwargs={"row_factory": dict_row}, open=True)
    p.wait(30)
    with p.connection() as c:
        c.execute(SCHEMA)
    return p


def chain_hash(prev: str, event: str, detail: str) -> str:
    return hashlib.sha256(f"{prev}\n{event}\n{detail}".encode()).hexdigest()


def audit(conn, event: str, detail: dict) -> None:
    """Append to a hash chain, so an edited or removed row is detectable."""
    conn.execute("SELECT pg_advisory_xact_lock(42)")
    row = conn.execute("SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1").fetchone()
    prev = row["hash"] if row else "genesis"
    body = json.dumps(detail, sort_keys=True, default=str)
    conn.execute("INSERT INTO audit_log(event, detail, prev_hash, hash) VALUES (%s,%s,%s,%s)",
                 (event, body, prev, chain_hash(prev, event, body)))


def verify_chain(rows: list[dict]) -> bool:
    prev = "genesis"
    for r in rows:
        if r["prev_hash"] != prev or r["hash"] != chain_hash(prev, r["event"], r["detail"]):
            return False
        prev = r["hash"]
    return True
