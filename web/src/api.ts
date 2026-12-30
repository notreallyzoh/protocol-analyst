export type Doc = { id: string; title: string; pages: number };
export type Passage = { id: number; doc_id: string; title: string; section: string; page_start: number; page_end: number; text: string };
export type Claim = { source: number; quote: string; claim: string; problem?: string };
export type Design = { r1: number; n1: number; r: number; n: number; pet0: number; en0: number; alpha: number; power: number };
export type CalcResult = { method: string; optimal?: Design; minimax?: Design; hazard_ratio?: number; events?: number; event_probability?: number; n?: number };
export type Reply = {
  kind: "answer" | "refusal" | "calculation"; tool: string; seconds: number; reason?: string;
  claims?: Claim[]; dropped?: Claim[]; passages: Passage[];
  inputs?: Record<string, number>; assumed?: Record<string, number>; result?: CalcResult;
};
export type Proposal = { id: number; doc_id: string; summary: string; payload: { claims: Claim[]; result: CalcResult | null }; status: "pending" | "approved" | "rejected"; decided_by: string | null; created_at: string };
export type Audit = { intact: boolean; entries: { id: number; at: string; event: string; detail: string }[] };

export async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.json().then((j) => j.detail).catch(() => null);
    throw new Error(typeof detail === "string" ? detail : `Request failed (${res.status})`);
  }
  return res.json();
}
