import { useEffect, useRef, useState } from "react";
import { Download, Play, Plus, Square, X } from "lucide-react";
import { Doc, Entry, call, downloadCsv } from "./api";
import { Answer, Dialog, Head, Notice, useStored } from "./ui";

const SUGGESTED = ["What is the primary endpoint?", "How many patients are planned?", "What ECOG performance status is allowed?", "What platelet count is required for eligibility?", "What is the primary objective?", "How long are patients followed for survival?"];
const MAX_COLUMNS = 6;
const keyOf = (question: string, doc: string) => `${doc}\n${question}`;

export function Compare({ docs, ready }: { docs: Doc[]; ready: boolean }) {
  const available = docs.filter((d) => d.state === "ready");
  const [columns, setColumns] = useStored<string[]>("compare-questions", SUGGESTED.slice(0, 3));
  const [excluded, setExcluded] = useStored<string[]>("compare-excluded", []);
  const [cells, setCells] = useState<Record<string, Entry>>({});
  const [running, setRunning] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number; started: number } | null>(null);
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState<Entry | null>(null);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const stop = useRef(false);
  const rows = available.filter((d) => !excluded.includes(d.id));
  const missing = rows.flatMap((d) => columns.map((q) => ({ q, d: d.id }))).filter(({ q, d }) => !cells[keyOf(q, d)]);

  useEffect(() => () => { stop.current = true; }, []);
  useEffect(() => {
    if (!available.length || !columns.length) return;
    call<Entry[]>("/questions/lookup", { questions: columns, doc_ids: available.map((d) => d.id) })
      .then((found) => setCells((old) => ({ ...Object.fromEntries(found.map((e) => [keyOf(e.question, e.doc_id!), e])), ...old }))).catch((e) => setError(e.message));
  }, [columns.join("\n"), available.map((d) => d.id).join()]);

  async function run() {
    const queue = [...missing], total = queue.length;
    stop.current = false; setError(""); setProgress({ done: 0, total, started: Date.now() });
    const worker = async () => {
      for (let job = queue.shift(); job && !stop.current; job = queue.shift()) {
        const key = keyOf(job.q, job.d);
        setRunning((r) => [...r, key]);
        try {
          const entry = await call<Entry>("/ask", { question: job.q, doc_id: job.d, in_table: true });
          setCells((c) => ({ ...c, [key]: entry }));
          setProgress((p) => p && { ...p, done: p.done + 1 });
        } catch (e) { stop.current = true; setError((e as Error).message); }
        setRunning((r) => r.filter((k) => k !== key));
      }
    };
    await Promise.all([worker(), worker()]); // two at a time keeps a laptop GPU responsive
    setProgress(null);
  }

  function add(question: string) {
    const q = question.trim();
    if (q.length < 3 || columns.length >= MAX_COLUMNS) return;
    if (!columns.includes(q)) setColumns([...columns, q]);
    setDraft("");
  }

  const minutes = progress && progress.done > 1 ? Math.ceil((Date.now() - progress.started) / progress.done * (progress.total - progress.done) / 60000) : 0;
  const summary = (e?: Entry) => !e ? "" : e.kind === "answer" ? e.claims!.map((c) => c.claim).join(" ") : e.kind === "refusal" ? "No supported answer" : "Calculation";
  const pagesOf = (e?: Entry) => [...new Set((e?.claims ?? []).map((c) => e!.passages[c.source - 1].page_start))].join("; ");
  const save = () => downloadCsv("protocol-comparison.csv", [
    ["Protocol", "Title", ...columns.flatMap((q) => [q, "Quote", "Page"])],
    ...rows.map((d) => [d.id, d.title, ...columns.flatMap((q) => { const e = cells[keyOf(q, d.id)]; return [e ? summary(e) : "Not asked", (e?.claims ?? []).map((c) => c.quote).join(" | "), pagesOf(e)]; })])]);

  return <div className="page full compare">
    <Head title="Compare protocols" actions={<>
      <button onClick={save} disabled={!Object.keys(cells).length}><Download /> Export CSV</button>
      {progress ? <button className="primary" onClick={() => { stop.current = true; }}><Square /> Stop ({progress.done}/{progress.total})</button>
        : <button className="primary" disabled={!missing.length || !ready} onClick={run}><Play /> {missing.length ? `Fill ${missing.length} empty` : "All filled"}</button>}
    </>}>{progress ? `Reading on this machine${minutes ? `, about ${minutes} min left` : ""}. Keep this page open; finished cells are saved.` : "Ask the same questions of every protocol. Select a cell to see its source."}</Head>
    <div className="toolbar">
      <form onSubmit={(e) => { e.preventDefault(); add(draft); }}><label htmlFor="col" className="hidden">New question</label>
        <input id="col" list="suggested" value={draft} maxLength={300} onChange={(e) => setDraft(e.target.value)} disabled={columns.length >= MAX_COLUMNS || !!progress} placeholder={columns.length >= MAX_COLUMNS ? `${MAX_COLUMNS} questions is the limit` : "Add a question as a column"} />
        <datalist id="suggested">{SUGGESTED.filter((s) => !columns.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>
        <button disabled={draft.trim().length < 3 || !!progress}><Plus /> Add</button></form>
      <button onClick={() => setPicking(true)} disabled={!!progress}>{rows.length} of {available.length} protocols</button>
      {error && <Notice>{error}</Notice>}
    </div>
    {!columns.length ? <p className="empty">Add a question to start a comparison.</p> : !rows.length ? <p className="empty">Choose at least one protocol to compare.</p> : <div className="tablewrap" tabIndex={0} aria-label="Comparison table"><table className="matrix">
      <thead><tr><th scope="col">Protocol</th>{columns.map((q) => <th scope="col" key={q}><div>{q}<button className="icon" disabled={!!progress} aria-label={`Remove column: ${q}`} onClick={() => setColumns(columns.filter((c) => c !== q))}><X /></button></div></th>)}</tr></thead>
      <tbody>{rows.map((d) => <tr key={d.id}><th scope="row"><a href={`#/protocols/${d.id}`}>{d.id}</a><small>{d.title}</small></th>
        {columns.map((q) => { const key = keyOf(q, d.id), e = cells[key]; return <td key={q}>
          {running.includes(key) ? <span className="reading">Reading…</span> : e ? <button className={e.kind} onClick={() => setOpen(e)}><span>{summary(e)}</span>{e.kind === "answer" && <small>Page {pagesOf(e)}</small>}</button> : <span className="blank">Not asked</span>}</td>; })}</tr>)}</tbody>
    </table></div>}
    {open && <Dialog wide title={open.question} onClose={() => setOpen(null)}><Answer entry={open} docs={docs} /></Dialog>}
    {picking && <Dialog title="Protocols to compare" onClose={() => setPicking(false)}>
      <div className="actions"><button onClick={() => setExcluded([])}>Select all</button><button onClick={() => setExcluded(available.map((d) => d.id))}>Clear</button></div>
      <ul className="picklist">{available.map((d) => <li key={d.id}><label><input type="checkbox" checked={!excluded.includes(d.id)} onChange={(e) => setExcluded(e.target.checked ? excluded.filter((x) => x !== d.id) : [...excluded, d.id])} /><span>{d.id}<small>{d.title}</small></span></label></li>)}</ul></Dialog>}
  </div>;
}
