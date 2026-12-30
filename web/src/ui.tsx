import { ReactNode, useEffect, useRef, useState } from "react";
import { Check, Copy, ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import { CalcResult, Claim, Design, Doc, Entry, Located, Passage, call } from "./api";

export const go = (path: string) => { location.hash = path; };
export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
/** Questions about one protocol live inside its workspace. */
export const questionLink = (q: { id: number; doc_id: string | null }) => q.doc_id ? `/protocols/${q.doc_id}/ask/${q.id}` : `/ask/${q.id}`;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** State that survives a reload. Storage can be full or blocked, and the app must still work. */
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try { const saved = localStorage.getItem(key); return saved === null ? initial : JSON.parse(saved); } catch { return initial; }
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* keep going without it */ } }, [key, value]);
  return [value, setValue] as const;
}

export function Notice({ children, tone = "warn" }: { children: ReactNode; tone?: "warn" | "good" }) {
  return <p className={`notice ${tone}`} role={tone === "warn" ? "alert" : "status"}>{children}</p>;
}

export function Head({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return <div className="head"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{actions && <div className="actions">{actions}</div>}</div>;
}

export function DocSelect({ docs, value, onChange, all, id }: { docs: Doc[]; value: string; onChange: (v: string) => void; all?: string; id: string }) {
  return <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">{all ?? "Choose a protocol"}</option>
    {docs.filter((d) => d.state === "ready").map((d) => <option key={d.id} value={d.id}>{d.id}: {d.title}</option>)}
  </select>;
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={wide ? "wide" : ""} aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
    <div className="dialog-body"><header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={() => ref.current?.close()}><X /></button></header>{children}</div>
  </dialog>;
}

/** The real page from the PDF, with the quote marked where it was found. */
export function PageView({ docId, pages, page, boxes, onPage }: { docId: string; pages: number; page: number; boxes: Located["boxes"]; onPage: (n: number) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => { setState("loading"); }, [docId, page]);
  useEffect(() => {
    const el = scroller.current, sheet = el?.querySelector<HTMLElement>(".sheet");
    if (state === "ready" && el && sheet) el.scrollTop = boxes.length ? Math.max(0, boxes[0].y * sheet.offsetHeight - el.clientHeight / 3) : 0;
  }, [state, boxes]);
  return <div className="pageview">
    <div className="pager">
      <button className="icon" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft /></button>
      <span>Page {page} of {pages}</span>
      <button className="icon" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight /></button>
      <a href={`/api/documents/${docId}/pdf#page=${page}`} target="_blank" rel="noreferrer">Open PDF <ExternalLink /></a>
    </div>
    <div className="scroller" ref={scroller} tabIndex={0} aria-label={`Page ${page} of ${docId}`}>
      {state === "failed" ? <Notice>This page couldn't be loaded.</Notice> : <div className={`sheet ${state}`}>
        <img key={`${docId}-${page}`} src={`/api/documents/${docId}/pages/${page}.jpg`} alt={`Page ${page} of protocol ${docId}`} onLoad={() => setState("ready")} onError={() => setState("failed")} />
        {state === "ready" && boxes.map((b, i) => <i key={i} style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }} />)}
      </div>}
    </div>
  </div>;
}

/** Finds the quote despite line breaks, so it can be highlighted in the extracted text. */
function Highlighted({ text, quote }: { text: string; quote: string }) {
  const words = quote.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[-‐-―−]/g, "[-‐-―−]"));
  const match = quote.trim() ? new RegExp(words.join("\\s+"), "i").exec(text) : null;
  if (!match) return <>{text}</>;
  const end = match.index + match[0].length;
  return <>{text.slice(0, match.index)}<mark>{match[0]}</mark>{text.slice(end)}</>;
}

