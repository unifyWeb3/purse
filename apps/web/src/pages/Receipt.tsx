import { Link, useParams } from "react-router-dom";
import { contractForRun, type Entry, type Run } from "@purse/client";
import { RunGate } from "../components/RunGate";
import { ReceiptSkeleton } from "../components/Skeletons";
import { RateTable } from "../components/Oracle";
import { ConservationLine } from "../components/Conservation";
import { ReclaimButton } from "../components/Reclaim";
import { Seal } from "../components/Seal";
import { AccountLink, Chip, ContractLink, CopyButton, DestinationText, TxLink, useTitle } from "../components/ui";
import { absoluteAppUrl } from "../lib/claimLinks";
import { contractExplorerUrl, receiptPath } from "../lib/explorer";
import { formatUsdCents, formatUtcDate, formatUtcDeadline, formatUtcDateTime, formatXlm, pluralize, shortAddress } from "../lib/format";
import { entryStatus, nameClass, runName, runStatus } from "../lib/entryView";
import { entriesByRound, entryTx, paymentState, pendingEntries, roundLabel, roundTx, totalLabel, totalsAcrossRounds } from "../lib/rounds";
import { isMemoRequiredAddress } from "../lib/blocklist";
import { muxedString } from "../lib/address";
import { runOrigin } from "../lib/client";
import { describeRefusal } from "../lib/refusal";
import { useRunTxs } from "../hooks/useRunTxs";
import { refusalTxHashes } from "../lib/runTxs";
import { receiptCsv } from "../lib/receiptCsv";
import { downloadText } from "../lib/download";
import { deployedContractId, deployment, isRecordedRun, isRefusalExample } from "../deployment";
import { limitDuration } from "../lib/limits";
import { LinkSource } from "../components/LinkSource";
import { CheckReceipt } from "../components/CheckReceipt";
import { MarketCheck } from "../components/MarketCheck";
import { ClaimLinkActions } from "../components/ClaimLinkActions";
import { usdByOutcome } from "../lib/conservation";

function Received({ entry }: { entry: Entry }) {
  const d = entry.destination;
  if (d.kind === "wallet") return <AccountLink address={d.address} />;
  if (d.kind === "muxed") {
    const m = muxedString(d);
    return <span className="mono" title={m ?? d.address}><span className="nowrap">{shortAddress(m ?? d.address)}</span> <span className="muted nowrap">→ {shortAddress(d.address)}</span></span>;
  }
  if (entry.status === "claimed" && entry.claimTo) return <span>claimed to {entry.claimTo.startsWith("G") ? <AccountLink address={entry.claimTo} /> : <ContractLink id={entry.claimTo} />}</span>;
  if (entry.status === "reclaimed") return <span className="muted">returned to the organizer</span>;
  if (entry.status === "held") return <span>claim link, open until {formatUtcDeadline(entry.deadline)}</span>;
  return <span className="muted">claim link (not funded)</span>;
}

