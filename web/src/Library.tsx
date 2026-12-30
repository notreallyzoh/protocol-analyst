import { FormEvent, useEffect, useState } from "react";
import { MessageSquareText, Trash2, Upload } from "lucide-react";
import { Ask } from "./Ask";
import { Brief } from "./Brief";
import { Changes } from "./Changes";
import { Doc, Located, call } from "./api";
import { Dialog, Head, Notice, PageView, go, plural } from "./ui";

export function AddProtocol({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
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
      {d.state === "ready" && <button onClick={() => go(`/protocols/${d.id}`)}><MessageSquareText /> Ask</button>}</li>)}</ul>}
    {adding && <AddProtocol onClose={() => setAdding(false)} onAdded={refresh} />}
  </div>;
}

const TABS = [["ask", "Ask"], ["brief", "Brief"], ["changes", "What changed"], ["read", "Read"]] as const;

/** Everything about one protocol: ask, brief, compare versions, read. */
export function Protocol({ doc, docs, tab, id, query, ready, refresh }: { doc: Doc; docs: Doc[]; tab: string; id?: string; query: URLSearchParams; ready: boolean; refresh: () => void }) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const remove = () => call(`/documents/${doc.id}`, undefined, "DELETE").then(() => { refresh(); go("/protocols"); }).catch((e) => { setError(e.message); setRemoving(false); });
  return <>
    <div className="workspace"><div>
      <Head title={doc.title} actions={doc.uploaded && <button onClick={() => setRemoving(true)}><Trash2 /> Remove</button>}>{doc.id} · {plural(doc.pages, "page")}{doc.uploaded && " · Added by you"}</Head>
      <nav aria-label="Protocol">{TABS.map(([key, label]) => <a key={key} href={`#/protocols/${doc.id}${key === "ask" ? "" : `/${key}`}`} aria-current={tab === key ? "page" : undefined}>{label}</a>)}</nav></div></div>
    <div className="page">
      {error && <Notice>{error}</Notice>}
      {tab === "brief" ? <Brief key={doc.id} doc={doc} docs={docs} ready={ready} />
        : tab === "changes" ? <Changes key={doc.id} doc={doc} docs={docs} refresh={refresh} />
        : tab === "read" ? <Read key={doc.id} doc={doc} query={query} />
        : <Ask key={doc.id} docs={docs} only={doc} id={id} onAsked={refresh} />}
    </div>
    {removing && <Dialog title="Remove this protocol?" onClose={() => setRemoving(false)}><div className="stack"><p>This deletes the PDF and its saved questions from this machine. Findings already sent for review and the audit log are kept.</p><button className="danger" onClick={remove}>Remove protocol</button></div></Dialog>}
  </>;
}

function Read({ doc, query }: { doc: Doc; query: URLSearchParams }) {
  const first = Math.min(doc.pages, Math.max(1, Number(query.get("page")) || 1)), last = Number(query.get("last")) || first, find = query.get("find") ?? "";
  const [sections, setSections] = useState<{ title: string; page: number }[]>([]);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(first);
  const [spot, setSpot] = useState<Located | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { call<typeof sections>(`/documents/${doc.id}/sections`).then(setSections).catch((e) => setError(e.message)); }, [doc.id]);
  useEffect(() => {
    let live = true;
    setPage(first); setSpot(null);
    if (find) call<Located>(`/documents/${doc.id}/locate?${new URLSearchParams({ quote: find, first: String(first), last: String(last) })}`).then((s) => { if (live) { setSpot(s); setPage(s.page); } }).catch(() => {});
    return () => { live = false; };
  }, [first, last, find]);
  const shown = sections.filter((s) => s.title.toLowerCase().includes(filter.toLowerCase()));
  return <div className="columns">{error && <Notice>{error}</Notice>}<nav aria-label="Sections"><label htmlFor="sec" className="hidden">Find a section</label><input id="sec" type="search" placeholder="Find a section" value={filter} onChange={(e) => setFilter(e.target.value)} />
    <ul>{shown.map((s) => <li key={s.title}><button onClick={() => setPage(s.page)}><span>{s.title}</span><small>{s.page}</small></button></li>)}</ul></nav>
    <PageView docId={doc.id} pages={doc.pages} page={page} boxes={spot?.page === page ? spot.boxes : NONE} onPage={setPage} /></div>;
}
const NONE: never[] = [];
