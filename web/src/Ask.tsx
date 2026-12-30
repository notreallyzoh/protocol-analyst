import { FormEvent, useEffect, useRef, useState } from "react";
import { ArrowUp, RotateCw } from "lucide-react";
import { Doc, Entry, call } from "./api";
import { Answer, DocSelect, Notice, go } from "./ui";

const EXAMPLES = ["What is the primary endpoint?", "What ECOG performance status is allowed?", "How many patients are planned?", "Calculate a Simon two-stage design with a null response rate of 10% and a target of 30%"];

export function Ask({ docs, id, preset, onAsked, ready }: { docs: Doc[]; id?: string; preset?: string; onAsked: () => void; ready: boolean }) {
  const [text, setText] = useState("");
  const [docId, setDocId] = useState(preset ?? "");
  const [entry, setEntry] = useState<Entry | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const current = useRef(id);
  current.current = id;

  useEffect(() => {
    setError("");
    if (!id) { setEntry(null); setText(""); setDocId(preset ?? ""); box.current?.focus(); return; }
    if (String(entry?.id) === id) return;
    let live = true;
    setEntry(null);
    call<Entry>(`/questions/${id}`).then((e) => { if (live) { setEntry(e); setText(e.question); setDocId(e.doc_id ?? ""); } }).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [id, preset]);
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
      if (current.current === from) { setEntry(reply); go(`/ask/${reply.id}`); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  const started = busy || entry || id;
  return <div className={`ask ${started ? "started" : "fresh"}`}>
    {!started && <div className="welcome"><h1>What do you need from the protocol?</h1><p>Every answer comes with the sentence it was taken from. If the protocol doesn't say, you'll be told so.</p></div>}
    <form className="composer" onSubmit={(e: FormEvent) => { e.preventDefault(); submit(text); }}>
      <label htmlFor="q" className="hidden">Question</label>
      <textarea id="q" ref={box} rows={started ? 1 : 2} maxLength={1000} placeholder="Ask about eligibility, dosing, endpoints, sample size…" value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(text); } }} />
      <div><label htmlFor="doc" className="hidden">Protocol</label><DocSelect id="doc" docs={docs} value={docId} onChange={setDocId} all={`All ${docs.filter((d) => d.state === "ready").length} protocols`} />
        {entry && entry.question === text.trim() && (entry.doc_id ?? "") === docId
          ? <button className="primary" disabled={!!busy}><RotateCw /> Ask again</button>
          : <button className="primary" disabled={!!busy || text.trim().length < 3}><ArrowUp /> Ask</button>}</div>
    </form>
    {!ready && !busy && <p className="hint">The local model is still loading. Saved answers and protocols are available now.</p>}
    {!started && <ul className="examples">{EXAMPLES.map((x) => <li key={x}><button onClick={() => submit(x)}>{x}</button></li>)}</ul>}
    {error && <Notice>{error}</Notice>}
    {busy && <div className="working" role="status"><p>Searching the protocols and checking quotes…{elapsed > 2 && ` ${elapsed}s`}</p><i /><i /><i /></div>}
    {entry && !busy && <><h1 className="asked">{entry.question}</h1><Answer entry={entry} docs={docs} /></>}
  </div>;
}
