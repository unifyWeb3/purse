import { useState } from "react";
import { Link } from "react-router-dom";
import { demoRunId, deployment, isDeploymentReady } from "../deployment";
import { useRate, useRun } from "../hooks/data";
import { OracleStrip } from "../components/Oracle";
import { NotLive, TryDemoButton } from "../components/Layout";
import { RunTable } from "../components/RunTable";
import { Notice, SkeletonRows, useTitle } from "../components/ui";
import { formatBps, formatRate, formatUsdCents, formatXlm, quoteStroops } from "../lib/format";
import { runOrigin } from "../lib/client";
import { paymentState, pendingEntries } from "../lib/rounds";
import { limitPercent } from "../lib/limits";
import { localRunIds } from "../lib/txstore";

export default function Landing() {
  useTitle("Dollar-priced prizes, paid in XLM");
  const rate = useRate(60_000);
  const runId = demoRunId();
  const { load, reload } = useRun(isDeploymentReady() ? runId : null);
  const [mine] = useState(localRunIds);
  const [selected, setSelected] = useState<number | null>(null);

  const median = rate.load.state === "ready" && rate.load.data.status === "fresh" ? rate.load.data.proof.medianPrice : null;

  return (
    <div className="stack-lg">
      <section className="hero stack">
        <h1>Pay hackathon winners in XLM, at a rate anyone can check.</h1>
        <p>For organizers who promise prizes in dollars. Purse checks every address, converts at two live prices, pays everyone at once and publishes the receipt. Winners without a wallet claim from a link.</p>
      </section>

      <section aria-labelledby="oracle-h" className="stack">
        <h2 id="oracle-h" className="eyebrow">XLM / USD right now</h2>
        <OracleStrip load={rate.load} reading={rate.reading} onRefresh={rate.refresh} />
      </section>

      <section className="panel" aria-labelledby="run-h">
        {!isDeploymentReady() ? (
          <div className="panel-body stack">
            <NotLive />
            <div className="row"><TryDemoButton /><Link to="/new" className="btn">New run</Link></div>
          </div>
        ) : runId === null ? (
          <div className="panel-body stack">
            <h2 id="run-h">No runs yet</h2>
            <p className="muted">No seeded demo run is listed for this deployment. Create a fresh demo run or build your own.</p>
            <div className="row"><TryDemoButton /><Link to="/new" className="btn">New run</Link></div>
          </div>
        ) : load.state === "loading" ? (
          <div className="panel-body"><SkeletonRows rows={4} /></div>
        ) : load.state === "error" || load.state === "undeployed" ? (
          <div className="panel-body stack">
            <Notice tone="bad" title="Could not load the run from testnet" action={<button type="button" className="btn" onClick={reload}>Retry</button>}>
              Nothing is shown as a placeholder. Try again in a moment.
            </Notice>
          </div>
        ) : load.data === null ? (
          <div className="panel-body stack">
            <h2 id="run-h">No run with this ID</h2>
            <p className="muted">The deployment lists demo run #{runId.toString()}, but the contract has no such run.</p>
            <div className="row"><TryDemoButton /><Link to="/new" className="btn">New run</Link></div>
          </div>
        ) : (
          (() => {
            const run = load.data;
            const origin = runOrigin(run);
            const state = paymentState(run);
            const waiting = pendingEntries(run).length;
            const sel = selected !== null ? run.entries[selected] : undefined;
            return (
              <>
                <div className="panel-head row between">
                  <div>
                    <h2 id="run-h">{run.name}</h2>
                    <p className="muted">
                      {origin.label} · {run.entries.length} winners · <strong className="num" style={{ color: "var(--text)" }}>{formatUsdCents(run.totalUsdCents)}</strong> total
                      {run.refusals.length > 0 ? ` · ${run.refusals.length} refused ${run.refusals.length === 1 ? "attempt" : "attempts"}` : ""}
                    </p>
                  </div>
                  <span className="muted small">{state === "full" ? "Paid" : state === "part" ? "Part paid" : "Not paid yet"}</span>
                </div>
                <RunTable run={run} selected={selected} onSelect={setSelected} />
                <div className="panel-body row rule">
                  {state === "full" ? (
                    <>
                      <Link to={`/r/${run.id.toString()}`} className="btn">Open receipt</Link>
                      <TryDemoButton />
                      <span className="muted small">This run is already paid. A fresh demo run lets you do the address check and payment yourself.</span>
                    </>
                  ) : state === "part" ? (
                    <>
                      <Link to={`/run/${run.id.toString()}/check`} className="btn primary">Check the {waiting} unpaid {waiting === 1 ? "winner" : "winners"}</Link>
                      <Link to={`/r/${run.id.toString()}`} className="btn">Open receipt</Link>
                      <span className="muted small">Part paid: {run.receipts.length === 1 ? "one round" : `${run.receipts.length} rounds`} done. A blocked address can be fixed, then paid in a new round.</span>
                    </>
                  ) : (
                    <Link to={`/run/${run.id.toString()}/check`} className="btn primary">Run address check</Link>
                  )}
                </div>
                <div className="panel-body rule" aria-live="polite">
                  {sel ? (
                    <p>
                      Selected: <strong>{sel.label}</strong> — {formatUsdCents(sel.usdCents)}
                      {sel.stroops > 0n ? (
                        <> · recorded {formatXlm(sel.stroops)} XLM</>
                      ) : median !== null ? (
                        <> · at midpoint {formatRate(median)} → {formatXlm(quoteStroops(sel.usdCents, median))} XLM</>
                      ) : (
                        <> · XLM amount unavailable (live price unavailable)</>
                      )}
                    </p>
                  ) : (
                    <p className="muted">Select a winner to see their amount in XLM at the live midpoint price.</p>
                  )}
                  <p className="muted small">
                    Any price older than its limit, or a gap over {limitPercent(deployment.limits.maxDivergenceBps)} between the two sources → nothing is paid.
                    {deployment.refusalRunId != null ? <> <Link to={`/r/${deployment.refusalRunId}`}>See a payment the contract refused</Link>.</> : null}
                    {rate.load.state === "ready" && rate.load.data.status === "fresh" ? ` Current gap ${formatBps(rate.load.data.proof.divergenceBps)}.` : ""}
                  </p>
                </div>
              </>
            );
          })()
        )}
      </section>

      {mine.length > 0 ? (
        <section className="panel" aria-labelledby="mine-h">
          <div className="panel-head"><h2 id="mine-h">Runs you made in this browser</h2></div>
          <div className="panel-body stack">
            <div className="row">
              {mine.slice(0, 10).map((id) => (
                <span key={id} className="row nowrap"><Link to={`/r/${id}`}>Run #{id}</Link></span>
              ))}
            </div>
            <p className="muted small">Only this browser remembers the list. Anyone can open a run by its number.</p>
          </div>
        </section>
      ) : null}
    </div>
  );
}