export function Receipt({ run, reload }: { run: Run; reload: () => void }) {
  useTitle(`Receipt ${run.id}: ${runName(run)}`);
  const state = paymentState(run);
  const txs = useRunTxs(run);
  const receipts = run.receipts;
  const rounds = receipts.length;
  const refusalTxs = refusalTxHashes(run.id, txs, rounds > 0);
  const now = Math.floor(Date.now() / 1000);
  const waiting = pendingEntries(run);
  const contract = contractForRun(run.id).contractId;
  const contractUrl = contractExplorerUrl(contract);
  const totals = totalsAcrossRounds(receipts);
  const usd = usdByOutcome(run.entries);
  const unpaidCents = waiting.reduce((sum, e) => sum + e.usdCents, 0n);
  const status = runStatus(run);
  const groups = (
    [
      ["Received by winners", usd.paid],
      ["Waiting to be claimed", usd.held],
      ["Returned to the organizer", usd.returned],
      ["Not paid yet", unpaidCents],
    ] as const
  ).filter(([, cents]) => cents > 0n);

  return (
    <div className="stack-lg">
      <section className="slip stack" aria-labelledby="receipt-h">
        <div className="slip-head">
          <div>
            <p className="muted">Receipt {run.id.toString()}, {runOrigin(run).isDemo ? "a demo run on testnet" : "on testnet"}</p>
            <h1 id="receipt-h" className={`h2${nameClass(run.name)}`}>{runName(run)}</h1>
            <p className="muted">
              {rounds > 0 ? `Paid ${rounds === 1 ? "on" : `in ${rounds} rounds, the last on`} ${formatUtcDate(receipts[rounds - 1].rate.observedAt)}` : "Saved"} by <AccountLink address={run.organizer} />
            </p>
            {/* The one thing the eye should land on. */}
            <div className="receipt-total">
              <p className="small muted" id="paid-label">{rounds === 0 ? "Not paid yet" : totalLabel(run)}</p>
              <p className="pay-total num" aria-labelledby="paid-label">{formatUsdCents(rounds > 0 ? totals.usdCents : run.totalUsdCents)}</p>
              {rounds > 0 ? <p className="lead num">{formatXlm(totals.stroops)} XLM</p> : null}
            </div>
            <Chip tone={status.tone}>{status.label}</Chip>
            <p className="print-only">The original: {absoluteAppUrl(receiptPath(run.id))}</p>
          </div>
          {rounds > 0 ? <Seal run={run} size={120} line={0.45} draw /> : null}
        </div>

        {/* One group is just the total again, so the split shows only when there is one. */}
        {groups.length > 1 ? (
          <dl className="figures quiet">
            {groups.map(([label, cents]) => <div key={label}><dt>{label}</dt><dd>{formatUsdCents(cents)}</dd></div>)}
          </dl>
        ) : null}

        {isRefusalExample(run.id) ? (
          <p>
            A test on purpose: the RedStone age limit was set to 1 second to show the contract refusing. The normal limit is {limitDuration(deployment.limits.redstoneMaxAgeSec)}, and it was restored right after.
          </p>
        ) : state !== "full" ? (
          <p className="no-print">
            {state === "part" ? `${pluralize(waiting.length, "winner")} still to be paid. ` : ""}
            <Link to={`/run/${run.id.toString()}/check`}>{state === "part" ? "Fix addresses and pay the rest" : "Check addresses and pay"}</Link>
          </p>
        ) : null}

        <div className="table-wrap">
          <table aria-label="Winners" className="cards-narrow winners-table">
            <thead>
              <tr>
                <th scope="col">Winner</th>
                <th scope="col" className="num">USD</th>
                <th scope="col" className="num">XLM</th>
                <th scope="col">Where it went</th>
                <th scope="col">Status</th>
                <th scope="col">Transaction</th>
              </tr>
            </thead>
            <tbody>
              {entriesByRound(run).map(({ entry: e, round }) => {
                const st = entryStatus(e, rounds > 0);
                const memoBlocked = e.status === "pending" && e.destination.kind !== "claim" && isMemoRequiredAddress(e.destination.address);
                const fix = txs.fixes[String(e.index)];
                const tx = entryTx(e, txs, round, rounds);
                const expired = e.status === "held" && e.destination.kind === "claim" && now > e.deadline;
                return (
                  <tr key={e.index}>
                    <td data-label="Winner" className="lead-cell">{e.label}</td>
                    <td className="num usd" data-label="USD">{formatUsdCents(e.usdCents)}</td>
                    <td className="num" data-label="XLM">{e.stroops > 0n ? formatXlm(e.stroops) : <span className="muted">not paid</span>}</td>
                    <td data-label="Where it went">
                      {e.status === "pending" ? (
                        <><DestinationText entry={e} />{memoBlocked ? <span className="small muted block">can't carry the memo it needs</span> : null}</>
                      ) : (
                        <Received entry={e} />
                      )}
                      {fix ? (
                        <div className="small muted">
                          {e.destination.kind === "claim" ? "The organizer made a new claim link" : fix.wasListedAs ? `Was blocked: ${fix.wasListedAs} deposit address needs a memo. Address fixed` : "The organizer replaced this address"} before {round !== null ? roundLabel(round).toLowerCase() : "payment"}, <TxLink hash={fix.tx} />
                        </div>
                      ) : null}
                    </td>
                    <td data-label="Status" className="status-cell">
                      <Chip tone={st.tone}>{st.label}</Chip>
                      {expired ? <div className="small muted">expired {formatUtcDeadline(e.deadline)}</div> : null}
                      {e.status === "claimed" ? <div className="small muted">{formatUtcDateTime(e.claimedAt)}</div> : null}
                    </td>
                    <td data-label="Transaction">
                      {tx ? <TxLink hash={tx} /> : e.status !== "held" ? <span className="muted">{e.status === "pending" ? "none yet" : "not found"}</span> : null}
                      {round !== null && rounds > 1 ? <div className="small muted">{roundLabel(round)}</div> : null}
                      {e.status === "held" && !expired ? <div className="no-print"><ClaimLinkActions run={run} entry={e} /></div> : null}
                      {expired && !isRecordedRun(run.id) ? <ReclaimButton run={run} entry={e} onDone={reload} /> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {rounds > 0 ? (
              <tfoot>
                <tr>
                  <th scope="row">{totalLabel(run)}</th>
                  <td className="num">{formatUsdCents(totals.usdCents)}</td>
                  <td className="num">{formatXlm(totals.stroops)}<span className="sr-only"> XLM</span></td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
        <ConservationLine run={run} />
        {rounds > 0 || run.refusals.length > 0 ? <LinkSource source={txs.source} hasLinks={txs.pays.length > 0 || txs.refusalTxs.length > 0 || txs.pay !== undefined} /> : null}
      </section>

      <div className="row no-print">
        <CopyButton text={absoluteAppUrl(receiptPath(run.id))} label="Copy link to this receipt" small={false} />
        <button type="button" className="btn" disabled={txs.source === "looking"} onClick={() => downloadText(`purse-receipt-${run.id}.csv`, receiptCsv(run, txs, deployment.network), "text/csv")}>
          {txs.source === "looking" ? "Looking up transactions…" : "Download as CSV"}
        </button>
        <button type="button" className="btn" onClick={() => window.print()}>Print</button>
      </div>

      {rounds > 0 ? (
        <section className="panel" aria-labelledby="proof-h">
          <div className="panel-head">
            <h2 id="proof-h">The rate, and where it came from</h2>
            <p className="muted">{rounds === 1 ? "Recorded by the contract in the payment itself." : "Each round read the prices again. Recorded by the contract in the payment itself."}</p>
          </div>
          <div className="panel-body stack">
            <RateTable
              label="Rates recorded with each payment"
              rows={receipts.map((r, i) => {
                const tx = roundTx(txs, i + 1, rounds);
                return {
                  proof: r.rate,
                  name: rounds > 1 ? roundLabel(i + 1) : formatUtcDateTime(r.rate.observedAt),
                  detail: <>{rounds > 1 ? <>{formatUtcDateTime(r.rate.observedAt)}, </> : null}{formatUsdCents(r.paidUsdCents)} to {pluralize(r.payouts.length, "winner")}, {tx ? <TxLink hash={tx} label="payment ↗" /> : txs.source === "looking" ? "looking up the payment…" : "payment link unavailable"}</>,
                };
              })}
            />
            <MarketCheck receipts={receipts} />
          </div>
        </section>
      ) : null}

      <CheckReceipt run={run} />

      {run.refusals.length > 0 ? (
        <section className="panel" aria-labelledby="ref-h">
          <div className="panel-head"><h2 id="ref-h">Refused {run.refusals.length === 1 ? "attempt" : "attempts"}</h2></div>
          <ul className="panel-body stack plain-list">
            {run.refusals.map((r, i) => (
              <li key={i}>
                <strong>{formatUtcDateTime(r.observedAt)}</strong> {describeRefusal(r).summary} Nothing moved.{" "}
                {refusalTxs.length === run.refusals.length ? <TxLink hash={refusalTxs[i]} /> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {contractUrl ? (
        <p className="small muted">
          Every payment and refusal is also an event on the <a href={contractUrl} target="_blank" rel="noreferrer noopener">{contract === deployedContractId() ? "Purse contract" : "earlier Purse contract that holds this run"}</a>.
        </p>
      ) : null}
    </div>
  );
}

export default function ReceiptPage() {
  const { runId } = useParams();
  return (
    <RunGate param={runId} skeleton={<ReceiptSkeleton />}>
      {(run, reload) => <Receipt run={run} reload={reload} />}
    </RunGate>
  );
}
