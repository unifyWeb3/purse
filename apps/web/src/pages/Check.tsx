import { ClaimLinkRow, CopyAllLinks } from "../components/ClaimLinkRow";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { Entry, Run } from "@purse/client";
import { RunGate } from "../components/RunGate";
import { MemoAttribution } from "../components/Memo";
import { FixAddress } from "../components/FixAddress";
import { Chip, Notice, RunSteps, TxLink, useTitle } from "../components/ui";
import { BackLink } from "../components/ui";
import { useChecks } from "../hooks/useChecks";
import { claimLinkFor } from "../lib/claimLinks";
import { isReady, type CheckResult } from "../lib/readiness";
import { formatCentsPlain, formatUsdCents, pluralize } from "../lib/format";
import { destinationSummary } from "../lib/address";
import { runOrigin } from "../lib/client";
import { entryStatus, destinationText } from "../lib/entryView";
import { paymentState, pendingEntries } from "../lib/rounds";

function resultChip(r: CheckResult | undefined) {
  if (!r || r.status === "checking") return <Chip tone="muted" busy>Checking…</Chip>;
  if (r.status === "ready") return <Chip tone={r.code === "claim_link" ? "accent" : "ok"}>{r.code === "claim_link" ? "Claim link" : "Ready"}</Chip>;
  if (r.status === "blocked") return <Chip tone="bad">Blocked</Chip>;
  return <Chip tone="warn">Could not check</Chip>;
}

export function readySummary(run: Run, results: Record<number, CheckResult>) {
  const pending = pendingEntries(run);
  const ready = pending.filter((e) => isReady(results[e.index]));
  const blocked = pending.filter((e) => results[e.index]?.status === "blocked");
  const errored = pending.filter((e) => results[e.index]?.status === "error");
  const checking = pending.filter((e) => !results[e.index] || results[e.index].status === "checking");
  const readyCents = ready.reduce((sum, e) => sum + e.usdCents, 0n);
  return { pending, ready, blocked, errored, checking, readyCents };
}

