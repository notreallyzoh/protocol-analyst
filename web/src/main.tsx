import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Calculator as CalcIcon, ClipboardCheck, FileText, House, Menu, Moon, ScrollText, Search, Sun, Table2 } from "lucide-react";
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import { Doc, Proposal, Recent, call } from "./api";
import { Ask } from "./Ask";
import { AuditLog } from "./AuditLog";
import { Calculator } from "./Calculator";
import { Compare } from "./Compare";
import { Home } from "./Home";
import { Library, Protocol } from "./Library";
import { Review } from "./Review";
import { QuickSearch } from "./Search";
import { useStored } from "./ui";
import "./style.css";

const NAV = [["home", "Home", House], ["protocols", "Protocols", FileText], ["compare", "Compare", Table2], ["calculator", "Calculator", CalcIcon], ["review", "Review", ClipboardCheck], ["audit", "Audit log", ScrollText]] as const;
const TUCKED = ["calculator", "audit"]; // behind More on a phone

function useRoute() {
  const read = () => { const [path, query] = location.hash.replace(/^#\/?/, "").split("?"); const [page, id, tab, sub] = path.split("/").map(decodeURIComponent); return { page: page || "home", id: id || undefined, tab: tab || "ask", sub, query: new URLSearchParams(query) }; };
  const [route, setRoute] = useState(read);
  useEffect(() => { const f = () => { setRoute(read()); scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return route;
}

function App() {
  const route = useRoute();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [searching, setSearching] = useState(false);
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
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); if (!document.querySelector("dialog[open]")) setSearching(true); } };
    addEventListener("keydown", f); return () => removeEventListener("keydown", f);
  }, []);
  const reading = docs?.some((d) => d.state === "reading");
  useEffect(() => { if (!reading) return; const t = setInterval(loadDocs, 2500); return () => clearInterval(t); }, [reading]);

  const doc = route.page === "protocols" && route.id ? docs?.find((d) => d.id === route.id && d.state === "ready") : undefined;
  const page = route.page === "ask" ? "home" : route.page;
  const title = doc?.id ?? NAV.find(([k]) => k === page)?.[1];
  useEffect(() => { document.title = title ? `${title} · Protocol Analyst` : "Protocol Analyst"; }, [title]);
  const ready = status === "ready", refresh = () => { loadDocs(); loadRecent(); };

  return <>
    <a className="skip" href="#content" onClick={(e) => { e.preventDefault(); document.getElementById("content")?.focus(); }}>Skip to content</a>
    <header className="topbar"><div>
      <a className="brand" href="#/"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 7h22M5 25h15" /><path className="hl" d="M4 16h24" /></svg>Protocol Analyst</a>
      <nav aria-label="Main">{NAV.map(([key, label, Icon]) => <a key={key} className={TUCKED.includes(key) ? "tucked" : ""} href={key === "home" ? "#/" : `#/${key}`} aria-current={page === key ? "page" : undefined}><Icon /><span>{label}</span>{key === "review" && waiting > 0 && <b aria-label={`${waiting} waiting`}>{waiting}</b>}</a>)}
        <a className="more" href="#/more" aria-current={page === "more" || TUCKED.includes(page) ? "page" : undefined}><Menu /><span>More</span></a></nav>
      <button className="search" onClick={() => setSearching(true)}><Search /><span>Search</span><kbd>Ctrl K</kbd></button>
      <button className="icon" aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun /> : <Moon />}</button>
    </div></header>
    <main id="content" tabIndex={-1}>
      {docs && !ready && <p className="strip" role="status">The local model is loading, which can take a few minutes. Search, saved answers and protocols work now.</p>}
      {!docs ? <p className="empty center">Starting Protocol Analyst…</p>
        : page === "compare" ? <Compare docs={docs} ready={ready} />
        : page === "protocols" ? (doc ? <Protocol doc={doc} docs={docs} tab={route.tab} id={route.sub} query={route.query} ready={ready} refresh={refresh} /> : <Library docs={docs} refresh={loadDocs} />)
        : page === "calculator" ? <Calculator docs={docs} />
        : page === "review" ? <Review docs={docs} />
        : page === "audit" ? <AuditLog />
        : page === "more" ? <div className="page"><h1>More</h1><ul className="rows">{NAV.filter(([k]) => TUCKED.includes(k)).map(([k, label]) => <li key={k}><a href={`#/${k}`}><strong>{label}</strong></a></li>)}</ul></div>
        : <div className="page home">{route.page === "ask" && route.id ? <Ask docs={docs} id={route.id} onAsked={loadRecent} /> : <Home docs={docs} recent={recent} onAsked={loadRecent} />}</div>}
    </main>
    {searching && <QuickSearch docs={docs ?? []} onClose={() => setSearching(false)} />}
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
