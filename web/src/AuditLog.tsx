import { useEffect, useState } from "react";
import { Download, ShieldAlert, ShieldCheck } from "lucide-react";
import { Audit, call, download } from "./api";
import { Head, Notice, plural, when } from "./ui";

const EVENTS: Record<string, [string, (d: any) => string]> = {
  question_answered: ["Question answered", (d) => `${d.question}${d.outcome === "refusal" ? " (no supported answer)" : ""}`],
  change_proposed: ["Sent for review", (d) => d.summary],
  change_approved: ["Finding approved", (d) => `Finding ${d.proposal}, by ${d.by}`],
  change_rejected: ["Finding rejected", (d) => `Finding ${d.proposal}, by ${d.by}${d.note ? `: ${d.note}` : ""}`],
  document_ingested: ["Protocol added", (d) => d.doc_id],
  document_removed: ["Protocol removed", (d) => d.doc_id],
};

export function AuditLog() {
  const [data, setData] = useState<Audit | null>(null);
  const [kind, setKind] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { call<Audit>("/audit").then(setData).catch((e) => setError(e.message)); }, []);
  const save = () => call<Audit>("/audit?limit=100000").then((a) => download("audit-log.json", JSON.stringify(a, null, 2), "application/json")).catch((e) => setError(e.message));
  const rows = data?.entries.filter((e) => !kind || e.event === kind) ?? [];
  return <div className="page">
    <Head title="Audit log" actions={<button onClick={save} disabled={!data}><Download /> Export JSON</button>}>Every question, decision and protocol change, in order.</Head>
    {error && <Notice>{error}</Notice>}
    {data && <div className={`integrity ${data.intact ? "good" : "bad"}`}>{data.intact ? <ShieldCheck /> : <ShieldAlert />}<div><strong>{data.intact ? "No edits detected" : "An entry was changed or removed"}</strong><small>{plural(data.total, "entry").replace("entrys", "entries")}. Each one is linked to the one before it, so changing an earlier entry breaks the chain.</small></div></div>}
    <div className="toolbar"><label htmlFor="kind">Show</label><select id="kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All activity</option>{Object.entries(EVENTS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}</select>{data && data.total > data.entries.length && <small>Latest {data.entries.length}. Export for the full log.</small>}</div>
    {data && !rows.length && <p className="empty">Nothing of this kind yet.</p>}
    <ul className="list log">{rows.map((e) => { const detail = JSON.parse(e.detail), [label, text] = EVENTS[e.event] ?? [e.event, () => ""]; return <li key={e.id}><details><summary><strong>{label}</strong><span>{text(detail)}</span><small>{when(e.at)}</small></summary><pre>{JSON.stringify(detail, null, 2)}</pre></details></li>; })}</ul>
  </div>;
}
