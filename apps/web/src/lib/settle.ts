import type { NewEntry, Run } from "@purse/client";

/** The Stellar SDK gives a transaction 5 minutes to be included. After that it can't be. */
export const SETTLE_MS = 330_000;

/**
 * After an unconfirmed transaction, ask the chain until its effect shows up or it can no
 * longer happen. Returns null only when it certainly didn't: the last look, made after the
 * deadline, has to succeed.
 */
export async function waitForEffect<T>(
  look: () => Promise<T | null>,
  { deadline = Date.now() + SETTLE_MS, everyMs = 5_000, stop = () => false }: { deadline?: number; everyMs?: number; stop?: () => boolean } = {},
): Promise<T | null> {
  for (;;) {
    const late = Date.now() >= deadline;
    try {
      const found = await look();
      if (found !== null) return found;
      if (late) return null;
    } catch {
      // The network is down: no answer, so keep asking even after the deadline.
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
