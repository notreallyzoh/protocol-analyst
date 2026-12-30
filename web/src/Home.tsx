import { useState } from "react";
import { Doc, Recent } from "./api";
import { Ask } from "./Ask";
import { plural, questionLink } from "./ui";

export function Home({ docs, recent, onAsked }: { docs: Doc[]; recent: Recent[]; onAsked: () => void }) {
  const [all, setAll] = useState(false);
  const ready = docs.filter((d) => d.state === "ready");
  const answer = (r: Recent) => r.kind === "refusal" ? "No supported answer" : r.kind === "calculation" ? "Sample size calculated" : r.claim;
  return <Ask docs={docs} onAsked={onAsked}><div className="overview">
    <section><h2>Recent questions</h2>
      {recent.length ? <ul className="rows">{recent.slice(0, all ? 200 : 6).map((r) => <li key={r.id}><a href={`#${questionLink(r)}`}><span><strong>{r.question}</strong><small>{r.doc_id ?? "All protocols"}</small></span><span className={r.kind}>{answer(r)}</span></a></li>)}</ul> : <p className="hint">Your questions will be saved here.</p>}
      {recent.length > 6 && <button className="link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${recent.length}`}</button>}</section>
    <section><h2>Your protocols</h2>
      <ul className="rows">{ready.slice(0, 6).map((d) => <li key={d.id}><a href={`#/protocols/${d.id}`}><span><strong>{d.title}</strong><small>{d.id} · {plural(d.pages, "page")}{d.uploaded && " · Added by you"}</small></span></a></li>)}</ul>
      <a href="#/protocols">{ready.length > 6 ? `See all ${ready.length} protocols` : "Manage protocols"}</a></section>
  </div></Ask>;
}
