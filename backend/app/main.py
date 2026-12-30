import inspect
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from . import agent, changes, library, pages
from .config import LLM_URL
from .db import audit, pool, verify_chain
from .retrieve import find
from .stats import CALCULATORS

app = FastAPI(title="Private Protocol Analyst")


class Question(BaseModel):
    question: str = Field(min_length=3, max_length=1000)
    doc_id: str | None = None
    in_table: bool = False  # asked by the comparison table, so left out of recent questions


class Proposal(BaseModel):
    doc_id: str
    summary: str = Field(min_length=3, max_length=500)
    payload: dict


class Decision(BaseModel):
    decision: Literal["approved", "rejected"]
    decided_by: str = Field(min_length=1, max_length=100)
    note: str | None = Field(default=None, max_length=500)


class Table(BaseModel):
    questions: list[str] = Field(max_length=10)
    doc_ids: list[str] = Field(max_length=200)


class Calculation(BaseModel):
    tool: Literal["simon_two_stage", "single_arm_survival"]
    inputs: dict[Literal["p0", "p1", "alpha", "power", "median0", "median1", "accrual", "follow_up"], float]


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
        rows = conn.execute("SELECT id, title, pages, uploaded FROM documents ORDER BY title").fetchall()
    ready = {r["id"] for r in rows}
    pending = [j for j in list(library.jobs.values()) if j["id"] not in ready]
    return pending + [{**r, "state": "ready", "error": None} for r in rows]


def find_document(doc_id: str) -> dict:
    with pool().connection() as conn:
        row = conn.execute("SELECT * FROM documents WHERE id=%s", (doc_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Unknown protocol")
    return row


@app.post("/api/documents", status_code=202)
async def upload(request: Request, name: str = Query(max_length=300), title: str = Query(min_length=3, max_length=300)):
    data = bytearray()
    async for part in request.stream():
        data += part
        if len(data) > library.MAX_BYTES:
            raise HTTPException(413, "The file is larger than 50 MB.")
    try:
        return await run_in_threadpool(library.add, name, title.strip(), bytes(data))
    except library.Rejected as error:
        raise HTTPException(422, str(error)) from error


@app.delete("/api/documents/{doc_id}", status_code=204)
def remove_document(doc_id: str):
    if not library.remove(doc_id):
        raise HTTPException(404, "Only protocols you uploaded can be removed.")


@app.get("/api/documents/{doc_id}/sections")
def sections(doc_id: str):
    find_document(doc_id)
    with pool().connection() as conn:
        return conn.execute("""SELECT section AS title, min(page_start) AS page FROM chunks
                               WHERE doc_id=%s GROUP BY section ORDER BY min(id)""", (doc_id,)).fetchall()


@app.get("/api/documents/{doc_id}/pdf")
def pdf(doc_id: str):
    return FileResponse(library.path_of(find_document(doc_id)), media_type="application/pdf", content_disposition_type="inline")


@app.get("/api/documents/{doc_id}/pages/{number}.jpg")
def page_image(doc_id: str, number: int):
    image = pages.render(library.path_of(find_document(doc_id)), number)
    if image is None:
        raise HTTPException(404, "This protocol has no such page")
    return Response(image, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=600"})


@app.get("/api/documents/{doc_id}/locate")
def locate(doc_id: str, first: int, last: int, quote: str = Query(max_length=1000)):
    return pages.locate(library.path_of(find_document(doc_id)), quote, first, min(last, first + 5))


@app.get("/api/changes")
def compare_versions(old: str, new: str):
    if old == new:
        raise HTTPException(422, "Choose two different versions.")
    a, b = find_document(old), find_document(new)
    return changes.compare_files(library.path_of(a), library.path_of(b), (a["sha256"], b["sha256"]))


@app.get("/api/find")
def quick_search(q: str = Query(min_length=2, max_length=200)):
    """Exact words across every protocol. Works without the language model."""
    return find(q)


@app.post("/api/ask")
def ask(q: Question):
    try:
        out = agent.ask(q.question, q.doc_id)
    except httpx.HTTPError as error:
        raise HTTPException(503, "The local model isn't available. It can take a few minutes to load.") from error
    with pool().connection() as conn:
        row = conn.execute("INSERT INTO questions(question,doc_id,in_table,reply) VALUES (%s,%s,%s,%s) RETURNING *",
                           (q.question, q.doc_id, q.in_table, Jsonb(out))).fetchone()
        audit(conn, "question_answered", {
            "question": q.question, "doc_id": q.doc_id, "tool": out["tool"], "outcome": out["kind"],
            "chunks": [p["id"] for p in out["passages"]], "claims": out.get("claims", []),
            "dropped": out.get("dropped", []), "result": out.get("result")})
    return entry(row)


def entry(row: dict) -> dict:
    return {**row["reply"], **{k: row[k] for k in ("id", "question", "doc_id", "created_at")}}


@app.get("/api/questions")
def questions():
    """The latest reply to each question, newest first."""
    with pool().connection() as conn:
        return conn.execute("""SELECT * FROM (
            SELECT DISTINCT ON (question, doc_id) id, question, doc_id, reply->>'kind' AS kind,
                   reply->'claims'->0->>'claim' AS claim, created_at
            FROM questions WHERE NOT in_table ORDER BY question, doc_id, id DESC) latest ORDER BY id DESC LIMIT 200""").fetchall()


@app.get("/api/questions/{question_id}")
def question(question_id: int):
    with pool().connection() as conn:
        row = conn.execute("SELECT * FROM questions WHERE id=%s", (question_id,)).fetchone()
    if not row:
        raise HTTPException(404, "This question is no longer saved")
    return entry(row)


@app.post("/api/questions/lookup")
def lookup(table: Table):
    """Saved replies for a comparison table, so reopening it doesn't ask the model again."""
    with pool().connection() as conn:
        rows = conn.execute("""SELECT DISTINCT ON (question, doc_id) * FROM questions
                               WHERE question = ANY(%s) AND doc_id = ANY(%s)
                               ORDER BY question, doc_id, id DESC""", (table.questions, table.doc_ids)).fetchall()
    return [entry(r) for r in rows]


@app.post("/api/calculate")
def calculate(c: Calculation):
    """The same tested functions the agent calls, without a language model in between."""
    fn = CALCULATORS[c.tool]
    try:
        inspect.signature(fn).bind(**c.inputs)
        return {"tool": c.tool, "inputs": c.inputs, "result": fn(**c.inputs)}
    except TypeError as error:
        raise HTTPException(422, "Fill in every field with a number.") from error
    except ValueError as error:
        raise HTTPException(422, str(error)[:1].upper() + str(error)[1:] + ".") from error


@app.get("/api/proposals")
def proposals():
    with pool().connection() as conn:
        return conn.execute("SELECT * FROM proposals ORDER BY id DESC LIMIT 500").fetchall()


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
        row = conn.execute("""UPDATE proposals SET status=%s, decided_by=%s, note=%s, decided_at=now()
                              WHERE id=%s AND status='pending' RETURNING *""",
                           (d.decision, d.decided_by, d.note, proposal_id)).fetchone()
        if not row:
            raise HTTPException(409, "This proposal doesn't exist or was already decided")
        audit(conn, f"change_{d.decision}", {"proposal": proposal_id, "by": d.decided_by, "note": d.note})
    return row


@app.get("/api/audit")
def audit_trail(limit: int = Query(200, ge=1, le=100_000)):
    with pool().connection() as conn:
        rows = conn.execute("SELECT * FROM audit_log ORDER BY id").fetchall()
    return {"intact": verify_chain(rows), "entries": rows[-limit:][::-1], "total": len(rows)}
