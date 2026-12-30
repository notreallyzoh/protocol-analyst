export type Doc = { id: string; title: string; pages: number; uploaded: boolean; state: "ready" | "reading" | "failed"; error: string | null };
export type Passage = { id: number; doc_id: string; title: string; section: string; page_start: number; page_end: number; text: string };
export type Claim = { source: number; quote: string; claim: string; problem?: string };
export type Design = { r1: number; n1: number; r: number; n: number; pet0: number; en0: number; alpha: number; power: number };
export type CalcResult = { method: string; optimal?: Design; minimax?: Design; hazard_ratio?: number; events?: number; event_probability?: number; n?: number };
export type Kind = "answer" | "refusal" | "calculation";
export type Entry = {
  id: number; question: string; doc_id: string | null; created_at: string;
  kind: Kind; tool: string; seconds: number; reason?: string;
  claims?: Claim[]; dropped?: Claim[]; passages: Passage[];
  inputs?: Record<string, number>; assumed?: Record<string, number>; result?: CalcResult;
};
export type Recent = { id: number; question: string; doc_id: string | null; kind: Kind; claim: string | null; created_at: string };
export type Hit = { id: number; doc_id: string; title: string; section: string; page_start: number; page_end: number; snippet: string };
export type Part = [boolean, string];
export type Change = { section: string; was: string | null; kind: "changed" | "added" | "removed"; old: Part[]; new: Part[]; old_page: number | null; new_page: number | null; numbers: boolean };
export type Changes = { related: boolean; same: number; changes: Change[] };
export type Source = { doc_id: string; section: string; page_start: number; page_end: number };
export type Proposal = {
  id: number; doc_id: string; summary: string; status: "pending" | "approved" | "rejected";
  payload: { claims: Claim[]; sources?: Source[]; inputs?: Record<string, number>; result: CalcResult | null };
  decided_by: string | null; decided_at: string | null; note: string | null; created_at: string;
};
export type Audit = { intact: boolean; total: number; entries: { id: number; at: string; event: string; detail: string }[] };
export type Located = { page: number; boxes: { x: number; y: number; w: number; h: number }[] };

export async function call<T>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST", signal?: AbortSignal): Promise<T> {
  const raw = body instanceof Blob;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, signal, body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      headers: body === undefined ? undefined : { "Content-Type": raw ? "application/pdf" : "application/json" },
    });
  } catch { throw new Error("The app can't be reached. Check that it's still running."); }
  if (!res.ok) {
    const detail = await res.json().then((j) => j.detail).catch(() => null);
    throw new Error(typeof detail === "string" ? detail : res.status >= 502 ? "The app is still starting. Try again in a moment." : `Request failed (${res.status})`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

/** Quotes every cell, and stops spreadsheets from running a cell as a formula. */
export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    const s = String(v ?? "");
    return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replaceAll('"', '""')}"`;
  };
  download(name, "\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n"), "text/csv");
}

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
