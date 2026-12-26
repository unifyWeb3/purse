import { Link, useParams } from "react-router-dom";
import { contractForRun, type Entry, type Run } from "@purse/client";
import { RunGate } from "../components/RunGate";
import { RateProofTable } from "../components/Oracle";
import { ConservationLine } from "../components/Conservation";
import { ReclaimButton } from "../components/Reclaim";
import { Chip, ContractLink, CopyButton, TxLink } from "../components/ui";
import { absoluteAppUrl } from "../lib/claimLinks";
import { accountExplorerUrl, contractExplorerUrl, receiptPath } from "../lib/explorer";
import { formatCentsPlain, formatRate, formatUsdCents, formatUtcDate, formatUtcDeadline, formatUtcDateTime, formatXlm, pluralize, shortAddress } from "../lib/format";
import { destinationText, entryStatus } from "../lib/entryView";
import { entriesByRound, paymentState, pendingEntries, roundLabel, roundTx, totalsAcrossRounds } from "../lib/rounds";
import { isMemoRequiredAddress } from "../lib/blocklist";
import { muxedString } from "../lib/address";
import { runOrigin } from "../lib/client";
import { describeRefusal } from "../lib/refusal";
import { useRunTxs } from "../hooks/useRunTxs";
import { refusalTxHashes, type RunTxs } from "../lib/runTxs";
import { deployedContractId, deployment, isRecordedRun, isRefusalExample } from "../deployment";
import { limitDuration } from "../lib/limits";
import { LinkSource } from "../components/LinkSource";
import { CheckReceipt } from "../components/CheckReceipt";
import { ClaimLinkActions } from "../components/ClaimLinkActions";
import { usdByOutcome } from "../lib/conservation";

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

function entryTx(entry: Entry, txs: RunTxs, round: number | null, totalRounds: number): string | undefined {
  if (entry.status === "claimed") return txs.claims[String(entry.index)];
  if (entry.status === "reclaimed") return txs.reclaims[String(entry.index)];
  if ((entry.status === "paid" || entry.status === "held") && round !== null) return roundTx(txs, round, totalRounds);
  return undefined;
}

