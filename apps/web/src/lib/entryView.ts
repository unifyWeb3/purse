import type { Entry, Run } from "@purse/client";
import { isRecordedRun } from "../deployment";
import { muxedString } from "./address";
import { isDemoOrSeeded } from "./demoRuns";
import { shortAddress } from "./format";
import { paymentState } from "./rounds";

export type Tone = "ok" | "warn" | "bad" | "muted" | "accent";

/**
 * A run's name for the screen. An organizer's name is shown as they recorded it. Purse's own demo and
 * example runs were once named with a long dash, which the app no longer uses, so those get a hyphen.
 */
export function runName(run: Pick<Run, "id" | "name" | "organizer">): string {
  return isDemoOrSeeded(run) || isRecordedRun(run.id) ? run.name.replace(/\u2014/g, "-") : run.name;
}

/** The headline typeface has no letters beyond Western Europe's. A name that needs them (Ọjà, Łódź) is set in the text typeface whole, not letter by letter. */
export function nameClass(name: string): string {
  return /^[\u0020-\u00ff\u2013\u2014\u2018-\u201d\u2026]*$/.test(name) ? "" : " text-face";
}

/** Short destination text for tables (never invents data). */
export function destinationText(entry: Pick<Entry, "destination">): string {
  const d = entry.destination;
  switch (d.kind) {
    case "wallet":
      return shortAddress(d.address);
    case "muxed": {
      const m = muxedString(d);
      return m ? shortAddress(m) : shortAddress(d.address);
    }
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
      return { label: "Waiting to be claimed", tone: "accent" };
    case "claimed":
      return { label: "Claimed", tone: "ok" };
    case "reclaimed":
      return { label: "Returned to organizer", tone: "muted" };
    case "pending":
      return runPaid ? { label: "Not paid yet", tone: "warn" } : { label: "Not paid yet", tone: "muted" };
  }
}

/**
 * A whole run in a few words. "Paid" alone would be wrong while a prize is still in the
 * contract waiting for its winner, so what is outstanding is always part of the label.
 */
export function runStatus(run: Pick<Run, "entries" | "receipts" | "refusals">): { label: string; tone: Tone } {
  const state = paymentState(run);
  if (state === "none") return run.refusals.length > 0 ? { label: "Refused, nobody paid", tone: "bad" } : { label: "Not paid yet", tone: "muted" };
  const count = (status: Entry["status"]) => run.entries.filter((e) => e.status === status).length;
  const held = count("held");
  const returned = count("reclaimed");
  const open = [state === "part" ? `${count("pending")} not paid yet` : "", held > 0 ? `${held} waiting to be claimed` : "", returned > 0 ? `${returned} returned` : ""].filter(Boolean);
  const label = [state === "part" ? "Part paid" : "Paid", ...open].join(", ");
  return { label, tone: state === "part" ? "warn" : held > 0 ? "accent" : "ok" };
}
