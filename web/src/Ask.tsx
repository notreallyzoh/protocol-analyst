import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { ArrowUp, RotateCw } from "lucide-react";
import { Doc, Entry, call } from "./api";
import { Answer, DocSelect, Notice, go, questionLink } from "./ui";

const EXAMPLES = ["What is the primary endpoint?", "What ECOG performance status is allowed?", "How many patients are planned?", "Calculate a Simon two-stage design with a null response rate of 10% and a target of 30%"];

/** The question box. On Home it covers every protocol; inside a protocol it is fixed to that one. */
export function Ask({ docs, id, only, onAsked, children }: { docs: Doc[]; id?: string; only?: Doc; onAsked: () => void; children?: ReactNode }) {
  const [text, setText] = useState("");
  const [docId, setDocId] = useState(only?.id ?? "");
  const [entry, setEntry] = useState<Entry | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const current = useRef(id);
  current.current = id;

  useEffect(() => {
    setError("");
    if (!id) { setEntry(null); setText(""); setDocId(only?.id ?? ""); if (matchMedia("(min-width:860px)").matches) box.current?.focus({ preventScroll: true }); return; }
    if (String(entry?.id) === id) return;
    let live = true;
    setEntry(null);
    call<Entry>(`/questions/${id}`).then((e) => { if (live) { setEntry(e); setText(e.question); setDocId(e.doc_id ?? ""); } }).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [id, only?.id]);
  useEffect(() => {
    if (!busy) return;
    const start = Date.now(), timer = setInterval(() => setElapsed(Math.round((Date.now() - start) / 1000)), 1000);
    return () => { clearInterval(timer); setElapsed(0); };
  }, [busy]);

  async function submit(question: string) {
    if (question.trim().length < 3 || busy) return;
    const from = id;
    setText(question); setBusy(question.trim()); setError(""); setEntry(null);
    try {
      const reply = await call<Entry>("/ask", { question: question.trim(), doc_id: docId || null });
      onAsked();
      // Leave the person where they are if they opened something else meanwhile.
      if (current.current === from) { setEntry(reply); go(questionLink(reply)); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  const started = busy || entry || id;
  return <div className={`ask ${started ? "started" : "fresh"}`}>
    {!started && (only ? <h2 className="hidden">Ask about {only.id}</h2> : <h1 className="hero">What do you need from the protocol?</h1>)}
    <form className={`composer ${only ? "single" : ""}`} onSubmit={(e: FormEvent) => { e.preventDefault(); submit(text); }}>
      <label htmlFor="q" className="hidden">Question</label>
      <textarea id="q" ref={box} rows={started || only ? 1 : 2} maxLength={1000} placeholder="Ask about eligibility, dosing, endpoints, sample size…" value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(text); } }} />
      <div>{!only && <><label htmlFor="doc" className="hidden">Protocol</label><DocSelect id="doc" docs={docs} value={docId} onChange={setDocId} all={`All ${docs.filter((d) => d.state === "ready").length} protocols`} /></>}
        {entry && entry.question === text.trim() && (entry.doc_id ?? "") === docId
          ? <button className="primary" disabled={!!busy}><RotateCw /> Ask again</button>
          : <button className="primary" disabled={!!busy || text.trim().length < 3}><ArrowUp /> Ask</button>}</div>
    </form>
    {!started && <p className="hint">Every answer comes with the sentence it was taken from. If the protocol doesn't say, you'll be told so.</p>}
    {!started && <ul className="examples">{EXAMPLES.map((x) => <li key={x}><button onClick={() => submit(x)}>{x}</button></li>)}</ul>}
    {error && <Notice>{error}</Notice>}
    {busy && <div className="working" role="status"><p>Searching the protocols and checking quotes…{elapsed > 2 && ` ${elapsed}s`}</p><i /><i /><i /></div>}
    {!started && children}
    {entry && !busy && <><h2 className={text.trim() === entry.question ? "hidden" : "asked"}>{entry.question}</h2><Answer entry={entry} docs={docs} /></>}
  </div>;
}
