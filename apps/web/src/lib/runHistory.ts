import { scValToNative, xdr } from "@stellar/stellar-sdk";
import { contractForRun, type Run } from "@purse/client";
import { deployment } from "../deployment";
import type { ChainRunTxs } from "./runEvents";

/**
 * Finds a run's transactions in Horizon, which keeps testnet's whole history (RPC
 * events last about seven days). Nothing extra has to be stored for this: the contract
 * records the ledger time of every payment, refusal and claim, and a ledger time names
 * one ledger. Each match is then checked against the amounts the network moved.
 */

export interface Operation {
  type: string;
  created_at: string;
  paging_token: string;
  transaction_hash: string;
  transaction_successful: boolean;
  parameters?: Array<{ value: string }> | null;
  asset_balance_changes?: Array<{ asset_type?: string; from?: string; to?: string; amount: string; destination_muxed_id?: string }> | null;
}

type HistoryRun = Pick<Run, "id" | "organizer" | "createdAt" | "entries" | "receipts" | "refusals">;
type Fetch = typeof fetch;

const PAGE = 200;
const MAX_PAGES = 6;
const SECONDS_PER_LEDGER = 5;

const unix = (iso: string) => Math.floor(Date.parse(iso) / 1000);
export const toStroops = (amount: string) => {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole + fraction.padEnd(7, "0"));
};

