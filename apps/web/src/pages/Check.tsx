import { Link, useParams } from "react-router-dom";
import type { Entry, Run } from "@purse/client";
import { RunGate } from "../components/RunGate";
import { MemoAttribution } from "../components/Memo";
import { Chip, CopyButton, Notice } from "../components/ui";
import { BackLink } from "../components/ui";
import { useChecks } from "../hooks/useChecks";
import { getClaimLink } from "../lib/claimLinks";
import { isReady, type CheckResult } from "../lib/readiness";
import { formatCentsPlain, formatUsdCents, pluralize } from "../lib/format";
import { destinationSummary } from "../lib/address";
import { runOrigin } from "../lib/client";
import { isRunPaid } from "../lib/entryView";

function resultChip(r: CheckResult | undefined) {
  if (!r || r.status === "checking") return <Chip tone="muted" busy>Checking…</Chip>;
  if (r.status === "ready") return <Chip tone={r.code === "claim_link" ? "accent" : "ok"}>{r.code === "claim_link" ? "Claim link" : "Ready"}</Chip>;
  if (r.status === "blocked") return <Chip tone="bad">Blocked</Chip>;
  return <Chip tone="warn">Could not check</Chip>;
}

export function readySummary(run: Run, results: Record<number, CheckResult>) {
  const pending = run.entries.filter((e) => e.status === "pending");
  const ready = pending.filter((e) => isReady(results[e.index]));
  const blocked = pending.filter((e) => results[e.index]?.status === "blocked");
  const errored = pending.filter((e) => results[e.index]?.status === "error");
  const checking = pending.filter((e) => !results[e.index] || results[e.index].status === "checking");
  const readyCents = ready.reduce((sum, e) => sum + e.usdCents, 0n);
  return { pending, ready, blocked, errored, checking, readyCents };
}

function CheckView({ run }: { run: Run }) {
  const { results, recheck, running } = useChecks(run);
  const paid = isRunPaid(run);
  const origin = runOrigin(run);
  const sum = readySummary(run, results);
  const id = run.id.toString();

  const claimEntries = run.entries.filter((e) => e.destination.kind === "claim" && getClaimLink(run.id, e.index));

  return (
    <div className="stack-lg">
      <div className="row between">
        <BackLink to="/">Runs</BackLink>
        <span className="tag">{origin.label}</span>
      </div>
      <div className="stack">
        <h1 className="big">Address check</h1>
        <p className="muted">{run.name} · {pluralize(run.entries.length, "winner")} · {formatUsdCents(run.totalUsdCents)}</p>
      </div>

      {paid ? (
        <Notice tone="accent" title="This run is already paid" action={<Link to={`/r/${id}`} className="btn">Open receipt</Link>}>
          Address checks only apply before payment.
        </Notice>
      ) : null}

      <section className="panel" aria-labelledby="chk-h">
        <div className="panel-head row between">
          <h2 id="chk-h">Who can be paid</h2>
          <button type="button" className="btn small" onClick={() => recheck()} disabled={running || paid}>{running ? "Checking…" : "Re-run check"}</button>
        </div>
        <div className="table-wrap">
          <table aria-label="Address check results">
            <thead>
              <tr><th>Winner</th><th className="num">USD</th><th>What will receive</th><th>Result</th></tr>
            </thead>
            <tbody>
              {run.entries.map((e: Entry) => {
                const r = paid || e.status !== "pending" ? undefined : results[e.index];
                return (
                  <FragmentRows key={e.index} entry={e} result={r} done={e.status !== "pending"} onRetry={() => recheck(e.index)} />
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="panel-body" style={{ borderTop: "1px solid var(--border)" }}>
          <MemoAttribution />
        </div>
      </section>

      {claimEntries.length > 0 ? (
        <section className="panel" aria-labelledby="claim-h">
          <div className="panel-head"><h2 id="claim-h">Claim links</h2></div>
          <div className="panel-body stack">
            <p className="muted small">These links are bearer secrets: whoever opens one can claim that prize. They exist only in this browser tab — copy them now; they can't be recovered after you leave.</p>
            {claimEntries.map((e) => (
              <div key={e.index} className="row between">
                <span>{e.label} · {formatUsdCents(e.usdCents)}</span>
                <CopyButton text={() => getClaimLink(run.id, e.index) ?? ""} label="Copy claim link" />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {!paid ? (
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

function FragmentRows({ entry, result, done, onRetry }: { entry: Entry; result: CheckResult | undefined; done: boolean; onRetry: () => void }) {
  return (
    <>
      <tr className="has-sub">
        <td>{entry.label}</td>
        <td className="num">{formatCentsPlain(entry.usdCents)}</td>
        <td className="mono">{destinationSummary(entry.destination)}</td>
        <td>{done ? <Chip tone="muted">Already processed</Chip> : resultChip(result)}</td>
      </tr>
      <tr className="sub">
        <td colSpan={4}>
          {done ? (
            "This winner is no longer waiting to be paid."
          ) : !result || result.status === "checking" ? (
            "Looking this address up on testnet…"
          ) : (
            <>
              {result.status === "ready" && result.headline !== "Ready" ? <>{result.headline}. </> : null}
              {result.detail}
              {result.status === "blocked" && result.meta ? <> <span className="muted">({result.meta})</span></> : null}
              {result.status === "error" ? <> <button type="button" className="btn link" onClick={onRetry}>Retry</button></> : null}
            </>
          )}
        </td>
      </tr>
    </>
  );
}

export default function CheckPage() {
  const { runId } = useParams();
  return <RunGate param={runId}>{(run) => <CheckView run={run} />}</RunGate>;
}
