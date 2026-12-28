import { rememberDemoOrganizer } from "./demoRuns";

export const DEMO_BUSY_MESSAGE = "The demo is busy. Try again in a few minutes, or read the existing receipts";
export const DEMO_ERROR_FALLBACK = "The demo server didn't accept that request. Try again.";
/** It may have acted before the answer was lost, so never say that it didn't. */
export const DEMO_NO_ANSWER = "The demo server didn't confirm that. It may still go through, so reload in a minute before you try again.";

export class DemoApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSec?: number;

  constructor(message: string, opts: { status: number; code: string; retryAfterSec?: number }) {
    super(message);
    this.name = "DemoApiError";
    this.status = opts.status;
    this.code = opts.code;
    this.retryAfterSec = opts.retryAfterSec;
  }
}

function friendlyDemoError(code: string, status: number, retryAfterSec?: number): string {
  switch (code) {
    case "rate_limited": {
      const sec = typeof retryAfterSec === "number" && retryAfterSec > 0 ? retryAfterSec : 60;
      return `Too many demo requests. Try again in ${sec} second${sec === 1 ? "" : "s"}.`;
    }
    case "not_deployed":
      return "Purse isn't live on testnet yet.";
    case "demo_unavailable":
      return "Fresh demo runs aren't available right now.";
    case "run_not_found":
      return "That demo run doesn't exist on testnet.";
    case "not_demo_run":
      return "That run isn't a demo run, so the demo key can't act on it.";
    case "demo_busy":
      return DEMO_BUSY_MESSAGE;
    case "run_over_cap":
      return "The demo only handles runs of $200.00 or less, so it won't act on this one.";
    case "demo_low_funds":
      return "The demo wallet is low on test XLM. You can still read the existing receipts. On your own copy, restart the server to get a fresh wallet.";
    case "entry_not_pending":
      return "One of those winners isn't waiting to be paid anymore. Reload the run.";
    case "reply_not_valid":
      return "This reply wasn't signed with this prize's claim link, so nothing was changed.";
    case "entry_not_blocked":
      return "That winner's address isn't blocked, so the demo won't change it.";
    case "bad_address":
      return "Enter a Stellar address that starts with G or M.";
    case "address_not_ready":
      return "That address didn't pass the check, so it wasn't used.";
    case "recorded_run":
      return "This is the recorded example run, so the demo won't change it.";
    case "claim_not_expired":
      return "That claim hasn't reached its deadline yet.";
    case "entry_expired":
      return "That claim link has expired. Use a fresh claim link or a personal wallet.";
    case "invalid_json":
    case "bad_request":
      return DEMO_ERROR_FALLBACK;
    default:
      if (status === 429) return "Too many demo requests. Try again in a minute.";
      if (status === 404) return "That demo run doesn't exist on testnet.";
      if (status >= 500) return DEMO_NO_ANSWER;
      return DEMO_ERROR_FALLBACK;
  }
}

async function postDemo(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch("/api/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new DemoApiError(DEMO_NO_ANSWER, {
      status: 0,
      code: "network",
    });
  }

  let data: Record<string, unknown> = {};
  const text = await res.text();
  if (text) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
    } catch {
      // handled below as a malformed response
    }
  }

  if (!res.ok) {
    const rawRetry = data.retryAfterSec;
    const retryAfterSec =
      typeof rawRetry === "number"
        ? rawRetry
        : typeof rawRetry === "string" && /^\d+$/.test(rawRetry)
          ? Number(rawRetry)
          : undefined;
    const code = typeof data.error === "string" ? data.error : `http_${res.status}`;
    throw new DemoApiError(friendlyDemoError(code, res.status, retryAfterSec), {
      status: res.status,
      code,
      retryAfterSec,
    });
  }

  return data;
}

export interface DemoCreateResult {
  runId: bigint;
  claimIndex: number;
  /** Relative claim path including the one-time secret fragment (memory only). */
  claimLink: string;
  createTxHash?: string;
}

export async function createDemoRun(): Promise<DemoCreateResult> {
  const data = await postDemo({ action: "create" });
  const rawRunId = data.runId;
  const runIdText = typeof rawRunId === "bigint" ? rawRunId.toString() : typeof rawRunId === "number" ? String(rawRunId) : rawRunId;
  if (typeof runIdText !== "string" || !/^\d+$/.test(runIdText)) {
    throw new DemoApiError("The demo server returned an unexpected response. Try again.", {
      status: 502,
      code: "malformed",
    });
  }
  const claimIndex = typeof data.claimIndex === "number" ? data.claimIndex : Number(data.claimIndex);
  if (!Number.isInteger(claimIndex) || claimIndex < 0 || typeof data.claimLink !== "string" || !data.claimLink.includes("#")) {
    throw new DemoApiError("The demo server returned an unexpected response. Try again.", {
      status: 502,
      code: "malformed",
    });
  }
  if (typeof data.organizer === "string") rememberDemoOrganizer(data.organizer);
  return {
    runId: BigInt(runIdText),
    claimIndex,
    claimLink: data.claimLink,
    createTxHash: typeof data.createTxHash === "string" ? data.createTxHash : undefined,
  };
}

export interface DemoPayResult {
  txHash: string;
  outcome: "paid" | "refused";
}

export async function payDemoRun(runId: bigint, entryIndices: number[]): Promise<DemoPayResult> {
  const data = await postDemo({ action: "pay", runId: runId.toString(), entryIndices });
  if (typeof data.txHash !== "string" || !/^[0-9a-fA-F]{64}$/.test(data.txHash)) {
    throw new DemoApiError("The payment transaction was submitted, but its hash wasn't returned. Reload the receipt to check the result.", {
      status: 502,
      code: "malformed",
    });
  }
  const outcome = data.outcome === "paid" || data.outcome === "refused" ? data.outcome : null;
  if (!outcome) {
    throw new DemoApiError("The payment result was unclear. Reload the receipt to check what happened on-chain.", {
      status: 502,
      code: "malformed",
    });
  }
  return { txHash: data.txHash, outcome };
}

export async function reclaimDemoRun(runId: bigint, entryIndex: number): Promise<{ txHash: string; stroops: bigint }> {
  const data = await postDemo({ action: "reclaim", runId: runId.toString(), entryIndex });
  const hash = typeof data.txHash === "string" ? data.txHash : "";
  if (!/^[0-9a-fA-F]{64}$/.test(hash)) {
    throw new DemoApiError("The reclaim was submitted, but no transaction hash came back. Reload the receipt to check.", {
      status: 502,
      code: "malformed",
    });
  }
  const raw = data.stroops;
  const stroops = typeof raw === "string" && /^\d+$/.test(raw) ? BigInt(raw) : typeof raw === "number" && Number.isInteger(raw) ? BigInt(raw) : 0n;
  return { txHash: hash, stroops };
}

/**
 * Replace the address of a blocked winner on a demo run, or the claim link of a winner who asked for it
 * with a signed reply (`proof`). The demo organizer signs on the server.
 */
export async function fixDemoAddress(runId: bigint, entryIndex: number, address: string, proof?: string): Promise<{ txHash: string }> {
  const data = await postDemo({ action: "fix", runId: runId.toString(), entryIndex, address, ...(proof ? { proof } : {}) });
  const hash = typeof data.txHash === "string" ? data.txHash : "";
  if (!/^[0-9a-fA-F]{64}$/.test(hash)) {
    throw new DemoApiError("The address change was submitted, but no transaction hash came back. Reload the run to check.", {
      status: 502,
      code: "malformed",
    });
  }
  return { txHash: hash };
}
