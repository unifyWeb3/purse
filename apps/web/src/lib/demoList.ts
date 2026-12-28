import type { NewEntry } from "@purse/client";
import { parseMuxedAddress } from "@purse/client/encoding";
import { deployment } from "../deployment";

/**
 * The one list the demo ever pays, $120.00. The server saves it, and the page shows it at once
 * while the server is still saving, so both must read it from here.
 */
export const DEMO_RUN_NAME = "Stellar Hacks: Full Orbit, demo payout";
/** The winner without a wallet, whose prize a visitor can claim. */
export const CLAIM_ENTRY_INDEX = 2;

/** The demo's winners, or null when this deployment has no sample addresses. */
export function demoEntries(claimPubkeyHex: string, deadline: number): NewEntry[] | null {
  const w = deployment.sampleWinners;
  if (!w) return null;
  let muxed: { base: string; id: bigint };
  try {
    muxed = parseMuxedAddress(w.muxed);
  } catch {
    return null;
  }
  return [
    { label: "Ada O.", usdCents: 5000n, destination: { kind: "wallet", address: w.walletA } },
    { label: "Chidi E.", usdCents: 2000n, destination: { kind: "wallet", address: w.exchangeBlocked } },
    { label: "Lagos student", usdCents: 3000n, destination: { kind: "claim", pubkeyHex: claimPubkeyHex }, deadline },
    { label: "Tomi A.", usdCents: 2000n, destination: { kind: "muxed", address: muxed.base, id: muxed.id } },
  ];
}