function Receipt({ run, reload }: { run: Run; reload: () => void }) {
  const state = paymentState(run);
  const origin = runOrigin(run);
  const txs = useRunTxs(run);
  const receipts = run.receipts;
  const rounds = receipts.length;
  const link = absoluteAppUrl(receiptPath(run.id));
  const refusalTxs = refusalTxHashes(run.id, txs, rounds > 0);
  const now = Math.floor(Date.now() / 1000);
  const waiting = pendingEntries(run);
  const winnersPaid = run.entries.length - waiting.length;
  const contract = contractForRun(run.id).contractId;
  const contractUrl = contractExplorerUrl(contract);
  const totals = totalsAcrossRounds(receipts);
  const usd = usdByOutcome(run.entries);
  const refusedOnPurpose = isRefusalExample(run.id);

  const status =
    state === "full"
      ? { tone: "ok" as const, text: "Paid" }
      : state === "part"
        ? { tone: "warn" as const, text: "Part paid" }
        : run.refusals.length > 0
          ? { tone: "bad" as const, text: "Refused — nothing paid" }
          : { tone: "muted" as const, text: "Not paid yet" };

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
          {rounds > 0 ? `${rounds === 1 ? "Paid" : `Paid in ${rounds} rounds, last on`} ${formatUtcDate(receipts[rounds - 1].rate.observedAt)} · ` : ""}{origin.label} · <Chip tone={status.tone}>{status.text}</Chip>
          {rounds > 0 ? ` · ${winnersPaid} of ${run.entries.length} winners` : ""}
        </p>
        {rounds > 0 ? (
          <p>
            <strong className="num">{formatUsdCents(totals.usdCents)}</strong> converted · <strong className="num">{formatXlm(totals.stroops)} XLM</strong>
            {rounds === 1 ? <> · midpoint <span className="num">{formatRate(receipts[0].rate.medianPrice)}</span> XLM/USD</> : <> · {rounds} rounds, each at its own price</>}
            <span className="muted"> · {formatUsdCents(usd.paid)} paid out{usd.held > 0n ? `, ${formatUsdCents(usd.held)} held for claim links` : ""}{usd.returned > 0n ? `, ${formatUsdCents(usd.returned)} returned` : ""}</span>
          </p>
        ) : (
          <p className="muted">Run total {formatUsdCents(run.totalUsdCents)}.</p>
        )}
        <ConservationLine run={run} />
        {refusedOnPurpose ? (
          <p className="muted">
            A test on purpose: the RedStone age limit was set to 1 second to show the contract refusing. The normal limit is {limitDuration(deployment.limits.redstoneMaxAgeSec)}, and it was restored right after.
          </p>
        ) : state !== "full" ? (
          <p className="muted">
            {state === "part" ? `${waiting.length} ${waiting.length === 1 ? "winner is" : "winners are"} still waiting. ` : ""}
            <Link to={`/run/${run.id.toString()}/check`}>{state === "part" ? "Fix addresses and pay the rest" : "Check addresses and pay"}</Link>
          </p>
        ) : null}
      </section>

      <section className="stack" aria-labelledby="proof-h">
        <h2 id="proof-h" className="eyebrow">Rate proof <span className="small">(recorded on-chain with each payment round)</span></h2>
        {rounds === 0 ? (
          <div className="panel"><div className="panel-body"><p className="muted">No rate proof yet: nothing has been paid on this run.</p></div></div>
        ) : (
          receipts.map((receipt, i) => {
            const tx = roundTx(txs, i + 1, rounds);
            return (
              <div key={i} className="panel" data-round={i + 1}>
                <div className="panel-head row between">
                  <h3>{roundLabel(i + 1)} <span className="muted small">· {pluralize(receipt.payouts.length, "winner")} · {formatUsdCents(receipt.paidUsdCents)} → {formatXlm(receipt.paidStroops)} XLM · {formatUtcDateTime(receipt.rate.observedAt)}</span></h3>
                  <span className="small">{tx ? <>payment transaction <TxLink hash={tx} /></> : <span className="muted">{txs.source === "looking" ? "looking up the payment transaction…" : "payment transaction link unavailable"}</span>}</span>
                </div>
                <div className="panel-body">
                  <RateProofTable proof={receipt.rate} caption={`${roundLabel(i + 1)} rate proof`} />
                </div>
              </div>
            );
          })
        )}
      </section>

      <section className="panel" aria-labelledby="pay-h">
        <div className="panel-head"><h2 id="pay-h">Payouts</h2></div>
        <div className="table-wrap">
          <table aria-label="Payouts" className="cards-narrow">
            <thead>
              <tr>
                <th>Winner</th>
                <th>Status</th>
                <th className="num">USD</th>
                <th className="num">XLM</th>
                <th>Received at</th>
                <th>Round</th>
                <th>Tx</th>
              </tr>
            </thead>
            <tbody>
              {entriesByRound(run).map(({ entry: e, round }) => {
                const st = entryStatus(e, rounds > 0);
                const hasXlm = e.stroops > 0n;
                const memoBlocked = e.status === "pending" && e.destination.kind !== "claim" && isMemoRequiredAddress(e.destination.address);
                const fix = txs.fixes[String(e.index)];
                const tx = entryTx(e, txs, round, rounds);
                const expired = e.status === "held" && e.destination.kind === "claim" && now > e.deadline;
                return (
                  <tr key={e.index}>
                    <td data-label="Winner">{e.label}</td>
                    <td data-label="Status">
                      <Chip tone={st.tone}>{st.label}</Chip>
                      {expired ? <div className="small muted">expired {formatUtcDeadline(e.deadline)}</div> : null}
                      {e.status === "claimed" ? <div className="small muted">{formatUtcDateTime(e.claimedAt)}</div> : null}
                    </td>
                    <td className="num" data-label="USD">{formatCentsPlain(e.usdCents)}</td>
                    <td className="num" data-label="XLM">{hasXlm ? formatXlm(e.stroops) : <span className="muted">not paid</span>}</td>
                    <td data-label="Received at">
                      {e.status === "pending" ? (
                        <span className="muted">{memoBlocked ? "exchange address, no memo possible" : destinationText(e)}</span>
                      ) : (
                        <Received entry={e} />
                      )}
                      {fix ? (
                        <div className="small muted">
                          {e.destination.kind === "claim" ? "The organizer made a new claim link" : fix.wasListedAs ? `Was blocked: ${fix.wasListedAs} deposit address needs a memo. Address fixed` : "The organizer replaced this address"} before {round !== null ? roundLabel(round).toLowerCase() : "payment"} · <TxLink hash={fix.tx} />
                        </div>
                      ) : null}
                    </td>
                    <td data-label="Round" style={{ whiteSpace: "nowrap" }}>{round !== null ? roundLabel(round) : <span className="muted">—</span>}</td>
                    <td data-label="Transaction">
                      {tx ? <TxLink hash={tx} /> : <span className="muted">—</span>}
                      {e.status === "held" && !expired ? (
                        <ClaimLinkActions runId={run.id} entry={e} />
                      ) : null}
                      {expired && !isRecordedRun(run.id) ? <ReclaimButton run={run} entry={e} onDone={reload} /> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {contractUrl ? (
          <div className="panel-body small muted" style={{ borderTop: "1px solid var(--border)" }}>
            {rounds > 0 || run.refusals.length > 0 ? <LinkSource source={txs.source} hasLinks={txs.pays.length > 0 || txs.refusalTxs.length > 0 || txs.pay !== undefined} /> : null}
            Every payment and refusal is also an event on the <a href={contractUrl} target="_blank" rel="noreferrer noopener">{contract === deployedContractId() ? "Purse contract" : "earlier Purse contract that holds this run"}</a>.
          </div>
        ) : null}
      </section>

      <CheckReceipt run={run} />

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
