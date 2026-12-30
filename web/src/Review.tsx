import { useEffect, useState } from "react";
import { Check, Download, X } from "lucide-react";
import { Claim, Doc, Passage, Proposal, call, downloadCsv } from "./api";
import { Calculation, Dialog, Head, Notice, SourcePanel, useStored, when } from "./ui";

const TABS = ["pending", "approved", "rejected"] as const;
const NAMES = { pending: "To review", approved: "Approved", rejected: "Rejected" };

export function Review({ docs }: { docs: Doc[] }) {
  const [items, setItems] = useState<Proposal[] | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("pending");
  const [name, setName] = useStored("reviewer", "");
  const [rejecting, setRejecting] = useState<Proposal | null>(null);
  const [note, setNote] = useState("");
  const [source, setSource] = useState<{ passage: Passage; quote: string } | null>(null);
  const [error, setError] = useState("");
  const load = () => call<Proposal[]>("/proposals").then(setItems).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const decide = (p: Proposal, decision: string, why?: string) => call(`/proposals/${p.id}/decision`, { decision, decided_by: name.trim(), note: why || null })
    .then(() => { setError(""); window.dispatchEvent(new Event("review-changed")); }).catch((e) => setError(e.message)).finally(() => { setRejecting(null); setNote(""); load(); });
  const shown = items?.filter((p) => p.status === tab) ?? [];
  const pageOf = (p: Proposal, i: number) => p.payload.sources?.[i];
  const view = (p: Proposal, c: Claim, i: number) => { const s = pageOf(p, i)!; setSource({ quote: c.quote, passage: { ...s, id: 0, title: docs.find((d) => d.id === s.doc_id)?.title ?? "", text: c.quote } }); };
  const save = () => downloadCsv("approved-findings.csv", [["Protocol", "Question", "Finding", "Quote", "Page", "Approved by", "Approved at"],
    ...(items ?? []).filter((p) => p.status === "approved").flatMap((p) => p.payload.claims.length
      ? p.payload.claims.map((c, i) => [p.doc_id, p.summary, c.claim, c.quote, pageOf(p, i)?.page_start, p.decided_by, p.decided_at])
      : [[p.doc_id, p.summary, JSON.stringify(p.payload.result), "", "", p.decided_by, p.decided_at]])]);
  return <div className="page">
    <Head title="Review" actions={<button onClick={save} disabled={!items?.some((p) => p.status === "approved")}><Download /> Export approved</button>}>Findings become part of the record only after a person approves them.</Head>
    <div className="toolbar"><div className="segmented" role="group" aria-label="Status">{TABS.map((t) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{NAMES[t]} {items && <small>{items.filter((p) => p.status === t).length}</small>}</button>)}</div>
      <div className="who"><label htmlFor="who">Reviewing as</label><input id="who" value={name} maxLength={100} placeholder="Your name" onChange={(e) => setName(e.target.value)} /></div></div>
    {error && <Notice>{error}</Notice>}
    {tab === "pending" && !!shown.length && !name.trim() && <Notice>Enter your name to approve or reject. It's recorded in the audit log.</Notice>}
    {items && !shown.length && <p className="empty">{tab === "pending" ? "Nothing is waiting. Use \"Send for review\" under an answer or calculation." : `No ${tab} findings yet.`}</p>}
    <ul className="cards">{shown.map((p) => <li key={p.id}>
      <header><h2>{p.summary}</h2><small>{p.doc_id} · Sent {when(p.created_at)}</small></header>
      {p.payload.claims.map((c, i) => <div className="finding" key={i}><strong>{c.claim}</strong><q>{c.quote}</q>{pageOf(p, i) && docs.some((d) => d.id === pageOf(p, i)!.doc_id) && <button className="link" onClick={() => view(p, c, i)}>View on page {pageOf(p, i)!.page_start}</button>}</div>)}
      {p.payload.result && <Calculation result={p.payload.result} inputs={p.payload.inputs} />}
      {p.status === "pending" ? <footer><button className="primary" disabled={!name.trim()} onClick={() => decide(p, "approved")}><Check /> Approve</button><button disabled={!name.trim()} onClick={() => setRejecting(p)}><X /> Reject</button></footer>
        : <footer className={p.status}><span>{NAMES[p.status]} by {p.decided_by}{p.decided_at && `, ${when(p.decided_at)}`}</span>{p.note && <q>{p.note}</q>}</footer>}
    </li>)}</ul>
    {rejecting && <Dialog title="Reject this finding" onClose={() => setRejecting(null)}><form className="stack" onSubmit={(e) => { e.preventDefault(); decide(rejecting, "rejected", note.trim()); }}><p>{rejecting.summary}</p><label htmlFor="why">Reason (optional)</label><textarea id="why" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /><button className="danger">Reject finding</button></form></Dialog>}
    {source && <Dialog wide title="Source" onClose={() => setSource(null)}><SourcePanel passage={source.passage} quote={source.quote} docs={docs} /></Dialog>}
  </div>;
}