export function SourcePanel({ passage, quote, docs }: { passage: Passage; quote: string; docs: Doc[] }) {
  const [view, setView] = useStored<"page" | "text">("source-view", "page");
  const [spot, setSpot] = useState<Located | null>(null);
  const [page, setPage] = useState(passage.page_start);
  useEffect(() => {
    let live = true;
    setSpot(null); setPage(passage.page_start);
    const query = new URLSearchParams({ quote, first: String(passage.page_start), last: String(passage.page_end) });
    if (quote) call<Located>(`/documents/${passage.doc_id}/locate?${query}`).then((s) => { if (live) { setSpot(s); setPage(s.page); } }).catch(() => {});
    return () => { live = false; };
  }, [passage, quote]);
  return <section className="source" aria-label="Source">
    <header>
      <div><h2>{passage.section}</h2><p>{passage.doc_id} · {passage.title}</p></div>
      <div className="segmented" role="group" aria-label="Show source as">
        <button aria-pressed={view === "page"} onClick={() => setView("page")}>Page</button>
        <button aria-pressed={view === "text"} onClick={() => setView("text")}>Text</button>
      </div>
    </header>
    {view === "page"
      ? <PageView docId={passage.doc_id} pages={docs.find((d) => d.id === passage.doc_id)?.pages ?? passage.page_end} page={page} boxes={spot?.page === page ? spot.boxes : []} onPage={setPage} />
      : <div className="scroller passage" tabIndex={0}><Highlighted text={passage.text} quote={quote} /></div>}
  </section>;
}

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

/** A Simon design drawn as the decisions the trial team will actually make. */
function DesignFlow({ name, hint, d }: { name: string; hint: string; d: Design }) {
  return <section className="design">
    <header><h3>{name}</h3><p>{hint}</p></header>
    <ol className="flow">
      <li><b>Stage 1</b><strong>Enrol {d.n1}</strong></li>
      <li className="stop"><b>{d.r1} or fewer respond</b>Stop the trial</li>
      <li><b>{d.r1 + 1} or more respond</b><strong>Enrol {d.n - d.n1} more</strong></li>
      <li className="stop"><b>{d.r} or fewer of {d.n} respond</b>Not promising</li>
      <li className="pass"><b>{d.r + 1} or more of {d.n} respond</b>Promising</li>
    </ol>
    <dl><div><dt>Maximum patients</dt><dd>{d.n}</dd></div><div><dt>Expected if the drug doesn't work</dt><dd>{d.en0.toFixed(1)}</dd></div><div><dt>Chance of stopping early</dt><dd>{pct(d.pet0)}</dd></div><div><dt>Actual alpha</dt><dd>{d.alpha.toFixed(3)}</dd></div><div><dt>Actual power</dt><dd>{d.power.toFixed(3)}</dd></div></dl>
  </section>;
}

export const LABELS: Record<string, string> = { p0: "Response rate that isn't worth pursuing (p0)", p1: "Response rate you hope for (p1)", alpha: "Alpha (one-sided)", power: "Power", median0: "Historical median survival", median1: "Median survival you hope for", accrual: "Accrual period", follow_up: "Follow-up after the last patient", max_n: "Largest trial searched" };

export function Calculation({ result: r, inputs, assumed }: { result: CalcResult; inputs?: Record<string, number>; assumed?: Record<string, number> }) {
  const list = (o: Record<string, number> = {}) => Object.entries(o).map(([k, v]) => <li key={k}>{LABELS[k] ?? k}: <b>{v}</b></li>);
  return <div className="calculation">
    {r.optimal && r.minimax ? <div className="designs">
      <DesignFlow name="Optimal" hint="Fewest patients on average if the drug doesn't work" d={r.optimal} />
      <DesignFlow name="Minimax" hint="Smallest maximum trial size" d={r.minimax} />
    </div> : <section className="design"><p className="figure"><strong>{r.n}</strong> patients</p>
      <dl><div><dt>Deaths or events needed</dt><dd>{r.events}</dd></div><div><dt>Hazard ratio to detect</dt><dd>{r.hazard_ratio?.toFixed(2)}</dd></div><div><dt>Chance each patient has an event in time</dt><dd>{pct(r.event_probability ?? 0)}</dd></div></dl></section>}
    <details><summary>Method and inputs</summary><p>{r.method}. Computed by tested code, not by the language model.</p><ul>{list(inputs)}</ul>{!!Object.keys(assumed ?? {}).length && <><p>Defaults used:</p><ul>{list(assumed)}</ul></>}</details>
  </div>;
}

