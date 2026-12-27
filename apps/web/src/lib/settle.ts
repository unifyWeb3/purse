import { rpc } from "@stellar/stellar-sdk";
import type { NewEntry, Run } from "@purse/client";
import { deployment } from "../deployment";

/** Nodes behind the public RPC can be a few ledgers apart, so allow for that before giving up. */
const NODE_LAG_SEC = 30;

/**
 * Can the network no longer accept a transaction valid until `validUntil`? Asked of the
 * network, whose clock decides. The visitor's own clock may be wrong by any amount.
 */
export async function hasExpired(validUntil: number | null, ledgerTime: () => Promise<number> = latestLedgerTime): Promise<boolean> {
  return validUntil !== null && (await ledgerTime()) > validUntil + NODE_LAG_SEC;
}

async function latestLedgerTime(): Promise<number> {
  return Number((await new rpc.Server(deployment.rpcUrl).getLatestLedger()).closeTime);
}

/**
 * After an unconfirmed transaction, ask the chain until its effect shows up or it can no
 * longer happen. Returns null only when it certainly didn't: it had expired before a look
 * that succeeded and found nothing. Without an answer it keeps asking.
 */
export async function waitForEffect<T>(
  look: () => Promise<T | null>,
  expired: () => Promise<boolean>,
  { everyMs = 5_000, stop = () => false }: { everyMs?: number; stop?: () => boolean } = {},
): Promise<T | null> {
  for (;;) {
    try {
      const late = await expired();
      const found = await look();
      if (found !== null) return found;
      if (late) return null;
    } catch {
      // The network is down, so there is no answer yet.
    }
    if (stop()) return null;
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}

interface RunReader {
  getConfig(): Promise<{ nextRunId: bigint }>;
  getRun(id: bigint): Promise<Run | null>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a, (_k, v) => (typeof v === "bigint" ? String(v) : v)) === JSON.stringify(b, (_k, v) => (typeof v === "bigint" ? String(v) : v));

/** The run this organizer just created with exactly these winners, among runs numbered `from` and up. */
export async function findCreatedRun(client: RunReader, from: bigint, organizer: string, name: string, entries: NewEntry[]): Promise<bigint | null> {
  const { nextRunId } = await client.getConfig();
  for (let id = from; id < nextRunId; id++) {
    const run = await client.getRun(id);
    if (!run || run.organizer !== organizer || run.name !== name || run.entries.length !== entries.length) continue;
    if (run.entries.every((e, i) => e.label === entries[i].label && e.usdCents === entries[i].usdCents && same(e.destination, entries[i].destination))) return id;
  }
  return null;
}
