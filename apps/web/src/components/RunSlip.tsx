import type { Entry, Run } from "@purse/client";
import { destinationText, entryStatus, nameClass, runName, runStatus } from "../lib/entryView";
import { formatRate, formatUsdCents, formatUtcDate, formatXlm } from "../lib/format";
import { paymentState, totalsAcrossRounds } from "../lib/rounds";
import { Seal } from "./Seal";
import { Chip } from "./ui";

const where = (e: Entry) => (e.destination.kind === "claim" ? "with a claim link" : <>to <span className="nowrap">{destinationText(e)}</span></>);

/** A recorded run as a small receipt. Everything on it was read from the contract. `short` leaves out where each prize went. */
export function RunSlip({ run, short = false }: { run: Run; short?: boolean }) {
  const paid = run.receipts.length > 0;
  const totals = totalsAcrossRounds(run.receipts);
  const status = runStatus(run);
  const rate = run.receipts[0]?.rate;
  return (
    <div className={`slip${short ? " short" : ""}`}>
      <div className="slip-head">
        <div>
          <p className="small muted">Receipt {run.id.toString()}, {paid ? formatUtcDate(run.receipts[run.receipts.length - 1].rate.observedAt) : "not paid yet"}</p>
          <h2 className={`slip-name${nameClass(run.name)}`}>{runName(run)}</h2>
        </div>
        {paid ? <Seal run={run} size={92} line={0.4} draw /> : null}
      </div>
      <Chip tone={status.tone}>{status.label}</Chip>
      <div className="gap-top">
        {run.entries.map((e) => (
          <div className="slip-row" key={e.index}>
            <span>{e.label}</span>
            <strong className="num">{formatUsdCents(e.usdCents)}</strong>
            {short ? null : (
              <>
                <span className="small muted">{entryStatus(e, paid).label} {where(e)}</span>
                <span className="small muted num">{e.stroops > 0n ? `${formatXlm(e.stroops)} XLM` : "not paid"}</span>
              </>
            )}
          </div>
        ))}
        <div className="slip-total num">
          <span>{paymentState(run) === "part" ? "Paid so far" : "Total"}</span>
          <span>{formatUsdCents(paid ? totals.usdCents : run.totalUsdCents)}</span>
        </div>
      </div>
      {rate && short ? (
        <p className="small muted num gap-top">{formatXlm(totals.stroops)} XLM at ${formatRate(rate.medianPrice)}</p>
      ) : rate ? (
        <p className="small muted gap-top">
          {run.receipts.length === 1 ? "Paid" : `First of ${run.receipts.length} payments made`} at ${formatRate(rate.medianPrice)} per XLM, the midpoint of two prices the contract read while paying.
        </p>
      ) : null}
    </div>
  );
}
