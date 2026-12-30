import { FormEvent, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Audit, CalcResult, Claim, Design, Doc, Passage, Proposal, Reply, call } from "./api";
import "./style.css";

const EXAMPLES = [
  "What ECOG performance status is required for eligibility?",
  "What is the primary endpoint?",
  "Calculate a Simon two-stage design with a null response rate of 10% and a target of 30%",
];

/** Finds the quote despite line breaks, so it can be highlighted in the original text. */
function Highlighted({ text, quote }: { text: string; quote: string }) {
  const words = quote.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[-‐-―−]/g, "[-‐-―−]"));
  const match = new RegExp(words.join("\\s+"), "i").exec(text);
  if (!match) return <>{text}</>;
  const end = match.index + match[0].length;
  return <>{text.slice(0, match.index)}<mark>{match[0]}</mark>{text.slice(end)}</>;
}

function DesignRow({ name, d }: { name: string; d: Design }) {
  return <tr><th scope="row">{name}</th><td>{d.r1}/{d.n1}</td><td>{d.r}/{d.n}</td><td>{d.en0.toFixed(1)}</td><td>{(d.pet0 * 100).toFixed(0)}%</td><td>{d.alpha.toFixed(3)}</td><td>{d.power.toFixed(3)}</td></tr>;
}

function Calculation({ reply }: { reply: Reply }) {
  const r = reply.result!;
  const list = (o?: Record<string, number>) => Object.entries(o ?? {}).map(([k, v]) => `${k} = ${v}`).join(", ");
  return <>
    <p className="method">{r.method}</p>
    {r.optimal && r.minimax ? <div className="scroll"><table>
      <thead><tr><th>Design</th><th>Stop if ≤ r1/n1</th><th>Reject if ≤ r/n</th><th>Expected n</th><th>Early stop</th><th>Alpha</th><th>Power</th></tr></thead>
      <tbody><DesignRow name="Optimal" d={r.optimal} /><DesignRow name="Minimax" d={r.minimax} /></tbody>
    </table></div> : <p className="big">{r.n} patients <small>{r.events} events, hazard ratio {r.hazard_ratio?.toFixed(2)}</small></p>}
    <p className="note">You gave: {list(reply.inputs)}.{list(reply.assumed) && ` Defaults used: ${list(reply.assumed)}.`} Computed by tested code, not by the language model.</p>
  </>;
}

function Analyst({ docs }: { docs: Doc[] }) {
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [docId, setDocId] = useState("");
  const [reply, setReply] = useState<Reply | null>(null);
  const [open, setOpen] = useState<Claim | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function submit(text: string) {
    if (text.trim().length < 3 || busy) return;
    setQuestion(text); setAsked(text); setBusy(true); setReply(null); setOpen(null); setNotice("");
    try {
      const r = await call<Reply>("/ask", { question: text, doc_id: docId || null });
      setReply(r); setOpen(r.claims?.[0] ?? null);
    } catch (e) { setNotice((e as Error).message); } finally { setBusy(false); }
  }

  async function propose() {
    const target = docId || (open && reply?.passages[open.source - 1]?.doc_id);
    if (!target) { setNotice("Choose a protocol first, so the finding is filed in the right place."); return; }
    try {
      await call("/proposals", { doc_id: target, summary: asked.slice(0, 500), payload: { claims: reply?.claims ?? [], result: reply?.result ?? null } });
      setNotice("Sent for review. Nothing is saved to the study record until someone approves it.");
    } catch (e) { setNotice((e as Error).message); }
  }

  const passage: Passage | undefined = open ? reply?.passages[open.source - 1] : undefined;
  return <div className="analyst">
    <section>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); submit(question); }}>
        <label htmlFor="doc">Protocol</label>
        <select id="doc" value={docId} onChange={(e) => setDocId(e.target.value)}>
          <option value="">All {docs.length} protocols</option>
          {docs.map((d) => <option key={d.id} value={d.id}>{d.id}: {d.title}</option>)}
        </select>
        <label htmlFor="q">Question</label>
        <textarea id="q" rows={3} value={question} onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(question); } }} />
        <button className="primary" disabled={busy || question.trim().length < 3}>{busy ? "Reading…" : "Ask"}</button>
      </form>
      {!reply && !busy && <ul className="examples">{EXAMPLES.map((x) => <li key={x}><button onClick={() => submit(x)}>{x}</button></li>)}</ul>}
      <div aria-live="polite">
        {notice && <p className="notice">{notice}</p>}
        {reply && <article>
          <h2>{asked}</h2>
          {reply.kind === "refusal" && <p className="refusal">{reply.reason}</p>}
          {reply.kind === "calculation" && <Calculation reply={reply} />}
          {reply.kind === "answer" && <ol className="claims">{reply.claims!.map((c, i) => {
            const p = reply.passages[c.source - 1];
            return <li key={i}><button aria-pressed={open === c} onClick={() => setOpen(c)}>{c.claim}<span>{p.doc_id}, p. {p.page_start}</span></button></li>;
          })}</ol>}
          {!!reply.dropped?.length && <details><summary>{reply.dropped.length} claim{reply.dropped.length > 1 && "s"} removed by checks</summary>
            <ul>{reply.dropped.map((c, i) => <li key={i}>{c.claim} <em>({c.problem})</em></li>)}</ul></details>}
          <footer><span>{reply.seconds}s on this machine</span>{reply.kind !== "refusal" && <button onClick={propose}>Send for review</button>}</footer>
        </article>}
      </div>
    </section>
    <aside aria-label="Source passage">
      {passage && open ? <>
        <h3>{passage.section}</h3>
        <p className="where">{passage.title}<br />{passage.doc_id}, page {passage.page_start}{passage.page_end > passage.page_start && `–${passage.page_end}`}. <a href={`/api/documents/${passage.doc_id}/pdf#page=${passage.page_start}`} target="_blank" rel="noreferrer">Open PDF</a></p>
        <div className="passage"><Highlighted text={passage.text} quote={open.quote} /></div>
      </> : <p className="empty">Select a claim to see the exact words behind it.</p>}
    </aside>
  </div>;
}

