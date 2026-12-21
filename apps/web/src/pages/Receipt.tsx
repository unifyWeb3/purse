import { Link, useParams } from "react-router-dom";
import type { Entry, Run } from "@purse/client";
import { RunGate } from "../components/RunGate";
import { RateProofTable } from "../components/Oracle";
import { ReclaimButton } from "../components/Reclaim";
import { Chip, ContractLink, CopyButton, TxLink } from "../components/ui";
import { absoluteAppUrl } from "../lib/claimLinks";
import { accountExplorerUrl, contractExplorerUrl, receiptPath } from "../lib/explorer";
import { formatCentsPlain, formatRate, formatUsdCents, formatUtcDate, formatUtcDeadline, formatUtcDateTime, formatXlm, shortAddress } from "../lib/format";
import { destinationText, entryStatus, isRunPaid, runPaidWinners } from "../lib/entryView";
import { isMemoRequiredAddress } from "../lib/blocklist";
import { muxedString } from "../lib/address";
import { runOrigin } from "../lib/client";
import { describeRefusal } from "../lib/refusal";
import { getRunTxs, refusalTxHashes, type RunTxs } from "../lib/runTxs";
import { deployedContractId } from "../deployment";

function Received({ entry }: { entry: Entry }) {
  const d = entry.destination;
  if (d.kind === "wallet") {
    const url = accountExplorerUrl(d.address);
    return url ? <a className="mono" href={url} target="_blank" rel="noreferrer noopener" title={d.address}>{shortAddress(d.address)}</a> : <span className="mono">{shortAddress(d.address)}</span>;
  }
  if (d.kind === "muxed") {
    const m = muxedString(d);
    return <span className="mono" title={m ?? d.address}>{shortAddress(m ?? d.address)} <span className="muted">→ {shortAddress(d.address)}</span></span>;
  }
  if (entry.status === "claimed" && entry.claimTo) {
    return <span>claimed to <ContractLink id={entry.claimTo} /></span>;
  }
  if (entry.status === "reclaimed") return <span className="muted">returned to the organizer</span>;
  if (entry.status === "held") return <span>claim link — unclaimed, until {formatUtcDeadline(entry.deadline)}</span>;
  return <span className="muted">claim link (not funded)</span>;
}

function sumUsd(payouts: Array<{ usdCents: bigint; status: string }>, status: "paid" | "held"): bigint {
  return payouts.filter((p) => p.status === status).reduce((a, p) => a + p.usdCents, 0n);
}

function entryTx(entry: Entry, txs: RunTxs): string | undefined {
  if (entry.status === "claimed") return txs.claims[String(entry.index)];
  if (entry.status === "reclaimed") return txs.reclaims[String(entry.index)];
  if (entry.status === "paid" || entry.status === "held") return txs.pay;
  return undefined;
}

