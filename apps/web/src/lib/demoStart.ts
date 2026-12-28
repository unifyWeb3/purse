import type { Run } from "@purse/client";
import { demoOrganizer } from "../deployment";
import { rememberClaimLink } from "./claimLinks";
import { createDemoRun } from "./demoApi";
import { DEMO_RUN_NAME, demoEntries } from "./demoList";
import { recordRunTx } from "./txstore";

let starting: Promise<bigint> | null = null;

/**
 * Save a fresh demo run and return its number. Someone who leaves while it is being saved and
 * comes back finds the same run, instead of starting a second one.
 */
export function startDemo(): Promise<bigint> {
  starting ??= createDemoRun().then(
    (created) => {
      rememberClaimLink(created.runId, created.claimIndex, created.claimLink);
      if (created.createTxHash) recordRunTx(created.runId, created.createTxHash);
      return created.runId;
    },
    (error) => {
      starting = null;
      throw error;
    },
  );
  return starting;
}

/** The run is open, so the next press starts a new one. */
export function demoOpened(): void {
  starting = null;
}

const CLAIM_DAYS = 90;

/** The demo as it is about to be saved. It has no number yet, and nothing in it is on the network. */
export function demoDraft(now = Math.floor(Date.now() / 1000)): Run | null {
  const entries = demoEntries("", now + CLAIM_DAYS * 86_400);
  if (!entries) return null;
  return {
    id: 0n,
    organizer: demoOrganizer() ?? "",
    name: DEMO_RUN_NAME,
    createdAt: 0,
    totalUsdCents: entries.reduce((sum, e) => sum + e.usdCents, 0n),
    status: "created",
    entries: entries.map((e, index) => ({ index, label: e.label, usdCents: e.usdCents, destination: e.destination, deadline: e.deadline ?? 0, status: "pending", stroops: 0n, claimedAt: 0, claimTo: null })),
    receipts: [],
    receipt: null,
    refusals: [],
  };
}
