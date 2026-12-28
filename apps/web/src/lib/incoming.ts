import { purseContracts, type Run } from "@purse/client";
import { deployment } from "../deployment";
import { purseCall, toStroops, type Operation } from "./runHistory";

/** Prizes a wallet has received, read from the network's own history. Nothing here is remembered or guessed. */
export interface IncomingPrize {
  txHash: string;
  /** Unix seconds. */
  at: number;
  runId: bigint;
  stroops: bigint;
  how: "paid" | "claimed";
  /** For an M… address: the ID the payment carried. */
  muxedId?: string;
  /** Set for a claim, which names its prize. */
  entryIndex?: number;
}

/** How far back one look goes. Busy wallets have other payments in between. */
export const LOOK_BACK = 200;

export function incomingFrom(operations: Operation[], address: string): IncomingPrize[] {
  const contracts = purseContracts.map((c) => c.contractId);
  return operations.flatMap((op) => {
    const contract = contracts.find((c) => purseCall(op, c) !== null);
    const call = contract ? purseCall(op, contract) : null;
    if (!call || call.runId === undefined || (call.name !== "pay_run" && call.name !== "claim")) return [];
    return (op.asset_balance_changes ?? [])
      .filter((c) => c.asset_type === "native" && c.from === contract && c.to === address)
      .map((c) => ({
        txHash: op.transaction_hash,
        at: Math.floor(Date.parse(op.created_at) / 1000),
        runId: call.runId!,
        stroops: toStroops(c.amount),
        how: call.name === "claim" ? ("claimed" as const) : ("paid" as const),
        ...(c.destination_muxed_id ? { muxedId: c.destination_muxed_id } : {}),
        ...(call.name === "claim" ? { entryIndex: call.entryIndex } : {}),
      }));
  });
}

/** Newest first. An account that isn't on testnet yet has received nothing. */
export async function incomingPrizes(address: string, fetchImpl: typeof fetch = fetch): Promise<IncomingPrize[]> {
  const res = await fetchImpl(`${deployment.horizonUrl}/accounts/${encodeURIComponent(address)}/payments?order=desc&limit=${LOOK_BACK}`, { headers: { Accept: "application/json" } });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  const body = (await res.json()) as { _embedded: { records: Operation[] } };
  return incomingFrom(body._embedded.records, address);
}

/** Which prize of the run this money was: its name and dollars. Null when the run says nothing that fits. */
export function prizeOf(run: Pick<Run, "entries">, p: IncomingPrize, address: string): Run["entries"][number] | null {
  if (p.entryIndex !== undefined) return run.entries[p.entryIndex] ?? null;
  return (
    run.entries.find((e) => {
      const d = e.destination;
      return d.kind !== "claim" && d.address === address && e.stroops === p.stroops && (d.kind === "muxed" ? d.id.toString() : undefined) === p.muxedId;
    }) ?? null
  );
}
