import { purseContracts, retryRead, type Run } from "@purse/client";
import { encodeMuxedAddress } from "@purse/client/encoding";
import { deployment } from "../deployment";
import { looksLikeSecret } from "./addressVerdict";
import { quoteStroops } from "./format";
import { MAINNET_HORIZON } from "./market";
import { muxedString } from "./address";
import { purseCall, toStroops, type Operation } from "./runHistory";

/** Works out which rate a payment used. Any XLM payment on Stellar will do: Purse didn't have to make it. */

export type Network = "public" | "testnet";
export type PaymentInput = { kind: "hash"; hash: string } | { kind: "secret" } | { kind: "invalid" };

/** A transaction hash, alone or inside a link to any explorer. */
export function readPaymentInput(raw: string): PaymentInput {
  if (raw.split(/[^A-Z2-7]+/).some(looksLikeSecret)) return { kind: "secret" };
  const hash = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/i.exec(raw)?.[0];
  return hash ? { kind: "hash", hash: hash.toLowerCase() } : { kind: "invalid" };
}

export interface Received {
  to: string;
  stroops: bigint;
}

/** XLM that moved from one account to another. A muxed receiver is written as its M address, so two IDs on one account stay apart. */
export interface Transfer {
  from: string;
  to: string;
  stroops: bigint;
}

export interface FoundPayment {
  network: Network;
  hash: string;
  /** Unix seconds. */
  at: number;
  successful: boolean;
  /** XLM that reached somebody, one line per account. */
  received: Received[];
  /** The same XLM with who sent it, for telling a real Purse payout from a transaction that only looks like one. */
  transfers: Transfer[];
  /** True when the transaction claimed a claimable balance: Horizon doesn't say how much, so we can't tell who got what. */
  unreadable?: boolean;
  /** Set when Purse made this payment. `claimed`: which prize, whose amount was fixed earlier, when the run was paid. */
  purse: { runId: bigint; claimed: number | null } | null;
}

interface Op extends Operation {
  asset_type?: string;
  amount?: string;
  to?: string;
  account?: string;
  starting_balance?: string;
  asset?: string;
  from?: string;
  source_account?: string;
  funder?: string;
  to_muxed_id?: string;
}

const toMuxed = (base: string | undefined, id: string | undefined) => {
  if (!base || !id) return base;
  try {
    return encodeMuxedAddress(base, BigInt(id));
  } catch {
    return base;
  }
};

/** Every XLM move in a transaction's operations. An account paying itself is no payment. */
export function xlmTransfers(operations: Op[]): Transfer[] {
  const out: Transfer[] = [];
  const add = (from: string | undefined, to: string | undefined, amount: string | undefined) => {
    if (from && to && amount && from !== to) out.push({ from, to, stroops: toStroops(amount) });
  };
  for (const op of operations) {
    if (op.type === "create_account") add(op.funder, op.account, op.starting_balance);
    else if ((op.type === "payment" || op.type.startsWith("path_payment")) && op.asset_type === "native") add(op.from ?? op.source_account, toMuxed(op.to, op.to_muxed_id), op.amount);
    else if (op.type === "invoke_host_function") for (const c of op.asset_balance_changes ?? []) if (c.asset_type === "native") add(c.from, toMuxed(c.to, c.destination_muxed_id), c.amount);
  }
  return out;
}

/** Everyone who got XLM, added up per account. Money on its way into a Purse contract is counted when it comes out. */
export function xlmReceived(operations: Op[]): Received[] {
  const sums = new Map<string, bigint>();
  for (const t of xlmTransfers(operations)) if (!purseContracts.some((c) => c.contractId === t.to)) sums.set(t.to, (sums.get(t.to) ?? 0n) + t.stroops);
  return [...sums].filter(([, stroops]) => stroops > 0n).map(([to, stroops]) => ({ to, stroops }));
}

/** What the contract recorded about a payment Purse made: nobody has to type or guess the dollars. */
export interface PurseRecord {
  /** Unix seconds of the payment that set the rate, which for a claim is earlier than the claim. */
  at: number;
  /** The recorded rate, dollars per XLM, 14 decimals. */
  price: bigint;
  /** The claimed prize, or everything this payment sent. */
  whole: { cents: bigint; stroops: bigint };
  /** Dollars for each account that was paid directly. */
  accounts: ReadonlyMap<string, bigint>;
}

