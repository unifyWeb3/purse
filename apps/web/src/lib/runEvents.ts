import { nativeToScVal, rpc, scValToNative } from "@stellar/stellar-sdk";
import { contractForRun, type Run } from "@purse/client";
import { deployment } from "../deployment";

/** Transactions of a run, read from the contract's events. Lists are oldest first. */
export interface ChainRunTxs {
  create?: string;
  pays: string[];
  refusalTxs: string[];
  claims: Record<string, string>;
  reclaims: Record<string, string>;
  fixes: Record<string, string>;
}

export interface RunEvent {
  name: string;
  /** Present on events about one winner. */
  entryIndex?: number;
  txHash: string;
}

export function collectRunTxs(events: RunEvent[]): ChainRunTxs {
  const txs: ChainRunTxs = { pays: [], refusalTxs: [], claims: {}, reclaims: {}, fixes: {} };
  for (const { name, entryIndex, txHash } of events) {
    const entry = String(entryIndex);
    if (name === "created") txs.create = txHash;
    else if (name === "receipt") txs.pays.push(txHash);
    else if (name === "refused") txs.refusalTxs.push(txHash);
    else if (name === "claimed") txs.claims[entry] = txHash;
    else if (name === "reclaimed") txs.reclaims[entry] = txHash;
    else if (name === "destset") txs.fixes[entry] = txHash;
  }
  return txs;
}

const SECONDS_PER_LEDGER = 5;
const MARGIN_LEDGERS = 300;
const MAX_PAGES = 20;

/**
 * Look up a run's transactions so anyone opening a shared receipt can follow them.
 * The public RPC keeps events for about seven days; older runs return nothing here.
 */
export async function fetchRunTxs(run: Pick<Run, "id" | "createdAt">): Promise<ChainRunTxs> {
  const server = new rpc.Server(deployment.rpcUrl);
  const health = await server.getHealth();
  const age = Math.max(0, Math.floor(Date.now() / 1000) - run.createdAt);
  const estimate = health.latestLedger - Math.ceil(age / SECONDS_PER_LEDGER) - MARGIN_LEDGERS;
  const startLedger = Math.max(health.oldestLedger + 1, estimate);

  const id = nativeToScVal(run.id, { type: "u64" }).toXdr("base64");
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [contractForRun(run.id).contractId], topics: [["*", id], ["*", id, "*"]] }];
  const events: RunEvent[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await server.getEvents(cursor ? { filters, cursor, limit: 100 } : { filters, startLedger, limit: 100 });
    for (const e of res.events) {
      const [name, , entryIndex] = e.topic.map((t) => scValToNative(t) as unknown);
      events.push({ name: String(name), entryIndex: entryIndex === undefined ? undefined : Number(entryIndex), txHash: e.txHash });
    }
    const reached = Number(BigInt(res.cursor.split("-")[0]) >> 32n);
    if (res.cursor === cursor || reached >= res.latestLedger) break;
    cursor = res.cursor;
  }
  return collectRunTxs(events);
}
