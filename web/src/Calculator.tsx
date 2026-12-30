import { FormEvent, useState } from "react";
import { CalcResult, Doc, call } from "./api";
import { Calculation, DocSelect, Head, LABELS, Notice, SendForReview } from "./ui";

const TOOLS = {
  simon_two_stage: { name: "Two-stage response trial", about: "Simon's design for a single-arm trial that measures tumour response and can stop early.", fields: { p0: "10", p1: "30", alpha: "0.05", power: "80" } },
  single_arm_survival: { name: "Single-arm survival trial", about: "Compares median survival with a historical figure. Assumes exponential survival, steady accrual and no dropout.", fields: { median0: "6", median1: "9", accrual: "12", follow_up: "12", alpha: "0.05", power: "80" } },
} as const;
type Tool = keyof typeof TOOLS;
const PERCENT = ["p0", "p1", "power"], MONTHS = ["median0", "median1", "accrual", "follow_up"];

export function Calculator({ docs }: { docs: Doc[] }) {
  const [tool, setTool] = useState<Tool>("simon_two_stage");
  const [values, setValues] = useState<Record<string, string>>({ ...TOOLS.simon_two_stage.fields });
  const [done, setDone] = useState<{ inputs: Record<string, number>; result: CalcResult; tool: Tool } | null>(null);
  const [docId, setDocId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pick = (t: Tool) => { setTool(t); setValues({ ...TOOLS[t].fields }); setDone(null); setError(""); };
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setDone(null);
    const inputs = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, PERCENT.includes(k) ? Number((Number(v) / 100).toPrecision(12)) : Number(v)]));
    try { setDone(await call("/calculate", { tool, inputs })); } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }
  const title = done && `${TOOLS[done.tool].name}: ${done.tool === "simon_two_stage" ? `p0 ${values.p0}%, p1 ${values.p1}%` : `median ${values.median0} vs ${values.median1} months`}, alpha ${values.alpha}, power ${values.power}%`;
  return <div className="page">
    <Head title="Sample size calculator">Exact, tested calculations. The language model isn't involved.</Head>
    <div className="segmented" role="group" aria-label="Trial type">{(Object.keys(TOOLS) as Tool[]).map((t) => <button key={t} aria-pressed={tool === t} onClick={() => pick(t)}>{TOOLS[t].name}</button>)}</div>
    <p className="hint">{TOOLS[tool].about}</p>
    <form className="fields" onSubmit={submit}>
      {Object.keys(TOOLS[tool].fields).map((k) => <div key={k}><label htmlFor={k}>{LABELS[k]}</label><div className="unit"><input id={k} type="number" inputMode="decimal" step="any" min="0" required value={values[k] ?? ""} onChange={(e) => { setValues({ ...values, [k]: e.target.value }); setDone(null); }} />{PERCENT.includes(k) ? <span>%</span> : MONTHS.includes(k) && <span>months</span>}</div></div>)}
      <button className="primary" disabled={busy}>{busy ? "Calculating…" : "Calculate"}</button>
    </form>
    {error && <Notice>{error}</Notice>}
    {done && <><Calculation result={done.result} inputs={done.inputs} />
      <div className="attach"><label htmlFor="for">Record this against a protocol</label><DocSelect id="for" docs={docs} value={docId} onChange={setDocId} />
        <Attach key={docId} question={title!} docId={docId} done={done} /></div></>}
  </div>;
}

function Attach({ question, docId, done }: { question: string; docId: string; done: { inputs: Record<string, number>; result: CalcResult } }) {
  const [entry] = useState({ question, doc_id: docId || null, claims: [], passages: [], inputs: done.inputs, result: done.result });
  return <SendForReview entry={entry} />;
}
