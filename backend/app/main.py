from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from . import agent
from .config import LLM_URL, PDF_DIR
from .db import audit, pool, verify_chain

app = FastAPI(title="Private Protocol Analyst")


class Question(BaseModel):
    question: str = Field(min_length=3, max_length=1000)
    doc_id: str | None = None


class Proposal(BaseModel):
    doc_id: str
    summary: str = Field(min_length=3, max_length=500)
    payload: dict


class Decision(BaseModel):
    decision: Literal["approved", "rejected"]
    decided_by: str = Field(min_length=1, max_length=100)


@app.get("/api/health")
def health():
    try:
        model = httpx.get(f"{LLM_URL}/models", timeout=3).is_success
    except httpx.HTTPError:
        model = False
    with pool().connection() as conn:
        count = conn.execute("SELECT count(*) AS n FROM chunks").fetchone()["n"]
    return {"model_ready": model, "chunks": count}


@app.get("/api/documents")
def documents():
    with pool().connection() as conn:
        return conn.execute("SELECT id, title, pages FROM documents ORDER BY title").fetchall()


@app.get("/api/documents/{doc_id}/pdf")
def pdf(doc_id: str):
    with pool().connection() as conn:
        row = conn.execute("SELECT filename FROM documents WHERE id=%s", (doc_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Unknown protocol")
    return FileResponse(PDF_DIR / row["filename"], media_type="application/pdf", content_disposition_type="inline")


@app.post("/api/ask")
def ask(q: Question):
    try:
        out = agent.ask(q.question, q.doc_id)
    except httpx.HTTPError as error:
        raise HTTPException(503, "The local model isn't available. It can take a few minutes to load.") from error
    with pool().connection() as conn:
        audit(conn, "question_answered", {
            "question": q.question, "doc_id": q.doc_id, "tool": out["tool"], "outcome": out["kind"],
            "chunks": [p["id"] for p in out["passages"]], "claims": out.get("claims", []),
            "dropped": out.get("dropped", []), "result": out.get("result")})
    return out


@app.get("/api/proposals")
def proposals():
    with pool().connection() as conn:
        return conn.execute("SELECT * FROM proposals ORDER BY id DESC LIMIT 100").fetchall()


@app.post("/api/proposals", status_code=201)
def propose(p: Proposal):
    with pool().connection() as conn:
        if not conn.execute("SELECT 1 FROM documents WHERE id=%s", (p.doc_id,)).fetchone():
            raise HTTPException(404, "Unknown protocol")
        row = conn.execute("INSERT INTO proposals(doc_id,summary,payload) VALUES (%s,%s,%s) RETURNING *",
                           (p.doc_id, p.summary, Jsonb(p.payload))).fetchone()
        audit(conn, "change_proposed", {"proposal": row["id"], **p.model_dump()})
    return row


@app.post("/api/proposals/{proposal_id}/decision")
def decide(proposal_id: int, d: Decision):
    with pool().connection() as conn:
        # The status filter makes a decision final, even with two reviewers at once.
        row = conn.execute("""UPDATE proposals SET status=%s, decided_by=%s, decided_at=now()
                              WHERE id=%s AND status='pending' RETURNING *""",
                           (d.decision, d.decided_by, proposal_id)).fetchone()
        if not row:
            raise HTTPException(409, "This proposal doesn't exist or was already decided")
        audit(conn, f"change_{d.decision}", {"proposal": proposal_id, "by": d.decided_by})
    return row


@app.get("/api/audit")
def audit_trail():
    with pool().connection() as conn:
        rows = conn.execute("SELECT * FROM audit_log ORDER BY id").fetchall()
    return {"intact": verify_chain(rows), "entries": rows[-100:][::-1]}
