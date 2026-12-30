import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { FileText, Search as SearchIcon } from "lucide-react";
import { Doc, Hit, call } from "./api";
import { go } from "./ui";

type Row = { key: string; to: string; title: string; side: string; snippet?: string; doc?: boolean };

/** The words that matched, joined up when they sit next to each other. */
function Snippet({ text }: { text: string }) {
  return <>{text.replace(/⟧(\s+)⟦/g, "$1").split(/(⟦[^⟧]*⟧)/).map((t, i) => t[0] === "⟦" ? <mark key={i}>{t.slice(1, -1)}</mark> : t)}</>;
}

export function QuickSearch({ docs, onClose }: { docs: Doc[]; onClose: () => void }) {
  const [text, setText] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [at, setAt] = useState(0);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null), list = useRef<HTMLUListElement>(null);
  const q = text.trim();
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    setAt(0); setError("");
    if (q.length < 2) { setHits(null); return; }
    const stop = new AbortController();
    const timer = setTimeout(() => call<Hit[]>(`/find?${new URLSearchParams({ q })}`, undefined, "GET", stop.signal)
      .then((h) => { if (!stop.signal.aborted) setHits(h); }).catch((e) => { if (!stop.signal.aborted) { setHits([]); setError(e.message); } }), 150);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [q]);

  const rows: Row[] = [
    ...docs.filter((d) => d.state === "ready" && (!q || `${d.id} ${d.title}`.toLowerCase().includes(q.toLowerCase()))).slice(0, q ? 3 : 10)
      .map((d) => ({ key: d.id, to: `/protocols/${d.id}`, title: d.title, side: d.id, doc: true })),
    ...(q.length < 2 ? [] : hits ?? []).map((h) => ({
      key: String(h.id), title: `${h.doc_id}, ${h.section}`, side: `page ${h.page_start}`, snippet: h.snippet,
      to: `/protocols/${h.doc_id}/read?${new URLSearchParams({ page: String(h.page_start), last: String(h.page_end), find: h.snippet.replace(/[⟦⟧]/g, "") })}` })),
  ];
  const open = (r?: Row) => { if (r) { dialog.current?.close(); go(r.to); } };
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: "nearest" }); }, [at]);
  function keys(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((n) => rows.length ? (n + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length : 0); }
    if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); open(rows[at]); }
  }
  return <dialog ref={dialog} className="quick" aria-label="Quick search" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
    <div className="quick-box"><SearchIcon /><input autoFocus type="text" role="combobox" aria-expanded={rows.length > 0} aria-controls="found" aria-activedescendant={rows[at] && `r${at}`} aria-label="Search every protocol" placeholder="Search every protocol" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keys} />
      <button className="link" onClick={() => dialog.current?.close()}>Close</button></div>
    <ul id="found" role="listbox" aria-label="Results" ref={list}>{rows.map((r, i) => <li key={r.key} id={`r${i}`} role="option" aria-selected={i === at} onMouseMove={() => setAt(i)} onClick={() => open(r)}>
      <div>{r.doc && <FileText />}<strong>{r.title}</strong><small>{r.side}</small></div>{r.snippet && <p><Snippet text={r.snippet} /></p>}</li>)}</ul>
    {q.length >= 2 && hits && !rows.length && <p className="none" role="status">{error || `Nothing contains "${q}".`}</p>}
    <footer><span>Finds exact words. Works while the model is loading.</span><span>Arrow keys to move, Enter to open</span></footer>
  </dialog>;
}