export async function fetchRunHistory(run: HistoryRun, fetchImpl: Fetch = fetch): Promise<ChainRunTxs> {
  const contract = contractForRun(run.id).contractId;
  const get = async <T>(path: string): Promise<T> => {
    const res = await fetchImpl(`${deployment.horizonUrl}${path}`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
    return (await res.json()) as T;
  };
  const records = async (path: string) => (await get<{ _embedded: { records: Operation[] } }>(path))._embedded.records;

  /** The ledger that closed at exactly this time. Ledgers are about five seconds apart, so a few steps find it. */
  const newest = (await get<{ _embedded: { records: Array<{ sequence: number; closed_at: string }> } }>("/ledgers?order=desc&limit=1"))._embedded.records[0];
  const ledgerAt = async (time: number): Promise<number | null> => {
    let sequence = newest.sequence - Math.round((unix(newest.closed_at) - time) / SECONDS_PER_LEDGER);
    for (let step = 0; step < 12; step++) {
      const ledger = await get<{ closed_at: string }>(`/ledgers/${sequence}`);
      const off = time - unix(ledger.closed_at);
      if (off === 0) return sequence;
      sequence += Math.round(off / SECONDS_PER_LEDGER) || Math.sign(off);
    }
    return null;
  };

  const txs: ChainRunTxs = { pays: [], refusalTxs: [], claims: {}, reclaims: {}, fixes: {} };

  /** Every operation of one ledger, as many pages as we are willing to read. */
  const ledgerOps = async (ledger: number) => {
    const all: Operation[] = [];
    let cursor = "";
    for (let page = 0; page < MAX_PAGES; page++) {
      const operations = await records(`/ledgers/${ledger}/operations?order=asc&limit=${PAGE}${cursor && `&cursor=${cursor}`}`);
      all.push(...operations);
      if (operations.length < PAGE) break;
      cursor = operations[operations.length - 1].paging_token;
    }
    return all;
  };

  // Horizon has no operation list for a contract account, so a contract organizer is found by what
  // the ledger holds at the recorded times. The call itself may sit inside another contract's `open`,
  // so a payment is known by the exact amount that moved from the organizer to Purse.
  if (run.organizer.startsWith("C")) {
    const payTimes = new Map(run.receipts.map((r) => [r.rate.observedAt, r.paidStroops]));
    const times = new Set([run.createdAt, ...payTimes.keys(), ...run.refusals.map((r) => r.observedAt)]);
    for (const time of times) {
      const ledger = await ledgerAt(time);
      if (ledger === null) continue;
      for (const op of await ledgerOps(ledger)) {
        if (!op.transaction_successful || unix(op.created_at) !== time) continue;
        const paid = payTimes.get(time);
        const moved = paid !== undefined && op.asset_balance_changes?.some((c) => c.from === run.organizer && c.to === contract && toStroops(c.amount) === paid);
        if (moved && !txs.pays.includes(op.transaction_hash)) txs.pays.push(op.transaction_hash);
        const call = purseCall(op, contract);
        if (time === run.createdAt && !txs.create && (call?.name === "create_run" || moved)) txs.create = op.transaction_hash;
        if (call?.name === "pay_run" && call.runId === run.id && run.refusals.some((r) => r.observedAt === time)) txs.refusalTxs.push(op.transaction_hash);
      }
    }
  }

  // The organizer signs everything except claims.
  const first = run.organizer.startsWith("C") ? null : await ledgerAt(run.createdAt);
  if (first !== null) {
    const payTimes = new Map(run.receipts.map((r) => [r.rate.observedAt, r.paidStroops]));
    const refusalTimes = new Set(run.refusals.map((r) => r.observedAt));
    const waiting = run.entries.some((e) => e.status === "pending");
    const last = Math.max(run.createdAt, ...payTimes.keys(), ...refusalTimes);
    const reclaimed = run.entries.filter((e) => e.status === "reclaimed").length;

    let cursor = (BigInt(first) << 32n).toString();
    pages: for (let page = 0; page < MAX_PAGES; page++) {
      const operations = await records(`/accounts/${run.organizer}/operations?order=asc&limit=${PAGE}&cursor=${cursor}`);
      for (const op of operations) {
        const time = unix(op.created_at);
        if (!waiting && time > last && Object.keys(txs.reclaims).length === reclaimed) break pages;
        const call = purseCall(op, contract);
        if (!call) continue;
        if (call.name === "create_run" && time === run.createdAt) txs.create = op.transaction_hash;
        if (call.runId !== run.id) continue;
        if (call.name === "pay_run" && payTimes.has(time)) {
          const moved = op.asset_balance_changes?.find((c) => c.from === run.organizer && c.to === contract);
          if (moved && toStroops(moved.amount) === payTimes.get(time)) txs.pays.push(op.transaction_hash);
        } else if (call.name === "pay_run" && refusalTimes.has(time)) txs.refusalTxs.push(op.transaction_hash);
        else if (call.name === "set_destination") txs.fixes[String(call.entryIndex)] = op.transaction_hash;
        else if (call.name === "reclaim") txs.reclaims[String(call.entryIndex)] = op.transaction_hash;
      }
      if (operations.length < PAGE) break;
      cursor = operations[operations.length - 1].paging_token;
    }
  }

  // A claim is sent by the relayer, so look in its ledger for the exact transfer to the winner.
  for (const entry of run.entries) {
    if (entry.status !== "claimed" || !entry.claimTo) continue;
    const ledger = await ledgerAt(entry.claimedAt);
    if (ledger === null) continue;
    let cursor = "";
    for (let page = 0; page < MAX_PAGES; page++) {
      const operations = await records(`/ledgers/${ledger}/operations?order=asc&limit=${PAGE}${cursor && `&cursor=${cursor}`}`);
      const hit = operations.find((op) =>
        op.asset_balance_changes?.some((c) => c.from === contract && c.to === entry.claimTo && toStroops(c.amount) === entry.stroops),
      );
      if (hit) txs.claims[String(entry.index)] = hit.transaction_hash;
      if (hit || operations.length < PAGE) break;
      cursor = operations[operations.length - 1].paging_token;
    }
  }
  return txs;
}

/**
 * Where the prizes were to go when the run was saved, by position. The contract keeps only the
 * current address, so this comes from the transaction that saved the run.
 */
export async function firstDestinations(createTx: string, fetchImpl: Fetch = fetch): Promise<(string | null)[]> {
  const res = await fetchImpl(`${deployment.horizonUrl}/transactions/${createTx}/operations?limit=1`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  const [op] = ((await res.json()) as { _embedded: { records: Operation[] } })._embedded.records;
  const values = op?.parameters?.map((p) => scValToNative(xdr.ScVal.fromXdr(p.value, "base64")) as unknown) ?? [];
  if (values[1] !== "create_run" || !Array.isArray(values[4])) return [];
  return values[4].map((entry: { destination?: unknown }) => {
    const [kind, address] = Array.isArray(entry.destination) ? (entry.destination as unknown[]) : [];
    return (kind === "Wallet" || kind === "Muxed") && typeof address === "string" ? address : null;
  });
}

/**
 * What an operation asked of a Purse contract, or null when it was something else. A passkey account
 * passes the call on: `execute(contract, function, arguments)`. Anyone can write that shape without
 * calling Purse, so believe it only together with money that moved out of the contract.
 */
export function purseCall(op: Operation, contract: string | null): { name: string; runId?: bigint; entryIndex?: number } | null {
  if (op.type !== "invoke_host_function" || !op.transaction_successful || !op.parameters || op.parameters.length < 2) return null;
  try {
    const given = (i: number) => scValToNative(xdr.ScVal.fromXdr(op.parameters![i].value, "base64")) as unknown;
    const passedOn = op.parameters.length === 5 && given(1) === "execute" ? [given(2), given(3), ...(given(4) as unknown[])] : null;
    const at = (i: number) => (passedOn ? passedOn[i] : given(i));
    if (at(0) !== contract) return null;
    const name = String(at(1));
    if (name === "create_run") return { name };
    const entryIndex = name === "set_destination" || name === "reclaim" || name === "claim" ? Number(at(3)) : undefined;
    return { name, runId: BigInt(at(2) as bigint), entryIndex };
  } catch {
    return null;
  }
}
