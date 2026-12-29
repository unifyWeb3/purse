import type { NewEntry } from "@purse/client";
import type { Ballot } from "@purse/client/clasp";
import { deployment } from "../deployment";

/** The lock a visitor judges. Its winners are always these, so the demo judges on our server sign nothing else. */
export const LOCK_DEMO_NAME = "Stellar Hacks: Full Orbit, jury demo";
export const LOCK_DEMO_CENTS = 10_000n;
export const LOCK_DEMO_JUDGES = ["Ife (demo judge)", "Bayo (demo judge)", "You"] as const;
/** The judging a visitor takes part in: three made-up projects that lead to our own sample addresses. */
export const JURY_DEMO_NAME = "A judging in secret, demo";
export const JURY_DEMO_PRIZES = [5_000n, 3_000n, 2_000n];
export const JURY_DEMO_TOP = 10;
export const JURY_DEMO_ENTRIES = [
  { label: "Solar Ledger", about: "Shared solar panels, paid by the hour" },
  { label: "Market Day", about: "Stall fees and receipts for a street market" },
  { label: "Clinic Queue", about: "A place in the queue, held from home" },
] as const;
export function juryDemoEntries(): Ballot["entries"] {
  const to = lockDemoWinners().map((w) => w.destination);
  return JURY_DEMO_ENTRIES.map(({ label }, i) => ({ label, destination: to[i] }));
}
/** The visitor's seat. */
export const VISITOR = 2;
/** A demo nobody finishes gives its money back the next day. */
export const LOCK_DEMO_DAYS = 1;

export function lockDemoWinners(): NewEntry[] {
  const s = deployment.sampleWinners;
  if (!s?.walletC) throw new Error("no sample winners");
  const muxed = { kind: "muxed" as const, address: s.walletB, id: 1n };
  return [
    { label: "Ada O.", usdCents: 5_000n, destination: { kind: "wallet", address: s.walletA } },
    { label: "Zainab K.", usdCents: 3_000n, destination: { kind: "wallet", address: s.walletC } },
    { label: "Tomi A.", usdCents: 2_000n, destination: muxed },
  ];
}