function Receipt({ run, reload }: { run: Run; reload: () => void }) {
  const paid = isRunPaid(run);
  const origin = runOrigin(run);
  const txs = getRunTxs(run.id);
  const receipt = run.receipt;
  const link = absoluteAppUrl(receiptPath(run.id));
  const refusalTxs = refusalTxHashes(run.id, txs, receipt !== null);
  const now = Math.floor(Date.now() / 1000);
  const winnersPaid = runPaidWinners(run);
  const contractUrl = contractExplorerUrl(deployedContractId());

  const status = paid ? { tone: "ok" as const, text: "Paid" } : run.refusals.length > 0 ? { tone: "bad" as const, text: "Refused — nothing paid" } : { tone: "muted" as const, text: "Not paid yet" };

  return (
    <div className="stack-lg">
      <div className="row between">
        <div>
          <p className="eyebrow">Purse receipt · <span className="mono">/r/{run.id.toString()}</span></p>
        </div>
        <div className="row">
          <CopyButton text={link} />
          <Link to="/" className="btn small">Back to runs</Link>
        </div>
      </div>

      <section className="stack">
        <h1 className="big">{run.name}</h1>
        <p className="muted">
          {receipt ? `Paid ${formatUtcDate(receipt.rate.observedAt)} · ` : ""}{origin.label} · <Chip tone={status.tone}>{status.text}</Chip>
          {paid ? ` · ${winnersPaid} of ${run.entries.length} winners` : ""}
        </p>
        {receipt ? (
          <p>
            <strong className="num">{formatUsdCents(receipt.paidUsdCents)}</strong> converted · <strong className="num">{formatXlm(receipt.paidStroops)} XLM</strong> · median <span className="num">{formatRate(receipt.rate.medianPrice)}</span> XLM/USD
            <span className="muted"> · {formatUsdCents(sumUsd(receipt.payouts, "paid"))} paid out{sumUsd(receipt.payouts, "held") > 0n ? `, ${formatUsdCents(sumUsd(receipt.payouts, "held"))} held for claim links` : ""}</span>
          </p>
        ) : (
          <p className="muted">
            Run total {formatUsdCents(run.totalUsdCents)}.{" "}
            {!paid ? <Link to={`/run/${run.id.toString()}/check`}>Check addresses and pay</Link> : null}
          </p>
        )}
      </section>

      <section className="panel" aria-labelledby="proof-h">
        <div className="panel-head row between">
          <h2 id="proof-h">Rate proof <span className="muted small">(recorded on-chain with the payment)</span></h2>
          <span className="small">{txs.pay && paid ? <>payment transaction <TxLink hash={txs.pay} /></> : paid ? <span className="muted">payment transaction link unavailable in this browser</span> : null}</span>
        </div>
        <div className="panel-body">
          {receipt ? (
            <RateProofTable proof={receipt.rate} />
          ) : (
            <p className="muted">No rate proof yet: nothing has been paid on this run.</p>
          )}
        </div>
      </section>

      <section className="panel" aria-labelledby="pay-h">
        <div className="panel-head"><h2 id="pay-h">Payouts</h2></div>
        <div className="table-wrap">
          <table aria-label="Payouts">
            <thead>
              <tr>
                <th>Winner</th>
                <th className="num">USD</th>
                <th className="num">XLM at median</th>
                <th>Received at</th>
                <th>Status</th>
                <th>Tx</th>
              </tr>
            </thead>
            <tbody>
              {run.entries.map((e) => {
                const st = entryStatus(e, paid);
                const hasXlm = e.stroops > 0n;
                const memoBlocked = e.status === "pending" && e.destination.kind !== "claim" && isMemoRequiredAddress(e.destination.address);
                const tx = entryTx(e, txs);
                const expired = e.status === "held" && e.destination.kind === "claim" && now > e.deadline;
                return (
                  <tr key={e.index}>
                    <td>{e.label}</td>
                    <td className="num">{formatCentsPlain(e.usdCents)}</td>
                    <td className="num">{hasXlm ? formatXlm(e.stroops) : <span className="muted">not paid</span>}</td>
                    <td>
                      {e.status === "pending" ? (
                        <span className="muted">{memoBlocked ? "exchange address, no memo possible" : destinationText(e)}</span>
                      ) : (
                        <Received entry={e} />
                      )}
                    </td>
                    <td>
                      <Chip tone={st.tone}>{st.label}</Chip>
                      {expired ? <div className="small muted">expired {formatUtcDeadline(e.deadline)}</div> : null}
                      {e.status === "claimed" ? <div className="small muted">{formatUtcDateTime(e.claimedAt)}</div> : null}
                    </td>
                    <td>
                      {tx ? <TxLink hash={tx} /> : <span className="muted">—</span>}
                      {e.status === "held" && !expired ? (
                        <div className="small"><Link to={`/c/${run.id.toString()}/${e.index}`}>claim page</Link></div>
                      ) : null}
                      {expired ? <ReclaimButton run={run} entry={e} onDone={reload} /> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {contractUrl ? (
          <div className="panel-body small muted" style={{ borderTop: "1px solid var(--border)" }}>
            Every payment and refusal is also an event on the <a href={contractUrl} target="_blank" rel="noreferrer noopener">Purse contract</a>.
          </div>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="ref-h">
        <div className="panel-head"><h2 id="ref-h">Refusal history</h2></div>
        <div className="panel-body">
          {run.refusals.length === 0 ? (
            <p className="muted">No refused attempts for this receipt.</p>
          ) : (
            <ul style={{ listStyle: "none", padding: 0, margin: 0 }} className="stack">
              {run.refusals.map((r, i) => (
                <li key={i} className="row between" style={{ alignItems: "flex-start" }}>
                  <span>
                    <strong>{formatUtcDateTime(r.observedAt)}</strong> — refused: {describeRefusal(r).summary}
                    <span className="muted"> Nothing moved.</span>
                  </span>
                  {refusalTxs.length === run.refusals.length ? <TxLink hash={refusalTxs[i]} label="tx ↗" /> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

export default function ReceiptPage() {
  const { runId } = useParams();
  return (
    <RunGate param={runId}>
      {(run, reload) => <Receipt run={run} reload={reload} />}
    </RunGate>
  );
}
