import type { Destination, Entry } from "@purse/client";
import { formatUtcDeadline, shortAddress } from "./format";
import { isMemoRequiredAddress, memoEntryFor } from "./memoList";
import { underlyingAccount } from "./address";

export const BLOCKED_EXCHANGE_DETAIL =
  "Known exchange deposit address — contract payouts can't include the memo exchanges require. Use a claim link or a personal wallet.";
export const BLOCKED_NOT_FOUND_DETAIL =
  "This account doesn't exist yet. Ask them to fund it, or use a claim link.";
export const MUXED_READY_DETAIL = "Muxed address accepted — the payout carries its ID.";
export const CHECK_ERROR_HEADLINE = "Could not check — Retry";
export const CHECK_ERROR_DETAIL =
  "The testnet account service didn't answer, so this winner was not marked ready.";

export type CheckResult =
  | { status: "checking" }
  | {
      status: "ready";
      code: "wallet_exists" | "muxed_ok" | "claim_link";
      headline: string;
      detail: string;
    }
  | {
      status: "blocked";
      code: "exchange_memo" | "account_not_found" | "expired_claim";
      headline: string;
      detail: string;
      /** Optional plain supplementary note (never part of the required copy). */
      meta?: string;
    }
  | {
      status: "error";
      code: "network";
      headline: string;
      detail: string;
    };

export interface CheckOptions {
  horizonUrl: string;
  fetchImpl?: typeof fetch;
  /** Unix seconds; defaults to current clock. */
  now?: number;
}

export function isReady(result: CheckResult | undefined): result is Extract<CheckResult, { status: "ready" }> {
  return result?.status === "ready";
}

export function isSettled(result: CheckResult | undefined): boolean {
  return result !== undefined && result.status !== "checking";
}

function nowSeconds(opts?: { now?: number }): number {
  return opts?.now ?? Math.floor(Date.now() / 1000);
}

/**
 * Decide whether a run entry can be paid. Wallet accounts are checked against
 * the bundled memo-required snapshot first and then Horizon (existence only).
 * Muxed destinations only look at the underlying account against the snapshot
 * — the transfer carries the muxed ID, but listed exchanges ask for a memo, which it cannot carry.
 * Claim entries are ready while their deadline is in the future.
 */
export async function checkDestination(
  entry: Pick<Entry, "destination" | "label" | "deadline">,
  opts: CheckOptions,
): Promise<CheckResult> {
  const destination: Destination = entry.destination;
  const fetchImpl = opts.fetchImpl ?? fetch;

  if (destination.kind === "claim") {
    const deadline = entry.deadline;
    if (!Number.isFinite(deadline) || deadline <= 0) {
      return {
        status: "blocked",
        code: "expired_claim",
        headline: "Blocked",
        detail: "This claim link has no valid deadline. Add a new claim link or a personal wallet.",
      };
    }
    if (deadline < nowSeconds(opts)) {
      return {
        status: "blocked",
        code: "expired_claim",
        headline: "Blocked",
        detail: `This claim link expired on ${formatUtcDeadline(deadline)}. Add a new claim link or a personal wallet.`,
      };
    }
    return {
      status: "ready",
      code: "claim_link",
      headline: `Claim link — held until ${formatUtcDeadline(deadline)}`,
      detail: `Held for ${entry.label}. They claim it with a passkey — no wallet or XLM needed.`,
    };
  }

  const underlying = underlyingAccount(destination);
  if (!underlying) {
    return {
      status: "blocked",
      code: "exchange_memo",
      headline: "Blocked",
      detail: BLOCKED_EXCHANGE_DETAIL,
    };
  }

  if (isMemoRequiredAddress(underlying)) {
    const listed = memoEntryFor(underlying);
    return {
      status: "blocked",
      code: "exchange_memo",
      headline: "Blocked",
      detail: BLOCKED_EXCHANGE_DETAIL,
      meta: listed?.name
        ? `Listed as ${listed.name} in the memo-required directory.`
        : "Listed in the memo-required directory.",
    };
  }

  if (destination.kind === "muxed") {
    return {
      status: "ready",
      code: "muxed_ok",
      headline: MUXED_READY_DETAIL,
      detail: `Pays account ${shortAddress(destination.address)} with ID ${destination.id.toString()} in the transfer, so the receiver can tell whose money it is.`,
    };
  }

  // Plain wallet: ask Horizon whether the account exists.
  try {
    const res = await fetchImpl(
      `${opts.horizonUrl.replace(/\/+$/, "")}/accounts/${encodeURIComponent(destination.address)}`,
      { headers: { Accept: "application/json" } },
    );
    if (res.status === 404) {
      return {
        status: "blocked",
        code: "account_not_found",
        headline: "Blocked",
        detail: BLOCKED_NOT_FOUND_DETAIL,
      };
    }
    if (!res.ok) {
      return {
        status: "error",
        code: "network",
        headline: CHECK_ERROR_HEADLINE,
        detail: `${CHECK_ERROR_DETAIL} The account service answered with status ${res.status}.`,
      };
    }
    return {
      status: "ready",
      code: "wallet_exists",
      headline: "Ready",
      detail: "Account exists on testnet and can receive XLM.",
    };
  } catch {
    return {
      status: "error",
      code: "network",
      headline: CHECK_ERROR_HEADLINE,
      detail: CHECK_ERROR_DETAIL,
    };
  }
}
