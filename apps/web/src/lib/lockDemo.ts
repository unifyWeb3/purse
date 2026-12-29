import type { NewEntry } from "@purse/client";
import { deployment } from "../deployment";

/** The lock a visitor judges. Its winners are always these, so the demo judges on our server sign nothing else. */
export const LOCK_DEMO_NAME = "Stellar Hacks: Full Orbit, jury demo";
export const LOCK_DEMO_CENTS = 10_000n;
export const LOCK_DEMO_JUDGES = ["Ife (demo judge)", "Bayo (demo judge)", "You"] as const;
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
