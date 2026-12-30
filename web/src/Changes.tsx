import { useEffect, useState } from "react";
import { Download, Upload } from "lucide-react";
import { Change, Changes as Result, Doc, Part, call, downloadCsv } from "./api";
import { AddProtocol } from "./Library";
import { DocSelect, Notice, plural } from "./ui";

const trial = (id: string) => id.replace(/-v\d+$/, "");
const plain = (parts: Part[]) => parts.map(([, t]) => t).join(" ");
const KINDS = { changed: "", added: "New section", removed: "Section removed" };

function Side({ parts, removed }: { parts: Part[]; removed?: boolean }) {
  return <p>{parts.map(([changed, text], i) => <span key={i}>{i > 0 && " "}{!changed ? text : removed ? <del>{text}</del> : <ins>{text}</ins>}</span>)}</p>;
}

function Card({ c, older, newer }: { c: Change; older: Doc; newer: Doc }) {
  const link = (d: Doc, page: number | null) => page && <a href={`#/protocols/${d.id}/read?page=${page}`}>Page {page}</a>;
  const side = (d: Doc, name: string, parts: Part[], page: number | null, removed?: boolean) => <div><header><small>{name}</small>{link(d, page)}</header>{parts.length ? <Side parts={parts} removed={removed} /> : <p className="blank">Not in this version</p>}</div>;
  return <article className="change"><header><h3>{c.section}</h3>{KINDS[c.kind] && <b>{KINDS[c.kind]}</b>}{c.numbers && c.kind === "changed" && <b>Numbers changed</b>}{c.was && <small>Was: {c.was}</small>}</header>
    <div>{side(older, "Older version", c.old, c.old_page, true)}{side(newer, "Newer version", c.new, c.new_page)}</div></article>;
}

export function Changes({ doc, docs, refresh }: { doc: Doc; docs: Doc[]; refresh: () => void }) {
  const family = docs.filter((d) => d.state === "ready" && d.id !== doc.id && trial(d.id) === trial(doc.id)).map((d) => d.id).sort();
  const isBase = doc.id === trial(doc.id);
  const [older, setOlder] = useState(isBase && family.length ? doc.id : family.at(-1) ?? "");
  const [newer, setNewer] = useState(isBase && family.length ? family.at(-1)! : doc.id);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [numbers, setNumbers] = useState(false);
  const [limit, setLimit] = useState(40);
  const [adding, setAdding] = useState(false);
  const a = docs.find((d) => d.id === older), b = docs.find((d) => d.id === newer);
  useEffect(() => {
    setResult(null); setError(""); setLimit(40);
    if (!older || !newer) return;
    let live = true;
    call<Result>(`/changes?${new URLSearchParams({ old: older, new: newer })}`).then((r) => live && setResult(r)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [older, newer]);
  const shown = result?.changes.filter((c) => !numbers || c.numbers) ?? [];
  const save = () => downloadCsv(`changes-${older}-to-${newer}.csv`, [["Section", "Type", "Numbers changed", "Older text", "Older page", "Newer text", "Newer page"],
    ...shown.map((c) => [c.section, c.kind, c.numbers ? "Yes" : "No", plain(c.old), c.old_page, plain(c.new), c.new_page])]);
  return <div className="changes">
    <h2 className="hidden">What changed</h2>
    <div className="pickers"><div><label htmlFor="older">Older version</label><DocSelect id="older" docs={docs} value={older} onChange={setOlder} all="Choose a version" /></div>
      <div><label htmlFor="newer">Newer version</label><DocSelect id="newer" docs={docs} value={newer} onChange={setNewer} all="Choose a version" /></div>
      <button onClick={() => setAdding(true)}><Upload /> Add a version</button></div>
    {error && <Notice>{error}</Notice>}
    {!older || !newer ? <p className="empty">Only one version of this protocol is in your library. Add the other one, or choose any two protocols above.</p>
      : !result ? !error && <p className="empty reading" role="status">Comparing the two documents…</p>
      : !result.related ? <Notice>These two don't look like versions of the same protocol. Only {(result.same * 100).toFixed(1)}% of their sentences match.</Notice>
      : !result.changes.length ? <p className="empty">The wording is the same in both. Figures and images aren't compared.</p>
      : <><div className="toolbar"><p className="hint"><strong role="status">{plural(shown.length, "change")}.</strong> Compared word by word, without the AI. <del>Struck-through words</del> were removed and <ins>bold words</ins> were added. Figures and images aren't compared.</p>
          <label className="check"><input type="checkbox" checked={numbers} onChange={(e) => setNumbers(e.target.checked)} /> Only where numbers changed</label>
          <button onClick={save} disabled={!shown.length}><Download /> Export CSV</button></div>
        {shown.slice(0, limit).map((c, i) => <Card key={i} c={c} older={a!} newer={b!} />)}
        {!shown.length && <p className="empty">No numbers changed.</p>}
        {shown.length > limit && <button onClick={() => setLimit(limit + 40)}>Show {Math.min(40, shown.length - limit)} more</button>}</>}
    {adding && <AddProtocol onClose={() => setAdding(false)} onAdded={refresh} />}
  </div>;
}
