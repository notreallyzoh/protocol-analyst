import { useEffect, useRef, useState } from "react";
import { Play, Printer, RotateCw, Square } from "lucide-react";
import { Doc, Entry, Passage, call } from "./api";
import { Notice, SourcePanel, when } from "./ui";

/** Each line is an ordinary question, answered and checked like any other. */
const LINES = [
  ["Design", "What is the overall study design?"],
  ["Main goal", "What is the primary objective?"],
  ["Primary endpoint", "What is the primary endpoint?"],
  ["Patients planned", "What is the planned sample size?"],
  ["Who can join", "What performance status must patients have to be eligible?"],
  ["Treatment", "What dose and schedule of study treatment do patients receive?"],
  ["Stopping treatment", "When should study treatment be discontinued?"],
  ["Follow-up", "How long are patients followed for survival?"],
] as const;

export function Brief({ doc, docs, ready }: { doc: Doc; docs: Doc[]; ready: boolean }) {
  const [saved, setSaved] = useState<Record<string, Entry> | null>(null);
  const [running, setRunning] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [open, setOpen] = useState<{ passage: Passage; quote: string; key: string } | null>(null);
  const [error, setError] = useState("");
  const stop = useRef(false);
  const missing = LINES.filter(([, q]) => !saved?.[q]);
  useEffect(() => {
    stop.current = false;
    call<Entry[]>("/questions/lookup", { questions: LINES.map(([, q]) => q), doc_ids: [doc.id] })
      .then((found) => setSaved(Object.fromEntries(found.map((e) => [e.question, e])))).catch((e) => { setSaved({}); setError(e.message); });
    return () => { stop.current = true; };
  }, [doc.id]);
  useEffect(() => {
    if (open || !saved) return;
    const first = LINES.map(([, q]) => saved[q]).find((e) => e?.claims?.length);
    if (first) show(first, 0);
  }, [saved]);
  const show = (e: Entry, i: number) => { const c = e.claims![i]; setOpen({ passage: e.passages[c.source - 1], quote: c.quote, key: `${e.id}-${i}` }); };

  async function fill(questions: string[]) {
    const queue = [...questions];
    stop.current = false; setError(""); setProgress({ done: 0, total: queue.length });
    const worker = async () => {
      for (let q = queue.shift(); q && !stop.current; q = queue.shift()) {
        const question = q;
        setRunning((r) => [...r, question]);
        try {
          const entry = await call<Entry>("/ask", { question, doc_id: doc.id, in_table: true });
          setSaved((s) => ({ ...s, [question]: entry })); setProgress((p) => p && { ...p, done: p.done + 1 });
        } catch (e) { stop.current = true; setError((e as Error).message); }
        setRunning((r) => r.filter((x) => x !== question));
      }
    };
    await Promise.all([worker(), worker()]); // two at a time keeps a laptop GPU responsive
    setProgress(null);
  }

  if (!saved) return <p className="empty">Opening the brief…</p>;
  const filled = LINES.length - missing.length, answered = LINES.filter(([, q]) => saved[q]?.kind === "answer").length;
  return <div className={`brief ${open ? "with-source" : ""}`}>
    <section>
      <header className="brief-head"><h2>At a glance</h2><div className="actions">
        {progress ? <button className="primary" onClick={() => { stop.current = true; }}><Square /> Stop ({progress.done}/{progress.total})</button>
          : missing.length ? <button className="primary" disabled={!ready} onClick={() => fill(missing.map(([, q]) => q))}><Play /> {filled ? `Fill ${missing.length} empty` : "Fill in the brief"}</button>
          : <button disabled={!ready} onClick={() => fill(LINES.map(([, q]) => q))}><RotateCw /> Fill again</button>}
        <button className={!missing.length && !progress ? "primary" : ""} disabled={!answered || !!progress} onClick={() => print()}><Printer /> Print or save as PDF</button></div></header>
      <div className="print-only"><h1>{doc.title}</h1><p>{doc.id}. Prepared by Protocol Analyst on {when(new Date().toISOString())}. Each quote was found word for word in the document. Read the quotes before relying on a line.</p></div>
      {!filled && !progress && <p className="hint">Asks {LINES.length} standard questions and keeps the answers here. It takes about a minute on this machine.</p>}
      {error && <Notice>{error}</Notice>}
      <dl className="lines">{LINES.map(([label, q]) => { const e = saved[q]; return <div key={q}><dt>{label}</dt><dd>
        {running.includes(q) ? <span className="reading">Reading…</span>
          : !e ? <span className="blank">Not filled in yet</span>
          : e.kind === "answer" ? e.claims!.map((c, i) => { const p = e.passages[c.source - 1]; return <button key={i} aria-pressed={open?.key === `${e.id}-${i}`} onClick={() => show(e, i)}><span>{c.claim}</span><q>{c.quote}</q><small>Page {p.page_start}{p.page_end > p.page_start && `–${p.page_end}`}</small></button>; })
          : <span className="blank">No supported answer found, so this line is left empty.</span>}</dd></div>; })}</dl>
      {!!filled && <p className="hint">{answered} of {LINES.length} lines answered. Choose a line to see where it came from. The model can still misread a passage, so check before you rely on it.</p>}
    </section>
    {open && <SourcePanel passage={open.passage} quote={open.quote} docs={docs} />}
  </div>;
}
