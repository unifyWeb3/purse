import type { Entry, Run } from "@purse/client";
import { destinationText, entryStatus, runName, runStatus } from "../lib/entryView";
import { formatRate, formatUsdCents, formatUtcDate, formatXlm } from "../lib/format";
import { paymentState, totalsAcrossRounds } from "../lib/rounds";
import { Chip } from "./ui";

const where = (e: Entry) => (e.destination.kind === "claim" ? "with a claim link" : `to ${destinationText(e)}`);

/** A recorded run as a small paper receipt. Everything on it was read from the contract. */
export function RunSlip({ run }: { run: Run }) {
  const paid = run.receipts.length > 0;
  const totals = totalsAcrossRounds(run.receipts);
  const status = runStatus(run);
  const rate = run.receipts[0]?.rate;
  return (
    <div className="slip">
      <div className="slip-top small muted">
        <span>Receipt {run.id.toString()}</span>
        <span>{paid ? formatUtcDate(run.receipts[run.receipts.length - 1].rate.observedAt) : "not paid yet"}</span>
      </div>
      <h2 className="gap-top lead">{runName(run)}</h2>
      <Chip tone={status.tone}>{status.label}</Chip>
      <div className="gap-top">
        {run.entries.map((e) => (
          <div className="slip-row" key={e.index}>
            <span>{e.label}</span>
            <strong className="num">{formatUsdCents(e.usdCents)}</strong>
            <span className="small muted">{entryStatus(e, paid).label} {where(e)}</span>
            <span className="small muted num">{e.stroops > 0n ? `${formatXlm(e.stroops)} XLM` : "not paid"}</span>
          </div>
        ))}
        <div className="slip-total num">
          <span>{paymentState(run) === "part" ? "Paid so far" : "Total"}</span>
          <span>{formatUsdCents(paid ? totals.usdCents : run.totalUsdCents)}</span>
        </div>
      </div>
      {rate ? (
        <p className="small muted gap-top">
          {run.receipts.length === 1 ? "Paid" : `First of ${run.receipts.length} payments made`} at ${formatRate(rate.medianPrice)} per XLM, the midpoint of two prices the contract read while paying.
        </p>
      ) : null}
    </div>
  );
}
