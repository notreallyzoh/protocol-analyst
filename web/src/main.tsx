import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Calculator as CalcIcon, ClipboardCheck, FileText, MessageSquareText, Moon, Plus, ScrollText, Sun, Table2 } from "lucide-react";
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import { Doc, Proposal, Recent, call } from "./api";
import { Ask } from "./Ask";
import { AuditLog } from "./AuditLog";
import { Calculator } from "./Calculator";
import { Compare } from "./Compare";
import { Library, Protocol } from "./Library";
import { Review } from "./Review";
import { go, useStored } from "./ui";
import "./style.css";

const NAV = [["ask", "Ask", MessageSquareText], ["compare", "Compare", Table2], ["protocols", "Protocols", FileText], ["calculator", "Calculator", CalcIcon], ["review", "Review", ClipboardCheck], ["audit", "Audit log", ScrollText]] as const;

function useRoute() {
  const read = () => { const [path, query] = location.hash.replace(/^#\/?/, "").split("?"); const [page, id] = path.split("/"); return { page: page || "ask", id: id ? decodeURIComponent(id) : undefined, query: new URLSearchParams(query) }; };
  const [route, setRoute] = useState(read);
  useEffect(() => { const f = () => setRoute(read()); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return route;
}

function App() {
  const route = useRoute();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [status, setStatus] = useState<"starting" | "loading" | "ready">("starting");
  const [theme, setTheme] = useStored<"light" | "dark">("theme", matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  const loadDocs = useCallback(() => call<Doc[]>("/documents").then(setDocs).catch(() => {}), []);
  const loadRecent = useCallback(() => call<Recent[]>("/questions").then(setRecent).catch(() => {}), []);
  const loadWaiting = useCallback(() => call<Proposal[]>("/proposals").then((p) => setWaiting(p.filter((x) => x.status === "pending").length)).catch(() => {}), []);
  useEffect(() => { addEventListener("review-changed", loadWaiting); return () => removeEventListener("review-changed", loadWaiting); }, []);
  useEffect(() => {
    let timer: number, first = true, live = true;
    const check = async () => {
      let ready = false;
      try {
        ready = (await call<{ model_ready: boolean }>("/health")).model_ready;
        if (live) setStatus(ready ? "ready" : "loading");
        if (first) { first = false; loadDocs(); loadRecent(); loadWaiting(); }
      } catch { first = true; if (live) setStatus("starting"); }
      if (live) timer = window.setTimeout(check, ready ? 20000 : 4000);
    };
    check();
    return () => { live = false; clearTimeout(timer); };
  }, []);
  const reading = docs?.some((d) => d.state === "reading");
  useEffect(() => { if (!reading) return; const t = setInterval(loadDocs, 2500); return () => clearInterval(t); }, [reading]);

  const doc = route.page === "protocols" && route.id ? docs?.find((d) => d.id === route.id && d.state === "ready") : undefined;
  const title = doc?.id ?? NAV.find(([k]) => k === route.page)?.[1];
  useEffect(() => { document.title = title ? `${title} · Protocol Analyst` : "Protocol Analyst"; }, [title]);

  return <>
    <a className="skip" href="#content" onClick={(e) => { e.preventDefault(); document.getElementById("content")?.focus(); }}>Skip to content</a>
    <aside className="sidebar">
      <a className="brand" href="#/ask"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 7h22M5 25h15" /><path className="hl" d="M4 16h24" /></svg>Protocol Analyst</a>
      <nav aria-label="Main">{NAV.map(([key, label, Icon]) => <a key={key} href={`#/${key}`} aria-current={route.page === key ? "page" : undefined}><Icon /><span>{label}</span>{key === "review" && waiting > 0 && <b aria-label={`${waiting} waiting`}>{waiting}</b>}</a>)}</nav>
      <section className="recent"><header><h2>Recent questions</h2><button className="icon" aria-label="New question" onClick={() => go("/ask")}><Plus /></button></header>
        {recent.length ? <ul>{recent.slice(0, 40).map((r) => <li key={r.id}><a href={`#/ask/${r.id}`} title={r.question} aria-current={route.page === "ask" && route.id === String(r.id) ? "page" : undefined}>{r.question}<small>{r.doc_id ?? "All protocols"}</small></a></li>)}</ul> : <p>Your questions will be saved here.</p>}</section>
      <footer><p className={status} role="status"><i />{status === "ready" ? "Local model ready" : status === "loading" ? "Model is loading" : "Starting"}</p>
        <button className="icon" aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun /> : <Moon />}</button></footer>
    </aside>
    <main id="content" tabIndex={-1}>
      {!docs ? <p className="empty center">Starting Protocol Analyst…</p>
        : route.page === "compare" ? <Compare docs={docs} ready={status === "ready"} />
        : route.page === "protocols" ? (doc ? <Protocol doc={doc} refresh={() => { loadDocs(); loadRecent(); }} /> : <Library docs={docs} refresh={loadDocs} />)
        : route.page === "calculator" ? <Calculator docs={docs} />
        : route.page === "review" ? <Review docs={docs} />
        : route.page === "audit" ? <AuditLog />
        : <Ask docs={docs} id={route.id} preset={route.query.get("doc") ?? undefined} onAsked={loadRecent} ready={status === "ready"} />}
    </main>
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
