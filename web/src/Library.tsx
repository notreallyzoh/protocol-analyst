import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, MessageSquareText, Trash2, Upload } from "lucide-react";
import { Doc, call } from "./api";
import { Dialog, Head, Notice, PageView, go, plural } from "./ui";

function AddProtocol({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pick = (f?: File) => { if (!f) return; setFile(f); setError(""); if (!title) setTitle(f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ")); };
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true); setError("");
    try { await call(`/documents?${new URLSearchParams({ name: file.name, title: title.trim() })}`, file); onAdded(); onClose(); }
    catch (x) { setError((x as Error).message); setBusy(false); }
  }
  return <Dialog title="Add a protocol" onClose={onClose}><form className="stack" onSubmit={submit}>
    <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}>
      <Upload /><strong>{file ? file.name : "Choose a PDF or drop it here"}</strong><small>Up to 50 MB and 600 pages. It stays on this machine.</small>
      <input type="file" accept="application/pdf,.pdf" onChange={(e) => pick(e.target.files?.[0])} /></label>
    <label htmlFor="title">Title</label><input id="title" value={title} minLength={3} maxLength={300} required onChange={(e) => setTitle(e.target.value)} />
    {error && <Notice>{error}</Notice>}
    <button className="primary" disabled={!file || busy || title.trim().length < 3}>{busy ? "Checking…" : "Add protocol"}</button>
  </form></Dialog>;
}

export function Library({ docs, refresh }: { docs: Doc[]; refresh: () => void }) {
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const shown = docs.filter((d) => `${d.id} ${d.title}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const dismiss = (id: string) => call(`/documents/${id}`, undefined, "DELETE").then(refresh, refresh);
  return <div className="page">
    <Head title="Protocols" actions={<button className="primary" onClick={() => setAdding(true)}><Upload /> Add protocol</button>}>{plural(docs.filter((d) => d.state === "ready").length, "protocol")} ready to search, stored on this machine.</Head>
    <label htmlFor="find" className="hidden">Find a protocol</label><input id="find" type="search" placeholder="Find by trial ID or title" value={filter} onChange={(e) => setFilter(e.target.value)} />
    {!shown.length ? <p className="empty">{filter ? `No protocol matches "${filter}".` : "No protocols yet. Add a PDF to begin."}</p> : <ul className="list">{shown.map((d) => <li key={d.id}>
      {d.state === "ready" ? <a href={`#/protocols/${d.id}`}><strong>{d.title}</strong><small>{d.id} · {plural(d.pages, "page")}{d.uploaded && " · Added by you"}</small></a>
        : <div><strong>{d.title}</strong>{d.state === "reading" ? <small className="reading">Reading {plural(d.pages, "page")}. This can take a minute.</small> : <small className="bad">{d.error}</small>}</div>}
      {d.state === "failed" && <button onClick={() => dismiss(d.id)}>Dismiss</button>}
      {d.state === "ready" && <button onClick={() => go(`/ask?doc=${d.id}`)}><MessageSquareText /> Ask</button>}</li>)}</ul>}
    {adding && <AddProtocol onClose={() => setAdding(false)} onAdded={refresh} />}
  </div>;
}

export function Protocol({ doc, refresh }: { doc: Doc; refresh: () => void }) {
  const [sections, setSections] = useState<{ title: string; page: number }[]>([]);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setPage(1); call<typeof sections>(`/documents/${doc.id}/sections`).then(setSections).catch((e) => setError(e.message)); }, [doc.id]);
  const remove = () => call(`/documents/${doc.id}`, undefined, "DELETE").then(() => { refresh(); go("/protocols"); }).catch((e) => { setError(e.message); setRemoving(false); });
  const shown = sections.filter((s) => s.title.toLowerCase().includes(filter.toLowerCase()));
  return <div className="page full reader">
    <a className="back" href="#/protocols"><ArrowLeft /> Protocols</a>
    <Head title={doc.title} actions={<>{doc.uploaded && <button onClick={() => setRemoving(true)}><Trash2 /> Remove</button>}<button className="primary" onClick={() => go(`/ask?doc=${doc.id}`)}><MessageSquareText /> Ask about this</button></>}>{doc.id} · {plural(doc.pages, "page")}</Head>
    {error && <Notice>{error}</Notice>}
    <div className="columns"><nav aria-label="Sections"><label htmlFor="sec" className="hidden">Find a section</label><input id="sec" type="search" placeholder="Find a section" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <ul>{shown.map((s) => <li key={s.title}><button onClick={() => setPage(s.page)}><span>{s.title}</span><small>{s.page}</small></button></li>)}</ul></nav>
      <PageView docId={doc.id} pages={doc.pages} page={page} boxes={NONE} onPage={setPage} /></div>
    {removing && <Dialog title="Remove this protocol?" onClose={() => setRemoving(false)}><div className="stack"><p>This deletes the PDF and its saved questions from this machine. Findings already sent for review and the audit log are kept.</p><button className="danger" onClick={remove}>Remove protocol</button></div></Dialog>}
  </div>;
}
const NONE: never[] = [];