/** Null when the run doesn't hold what the transaction says: a refused payment, or one that only looks like Purse's. */
export function purseRecord(run: Pick<Run, "entries" | "receipts">, payment: Pick<FoundPayment, "at" | "purse" | "transfers">): PurseRecord | null {
  const claimed = payment.purse?.claimed ?? null;
  const round = run.receipts.find((r) => (claimed === null ? r.rate.observedAt === payment.at : r.payouts.some((p) => p.entryIndex === claimed)));
  if (!round) return null;
  const prize = round.payouts.find((p) => p.entryIndex === claimed);
  // Anyone can write a transaction that calls Purse's functions. Only XLM that left the contract proves it was paid.
  const fromContract = (to: string, stroops?: bigint) => payment.transfers.some((t) => purseContracts.some((c) => c.contractId === t.from) && t.to === to && (stroops === undefined || t.stroops === stroops));
  if (claimed !== null) {
    const entry = run.entries.find((e) => e.index === claimed);
    if (!prize || entry?.status !== "claimed" || !entry.claimTo || !fromContract(entry.claimTo, prize.stroops)) return null;
  }
  const accounts = new Map<string, bigint>();
  for (const p of round.payouts) {
    const d = run.entries.find((e) => e.index === p.entryIndex)?.destination;
    if (!d || d.kind === "claim") continue;
    const to = d.kind === "muxed" ? (muxedString(d) ?? d.address) : d.address;
    if (claimed === null && !fromContract(to)) continue;
    accounts.set(to, (accounts.get(to) ?? 0n) + p.usdCents);
  }
  return { at: round.rate.observedAt, price: round.rate.medianPrice, whole: prize ? { cents: prize.usdCents, stroops: prize.stroops } : { cents: round.paidUsdCents, stroops: round.paidStroops }, accounts };
}

/** Looks on both networks at once. Null only when both say they don't have it; a service that doesn't answer is an error. */
export async function findPayment(hash: string, fetchImpl: typeof fetch = fetch, waitsMs: readonly number[] = [400, 1_200]): Promise<FoundPayment | null> {
  const get = <T>(url: string) =>
    retryRead(async () => {
      const res = await fetchImpl(url, { headers: { Accept: "application/json" } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
      return (await res.json()) as T;
    }, waitsMs);
  const look = async (network: Network, horizon: string): Promise<FoundPayment | null> => {
    const url = `${horizon}/transactions/${hash}`;
    const tx = await get<{ created_at: string; successful: boolean }>(url);
    const ops = tx && (await get<{ _embedded: { records: Op[] } }>(`${url}/operations?limit=200`))?._embedded.records;
    if (!tx || !ops) return null;
    const call = ops.flatMap((op) => purseContracts.flatMap((c) => purseCall(op, c.contractId) ?? []))[0];
    const unreadable = ops.some((op) => op.type === "claim_claimable_balance");
    const purse = network === "testnet" && call?.runId !== undefined && (call.name === "pay_run" || call.name === "claim") ? { runId: call.runId, claimed: call.name === "claim" ? (call.entryIndex ?? null) : null } : null;
    return { network, hash, at: Math.floor(Date.parse(tx.created_at) / 1000), successful: tx.successful, received: tx.successful ? xlmReceived(ops) : [], transfers: tx.successful ? xlmTransfers(ops) : [], unreadable, purse };
  };
  const looks = await Promise.allSettled([look("public", MAINNET_HORIZON), look("testnet", deployment.horizonUrl)]);
  for (const l of looks) if (l.status === "fulfilled" && l.value) return l.value;
  for (const l of looks) if (l.status === "rejected") throw l.reason;
  return null;
}

export interface Comparison {
  /** Dollars per XLM that turn the promised dollars into this much XLM, 14 decimals. */
  used: bigint;
  /** XLM the promise was worth at the market price. */
  fair: bigint;
  /** How much more (or less, below zero) XLM arrived than that, in basis points. */
  bps: bigint;
}

export function compare(promisedCents: bigint, stroops: bigint, market: bigint): Comparison {
  const fair = quoteStroops(promisedCents, market);
  return { used: (promisedCents * 10n ** 19n) / stroops, fair, bps: ((stroops - fair) * 10_000n) / fair };
}

/** What an amount of XLM was worth, in cents. */
export function worthCents(stroops: bigint, price: bigint): bigint {
  return (stroops * price) / 10n ** 19n;
}

/** The part after # in a link to a finished check. A fragment, so no server sees what somebody was paid. */
export function rateHash(q: { hash: string; usd?: string; to?: string }): string {
  const p = new URLSearchParams({ tx: q.hash });
  if (q.usd) p.set("usd", q.usd);
  if (q.to) p.set("to", q.to);
  return `#${p}`;
}

export function readRateHash(fragment: string): { tx: string; usd: string; to: string } | null {
  const p = new URLSearchParams(fragment.replace(/^#/, ""));
  const tx = p.get("tx");
  return tx ? { tx, usd: p.get("usd") ?? "", to: p.get("to") ?? "" } : null;
}
