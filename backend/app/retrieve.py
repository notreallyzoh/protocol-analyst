"""Four retrieval modes, kept separate so the evaluation can compare them."""
import re

import numpy as np

from .db import pool
from .models import embed_query, rerank_scores

MODES = ("keyword", "vector", "hybrid", "hybrid_rerank")
COLUMNS = "c.id, c.doc_id, d.title, c.section, c.page_start, c.page_end, c.text"


def _keyword(conn, query, doc_id, n):
    # OR the terms: natural-language questions rarely match with AND.
    terms = list(dict.fromkeys(re.findall(r"[A-Za-z0-9]+", query)))
    if not terms:
        return []
    return conn.execute(
        f"""SELECT {COLUMNS} FROM chunks c JOIN documents d ON d.id=c.doc_id,
            to_tsquery('english', %(q)s) q
            WHERE c.tsv @@ q AND (%(doc)s::text IS NULL OR c.doc_id=%(doc)s)
            ORDER BY ts_rank_cd(c.tsv, q, 1) DESC, c.id LIMIT %(n)s""",
        {"q": " | ".join(terms), "doc": doc_id, "n": n}).fetchall()


def _vector(conn, query, doc_id, n):
    vec = "[" + ",".join(f"{x:.6f}" for x in np.asarray(embed_query(query))) + "]"
    return conn.execute(
        f"""SELECT {COLUMNS} FROM chunks c JOIN documents d ON d.id=c.doc_id
            WHERE (%(doc)s::text IS NULL OR c.doc_id=%(doc)s)
            ORDER BY c.embedding <=> %(v)s::vector, c.id LIMIT %(n)s""",
        {"v": vec, "doc": doc_id, "n": n}).fetchall()


def fuse(*rankings, k: int = 60) -> list[dict]:
    """Reciprocal rank fusion: needs no score calibration between the two searches."""
    scores, rows = {}, {}
    for ranking in rankings:
        for rank, row in enumerate(ranking, 1):
            scores[row["id"]] = scores.get(row["id"], 0) + 1 / (k + rank)
            rows[row["id"]] = row
    return [rows[i] for i in sorted(scores, key=lambda i: (-scores[i], i))]


def named_trial(query: str) -> str | None:
    """The trial ID in the question, if it names exactly one."""
    ids = {i.upper() for i in re.findall(r"\bNCT\d{8}\b", query, re.I)}
    return ids.pop() if len(ids) == 1 else None


def search(query: str, doc_id: str | None = None, k: int = 6, mode: str = "hybrid_rerank", pool_size: int = 50):
    if mode not in MODES:
        raise ValueError(f"mode must be one of {MODES}")
    if doc_id is None and (doc_id := named_trial(query)):
        # The ID has done its job as a filter; left in, it only adds noise to the search.
        query = re.sub(r"\bNCT\d{8}\b[:,]?\s*", "", query, flags=re.I).strip() or query
    with pool().connection() as conn:
        if mode == "keyword":
            return _keyword(conn, query, doc_id, k)
        if mode == "vector":
            return _vector(conn, query, doc_id, k)
        rows = fuse(_keyword(conn, query, doc_id, pool_size), _vector(conn, query, doc_id, pool_size))
    if mode == "hybrid":
        return rows[:k]
    rows = rows[:pool_size]
    scores = rerank_scores(query, [f"{r['title']}\n{r['section']}\n{r['text']}" for r in rows])
    return [r for _, r in sorted(zip(scores, rows), key=lambda p: -p[0])][:k]


def find(text: str, limit: int = 20) -> list[dict]:
    """Search as you type: every word must appear, "quoted phrases" stay together, and the last word may be unfinished."""
    text = text.replace("\0", "")
    with pool().connection() as conn:
        words = conn.execute("SELECT websearch_to_tsquery('english', %s)::text AS q", (text,)).fetchone()["q"]
        if not words:
            return []
        rows = conn.execute(
            """WITH hits AS (
                 SELECT c.*, ts_rank_cd(c.tsv, q, 1) AS rank, q FROM chunks c, to_tsquery('simple', %(q)s) q
                 WHERE c.tsv @@ q ORDER BY rank DESC, c.id LIMIT %(n)s)
               SELECT h.id, h.doc_id, d.title, h.section, h.page_start, h.page_end,
                 ts_headline('english', h.text, h.q, 'StartSel=⟦, StopSel=⟧, MaxFragments=1, MaxWords=24, MinWords=10') AS snippet
               FROM hits h JOIN documents d ON d.id=h.doc_id ORDER BY h.rank DESC, h.id""",
            {"q": words + ":*", "n": limit * 2}).fetchall()
    seen, out = set(), []
    for row in rows:  # neighbouring chunks overlap, so the same sentence can come back twice
        key = (row["doc_id"], re.sub(r"\W+", "", row["snippet"]).lower())
        if key not in seen:
            seen.add(key)
            out.append(row)
    return out[:limit]