function resultText(r: CalcResult) {
  const design = (name: string, d: Design) => `${name}: stop if ≤ ${d.r1}/${d.n1}, reject if ≤ ${d.r}/${d.n}`;
  return r.optimal && r.minimax ? `${design("Optimal", r.optimal)}. ${design("Minimax", r.minimax)}.` : `${r.n} patients, ${r.events} events.`;
}

function Review() {
  const [items, setItems] = useState<Proposal[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const load = () => call<Proposal[]>("/proposals").then(setItems).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const decide = (id: number, decision: string) =>
    call(`/proposals/${id}/decision`, { decision, decided_by: name.trim() }).then(() => { setError(""); load(); }).catch((e) => setError(e.message));
  return <section className="page">
    <h2>Findings waiting for a person</h2>
    <label htmlFor="who">Your name</label>
    <input id="who" value={name} onChange={(e) => setName(e.target.value)} placeholder="Needed to approve or reject" />
    {error && <p className="notice">{error}</p>}
    {!items.length && <p className="empty">Nothing to review. Use "Send for review" under an answer.</p>}
    <ul className="rows">{items.map((p) => <li key={p.id}>
      <div><strong>{p.summary}</strong><small>{p.doc_id}, {new Date(p.created_at).toLocaleString()}</small>
        {p.payload.claims.map((c, i) => <blockquote key={i}>{c.claim}<q>{c.quote}</q></blockquote>)}
        {p.payload.result && <blockquote>{resultText(p.payload.result)}</blockquote>}</div>
      {p.status === "pending" ? <div className="actions"><button disabled={!name.trim()} onClick={() => decide(p.id, "approved")}>Approve</button><button disabled={!name.trim()} onClick={() => decide(p.id, "rejected")}>Reject</button></div>
        : <span className={p.status}>{p.status} by {p.decided_by}</span>}
    </li>)}</ul>
  </section>;
}

function AuditTrail() {
  const [data, setData] = useState<Audit | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { call<Audit>("/audit").then(setData).catch((e) => setError(e.message)); }, []);
  return <section className="page">
    <h2>Audit trail</h2>
    {error && <p className="notice">{error}</p>}
    {data && <p className={data.intact ? "approved" : "rejected"}>{data.intact ? "Hash chain intact: no entry has been edited." : "Hash chain broken: an entry was changed or removed."}</p>}
    <ul className="rows">{data?.entries.map((e) => <li key={e.id}><details><summary><strong>{e.event.replaceAll("_", " ")}</strong><small>{new Date(e.at).toLocaleString()}</small></summary><pre>{JSON.stringify(JSON.parse(e.detail), null, 2)}</pre></details></li>)}</ul>
  </section>;
}

function App() {
  const [tab, setTab] = useState("Ask");
  const [docs, setDocs] = useState<Doc[]>([]);
  const [status, setStatus] = useState("Connecting…");
  useEffect(() => {
    let timer: number;
    const check = async () => {
      let ready = false;
      try {
        const h = await call<{ model_ready: boolean }>("/health");
        ready = h.model_ready;
        setStatus(ready ? "Local model ready" : "Local model is loading…");
        setDocs(await call<Doc[]>("/documents"));
      } catch { setStatus("API is starting…"); }
      timer = window.setTimeout(check, ready ? 30000 : 4000);
    };
    check();
    return () => clearTimeout(timer);
  }, []);
  return <>
    <header><h1>Protocol Analyst</h1>
      <nav>{["Ask", "Review", "Audit"].map((t) => <button key={t} aria-current={tab === t ? "page" : undefined} onClick={() => setTab(t)}>{t}</button>)}</nav>
      <span className="status">{status}</span></header>
    <main><div hidden={tab !== "Ask"}><Analyst docs={docs} /></div>{tab === "Review" && <Review />}{tab === "Audit" && <AuditTrail />}</main>
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
