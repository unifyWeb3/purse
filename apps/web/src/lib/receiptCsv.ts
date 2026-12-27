import { contractForRun, type Destination, type Run } from "@purse/client";
import { muxedString } from "./address";
import { txExplorerUrl } from "./explorer";
import { formatRateExact } from "./format";
import { entriesByRound, entryTx } from "./rounds";
import type { RunTxs } from "./runTxs";

const HEADING = ["run", "winner", "usd", "xlm", "status", "usd_per_xlm", "round", "paid_at", "sent_to", "claimed_to", "claimed_at", "transaction", "link", "network", "contract"];

/** A spreadsheet runs a cell that starts like a formula, and winner labels are typed by people. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",;\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const decimal = (value: bigint, places: number) => {
  const digits = value.toString().padStart(places + 1, "0");
  return `${digits.slice(0, -places)}.${digits.slice(-places)}`;
};
const time = (seconds: number) => (seconds > 0 ? new Date(seconds * 1000).toISOString() : "");

function sentTo(d: Destination): string {
  if (d.kind === "claim") return "claim link";
  return d.kind === "muxed" ? (muxedString(d) ?? d.address) : d.address;
}

/**
 * The run as a spreadsheet, one line per winner, in exact units. Amounts, rates and states are
 * the contract's. A transaction that couldn't be looked up is left empty. There are no claim
 * links in it: this file gets passed around, and a link is as good as the money.
 */
export function receiptCsv(run: Run, txs: RunTxs, network: string): string {
  const rows = entriesByRound(run).map(({ entry, round }) => {
    const rate = round === null ? null : run.receipts[round - 1].rate;
    const tx = entryTx(entry, txs, round, run.receipts.length) ?? "";
    return [
      run.id.toString(),
      entry.label,
      decimal(entry.usdCents, 2),
      entry.stroops > 0n ? decimal(entry.stroops, 7) : "",
      entry.status === "pending" ? "not paid" : entry.status === "held" ? "waiting to be claimed" : entry.status,
      rate ? formatRateExact(rate.medianPrice) : "",
      round === null ? "" : String(round),
      rate ? time(rate.observedAt) : "",
      sentTo(entry.destination),
      entry.claimTo ?? "",
      time(entry.claimedAt),
      tx,
      txExplorerUrl(tx) ?? "",
      network,
      contractForRun(run.id).contractId,
    ];
  });
  return [HEADING, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
