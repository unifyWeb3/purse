import { MAX_WINNERS, SECRET_KEY, type WinnerInput } from "./winnerList";

/** What was typed on the new run page. It survives a reload of the tab, and holds no claim links. */
export interface Draft {
  name: string;
  rows: (WinnerInput & { days: number })[];
}

export const CLAIM_DAYS = [1, 3, 7, 14, 30];
const KEY = "purse.new-run-draft.v1";

/** Someone may paste a secret key by mistake. It must not outlive the page. */
export const draftText = (draft: Draft): string => JSON.stringify(draft).replace(SECRET_KEY, "");

export function parseDraft(text: string | null): Draft | null {
  try {
    const d = JSON.parse(text ?? "null") as { name?: unknown; rows?: unknown } | null;
    if (!d || typeof d.name !== "string" || !Array.isArray(d.rows) || d.rows.length === 0 || d.rows.length > MAX_WINNERS) return null;
    const string = (v: unknown) => (typeof v === "string" ? v : "");
    const rows = (d.rows as (Partial<Draft["rows"][number]> | null)[]).map((r) => ({
      label: string(r?.label),
      usd: string(r?.usd),
      address: string(r?.address),
      mode: r?.mode === "claim" ? ("claim" as const) : ("address" as const),
      days: CLAIM_DAYS.includes(Number(r?.days)) ? Number(r?.days) : 7,
    }));
    return { name: d.name, rows };
  } catch {
    return null;
  }
}

export function readDraft(): Draft | null {
  try {
    return parseDraft(sessionStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function writeDraft(draft: Draft | null): void {
  try {
    if (draft) sessionStorage.setItem(KEY, draftText(draft));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage is off or full: the form still works, it just doesn't survive a reload.
  }
}
