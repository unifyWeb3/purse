import type { Entry, Run } from "@purse/client";
import { isMemoRequiredAddress } from "./blocklist";
import { muxedString } from "./address";
import { shortAddress } from "./format";

export type Tone = "ok" | "warn" | "bad" | "muted" | "accent";

/** Short destination text for tables (never invents data). */
export function destinationText(entry: Pick<Entry, "destination">): string {
  const d = entry.destination;
  switch (d.kind) {
    case "wallet":
      return isMemoRequiredAddress(d.address)
        ? `exchange-style ${shortAddress(d.address)}`
        : shortAddress(d.address);
    case "muxed": {
      const m = muxedString(d);
      return m ? shortAddress(m) : shortAddress(d.address);
    }
    case "claim":
      return "no wallet yet → claim link";
  }
}

export function destinationKindShort(entry: Pick<Entry, "destination">): string {
  switch (entry.destination.kind) {
    case "wallet":
      return "wallet";
    case "muxed":
      return "muxed";
    case "claim":
      return "claim link";
  }
}

/** Plain status text and tone for an entry, given whether the run has been paid. */
export function entryStatus(entry: Pick<Entry, "status">, runPaid: boolean): { label: string; tone: Tone } {
  switch (entry.status) {
    case "paid":
      return { label: "Paid", tone: "ok" };
    case "held":
      return { label: "Held for claim", tone: "accent" };
    case "claimed":
      return { label: "Claimed", tone: "ok" };
    case "reclaimed":
      return { label: "Reclaimed by organizer", tone: "muted" };
    case "pending":
      return runPaid ? { label: "Not paid", tone: "warn" } : { label: "Waiting", tone: "muted" };
  }
}

export function isRunPaid(run: Pick<Run, "status">): boolean {
  return run.status === "paid";
}

export function runPaidWinners(run: Run): number {
  return run.entries.filter((e) => e.status !== "pending").length;
}