function CheckView({ run, reload }: { run: Run; reload: () => void }) {
  useTitle(`Address check, run ${run.id}`);
  const { results, recheck, running } = useChecks(run);
  const state = paymentState(run);
  const origin = runOrigin(run);
  const sum = readySummary(run, results);
  const id = run.id.toString();
  const [fixed, setFixed] = useState<{ label: string; txHash: string } | null>(null);

  const claimEntries = run.entries.filter((e) => e.destination.kind === "claim" && (e.status === "pending" || claimLinkFor(run.id, e)));

  return (
    <div className="stack-lg">
      <div className="row between">
        <BackLink to="/">Runs</BackLink>
        <span className="tag">{origin.label}</span>
      </div>
      <div className="stack">
        <RunSteps current={2} />
        <h1 className="big">Address check</h1>
        <p className="muted">{run.name} · {pluralize(run.entries.length, "winner")} · {formatUsdCents(run.totalUsdCents)}</p>
      </div>

      {state === "full" ? (
        <Notice tone="accent" title="Every winner on this run has been processed" action={<Link to={`/r/${id}`} className="btn">Open receipt</Link>}>
          There is nothing left to check or pay.
        </Notice>
      ) : null}
      {state === "part" ? (
        <Notice tone="accent" title={`Part paid — ${pluralize(run.receipts.length, "round")} done, ${sum.pending.length} still waiting`} action={<Link to={`/r/${id}`} className="btn">Open receipt</Link>}>
          Winners that were already paid are not touched. Fix a blocked address below, then pay the ones still waiting in a new round.
        </Notice>
      ) : null}
      {fixed ? (
        <Notice tone="ok" title={`${fixed.label}'s address was updated on-chain`}>
          Transaction: <TxLink hash={fixed.txHash} />. The address is being checked again; once it shows Ready it is included in the next payment. Nothing has been paid yet.
        </Notice>
      ) : null}

      <section className="panel" aria-labelledby="chk-h">
        <div className="panel-head row between">
          <h2 id="chk-h">Who can be paid</h2>
          <button type="button" className="btn small" onClick={() => recheck()} disabled={running || sum.pending.length === 0}>{running ? "Checking…" : "Re-run check"}</button>
        </div>
        <div className="table-wrap">
          <table aria-label="Address check results" className="cards-narrow">
            <thead>
              <tr><th scope="col">Winner</th><th scope="col" className="num">USD</th><th scope="col">Where it goes</th><th scope="col">Status</th></tr>
            </thead>
            <tbody>
              {run.entries.map((e: Entry) => (
                <FragmentRows
                  key={e.index}
                  run={run}
                  entry={e}
                  result={e.status === "pending" ? results[e.index] : undefined}
                  onRetry={() => recheck(e.index)}
                  onFixed={(txHash) => {
                    setFixed({ label: e.label, txHash });
                    reload();
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
        <div className="panel-body rule">
          <MemoAttribution />
        </div>
      </section>

      {claimEntries.length > 0 ? (
        <section className="panel" aria-labelledby="claim-h">
          <div className="panel-head"><h2 id="claim-h">Claim links</h2></div>
          <div className="panel-body stack">
            <p className="muted small">Anyone with this link can claim the prize. It exists only in this browser tab, so save it before you close or reload the page.</p>
            {claimEntries.map((e) => (
              <ClaimLinkRow key={e.index} run={run} entry={e} onReplaced={reload} />
            ))}
            <CopyAllLinks run={run} entries={claimEntries} />
          </div>
        </section>
      ) : null}

      {sum.pending.length > 0 ? (
        <section className="row between" aria-live="polite">
          <p>
            {sum.checking.length > 0 ? "Checking…" : `${sum.ready.length} ready · ${sum.blocked.length} blocked`}
            {sum.errored.length > 0 ? ` · ${sum.errored.length} could not be checked (not counted as ready)` : ""}
          </p>
          {sum.ready.length > 0 && sum.checking.length === 0 ? (
            <Link to={`/run/${id}/pay`} className="btn primary">
              Pay {sum.ready.length} {sum.ready.length === 1 ? "winner" : "winners"} — {formatUsdCents(sum.readyCents)}
            </Link>
          ) : (
            <button type="button" className="btn primary" disabled>
              {sum.checking.length > 0 ? "Checking…" : "No winners ready to pay"}
            </button>
          )}
        </section>
      ) : null}
    </div>
  );
}

function FragmentRows({ run, entry, result, onRetry, onFixed }: { run: Run; entry: Entry; result: CheckResult | undefined; onRetry: () => void; onFixed: (txHash: string) => void }) {
  const done = entry.status !== "pending";
  const fixable = !done && (result?.status === "blocked" || result?.status === "error");
  return (
    <>
      <tr className="has-sub">
        <td data-label="Winner">{entry.label}</td>
        <td className="num" data-label="USD">{formatCentsPlain(entry.usdCents)}</td>
        <td data-label="Where it goes"><span className="mono" title={destinationSummary(entry.destination)}>{destinationText(entry)}</span></td>
        <td data-label="Status">{done ? <Chip tone="muted">{`Already ${entryStatus(entry, true).label.toLowerCase()}`}</Chip> : resultChip(result)}</td>
      </tr>
      <tr className="sub">
        <td colSpan={4}>
          {done ? (
            "This winner is no longer waiting to be paid, so it is not part of the next payment."
          ) : !result || result.status === "checking" ? (
            "Looking this address up on testnet…"
          ) : (
            <>
              {result.status === "ready" && result.headline !== "Ready" ? <>{result.headline.replace(/\.$/, "")}. </> : null}
              {result.detail}
              {result.status === "blocked" && result.meta ? <> <span className="muted">({result.meta})</span></> : null}
              {result.status === "error" ? <> <button type="button" className="btn link" onClick={onRetry}>Retry</button></> : null}
            </>
          )}
          {fixable ? <div className="gap-top"><FixAddress run={run} entry={entry} onFixed={onFixed} /></div> : null}
        </td>
      </tr>
    </>
  );
}

export default function CheckPage() {
  const { runId } = useParams();
  return <RunGate param={runId}>{(run, reload) => <CheckView run={run} reload={reload} />}</RunGate>;
}