export function SendForReview({ entry }: { entry: Pick<Entry, "question" | "doc_id" | "claims" | "passages" | "inputs" | "result"> }) {
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState("");
  const target = entry.doc_id ?? entry.passages[(entry.claims?.[0]?.source ?? 0) - 1]?.doc_id;
  useEffect(() => { setState("idle"); setError(""); }, [entry]);
  async function send() {
    setState("busy"); setError("");
    const claims = entry.claims ?? [];
    const sources = claims.map((c) => { const { doc_id, section, page_start, page_end } = entry.passages[c.source - 1]; return { doc_id, section, page_start, page_end }; });
    try {
      await call("/proposals", { doc_id: target, summary: entry.question.slice(0, 500), payload: { claims, sources, inputs: entry.inputs, result: entry.result ?? null } });
      setState("sent"); window.dispatchEvent(new Event("review-changed"));
    } catch (e) { setError((e as Error).message); setState("idle"); }
  }
  if (state === "sent") return <p className="sent"><Check /> Sent. <a href="#/review">Open review</a></p>;
  return <div><button onClick={send} disabled={!target || state === "busy"}>Send for review</button>{!target && <small>Choose a protocol first.</small>}{error && <Notice>{error}</Notice>}</div>;
}

function CopyCited({ claim, passage }: { claim: Claim; passage: Passage }) {
  const [state, setState] = useState("Copy with citation");
  useEffect(() => { if (state === "Copy with citation") return; const t = setTimeout(() => setState("Copy with citation"), 2000); return () => clearTimeout(t); }, [state]);
  const copy = () => navigator.clipboard.writeText(`${claim.claim}\n"${claim.quote}"\n${passage.doc_id}, ${passage.section}, page ${passage.page_start}`).then(() => setState("Copied"), () => setState("Couldn't copy"));
  return <button onClick={copy}><Copy /> <span role="status">{state}</span></button>;
}

/** One reply with its evidence. Used on the Ask page and in the comparison table. */
export function Answer({ entry, docs }: { entry: Entry; docs: Doc[] }) {
  const claims = entry.claims ?? [];
  const [open, setOpen] = useState<{ passage: Passage; quote: string; key: string } | null>(null);
  const show = (c: Claim, i: number) => setOpen({ passage: entry.passages[c.source - 1], quote: c.quote, key: `c${i}` });
  useEffect(() => { if (claims.length) show(claims[0], 0); else setOpen(null); }, [entry]);
  return <div className={`answer ${open ? "with-source" : ""}`}>
    <article>
      {entry.kind === "answer" && <>
        <ol className={`claims ${claims.length === 1 && claims[0].claim.length < 90 ? "short" : ""}`}>{claims.map((c, i) => { const p = entry.passages[c.source - 1]; return <li key={i}>
          <button aria-pressed={open?.key === `c${i}`} onClick={() => show(c, i)}><strong>{c.claim}</strong><q><mark>{c.quote}</mark></q><span>{!entry.doc_id && `${p.doc_id} · `}{p.section}, page {p.page_start}{p.page_end > p.page_start && `–${p.page_end}`}</span></button></li>; })}</ol>
        <p className="checks"><Check /> Each quote was found in the document. Checks can still miss a wrong conclusion, so read the highlighted text.</p>
      </>}
      {entry.kind === "refusal" && <div className="refusal"><h2>No supported answer</h2><p>{entry.reason}</p></div>}
      {entry.kind === "calculation" && <Calculation result={entry.result!} inputs={entry.inputs} assumed={entry.assumed} />}
      {!!entry.dropped?.length && <details><summary>{plural(entry.dropped.length, "claim")} removed by checks</summary>
        <ul className="dropped">{entry.dropped.map((c, i) => <li key={i}>{c.claim}<small>{c.problem}</small></li>)}</ul></details>}
      {!!entry.passages.length && <details open={entry.kind === "refusal"} key={entry.id}><summary>{plural(entry.passages.length, "passage")} searched</summary>
        <ul className="passages">{entry.passages.map((p) => <li key={p.id}><button aria-pressed={open?.key === `p${p.id}`} onClick={() => setOpen({ passage: p, quote: "", key: `p${p.id}` })}>{p.section}<small>{p.doc_id}, page {p.page_start}</small></button></li>)}</ul></details>}
      <footer>{entry.kind !== "refusal" && <SendForReview entry={entry} />}{claims.length > 0 && open?.key[0] === "c" && <CopyCited claim={claims[Number(open.key.slice(1))] ?? claims[0]} passage={open.passage} />}<small>{when(entry.created_at)}, {entry.seconds}s on this machine</small></footer>
    </article>
    {open && <SourcePanel passage={open.passage} quote={open.quote} docs={docs} />}
  </div>;
}
