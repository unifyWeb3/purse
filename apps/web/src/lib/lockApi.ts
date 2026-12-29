import type { Assertion } from "@purse/client/clasp";
import type { BallotKeys } from "@purse/client/ballot";
import type { NewEntry } from "@purse/client";
import { toBase64Url } from "./base64url";
import { listToText } from "./lockList";

/** An answer from /api/lock that isn't a yes. `sent`: it may have reached the network all the same. */
export class LockApiError extends Error {
  constructor(message: string, readonly code: string, readonly sent: boolean) {
    super(message);
    this.name = "LockApiError";
  }
}

const SAY: Record<string, string> = {
  rate_limited: "Too many requests from here. Try again in a few minutes.",
  demo_busy: "The demo is busy. Try again in a few minutes, or open a lock that was already paid.",
  demo_low_funds: "The demo sponsor is low on test XLM. You can still read a lock that was already paid.",
  demo_unavailable: "The demo isn't available right now.",
  contract_refused: "The contract refused it. Nothing was sent.",
  not_locked: "This lock isn't waiting any more. Reload the page.",
  still_time: "The judges still have time for this.",
  already_scored: "This judge has already scored.",
  already_signed: "That judge has already signed.",
  still_locked: "The money is still locked for the judges.",
  nothing_left: "There is nothing left in this lock.",
};

async function post(body: Record<string, unknown>): Promise<Record<string, string | boolean>> {
  const lost = "The network didn't confirm it yet. It may still go through, so give it a minute before you try again.";
  let res: Response;
  let data: Record<string, unknown>;
  try {
    res = await fetch("/api/lock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new LockApiError(lost, "network", true);
  }
  if (res.ok) return data as Record<string, string | boolean>;
  const code = String(data.error ?? "");
  throw new LockApiError(SAY[code] ?? (res.status >= 500 ? lost : "That didn't work. Reload the page and try again."), code, res.status >= 500 && res.status !== 503);
}

const b64 = toBase64Url;

export const startLockDemo = async (keyHex: string) => String((await post({ action: "start", key: keyHex })).id);
export const askDemoJudge = (id: bigint) => post({ action: "cosign", id: id.toString() });
export const deliverSignature = (id: bigint, judge: number, listHex: string, turn: number, a: Assertion) =>
  post({ action: "sign", id: id.toString(), judge, list: listHex, turn, assertion: approval(a) });
export const openLock = async (id: bigint, winners: NewEntry[]) => {
  const r = await post({ action: "open", id: id.toString(), winners: listToText(winners) });
  return { paid: r.paid === true, runId: String(r.runId), txHash: String(r.txHash) };
};
const approval = (a: Assertion) => ({ authenticatorData: b64(a.authenticatorData), clientData: b64(a.clientData), signature: b64(a.signature) });
export const startJuryDemo = async (keyHex: string, b: BallotKeys) => String((await post({ action: "start_sealed", key: keyHex, keys: b.keysHex, proof: b.proofHex })).id);
export const askDemoJudgeToScore = (id: bigint, judge: number) => post({ action: "cast_demo", id: id.toString(), judge });
export const deliverSheet = (id: bigint, judge: number, sheet: Uint8Array, a: Assertion) => post({ action: "cast", id: id.toString(), judge, sheet: b64(sheet), assertion: approval(a) });
export const deliverCover = (id: bigint, judge: number, cover: Uint8Array) => post({ action: "cover", id: id.toString(), judge, cover: b64(cover) });
export const leaveJudgesOut = (id: bigint) => post({ action: "leave_out", id: id.toString() });
export const countSheets = async (id: bigint) => {
  const r = await post({ action: "count", id: id.toString() });
  return { paid: r.paid === true, runId: String(r.runId), txHash: String(r.txHash) };
};
export const returnRest = (id: bigint) => post({ action: "back", id: id.toString() });
