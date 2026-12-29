import { ClaimLinkRow, CopyAllLinks } from "../components/ClaimLinkRow";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { Entry, Run } from "@purse/client";
import { RunGate } from "../components/RunGate";
import { AddressSkeleton } from "../components/Skeletons";
import { isDemoRun } from "../lib/demoRuns";
import { MemoAttribution } from "../components/Memo";
import { FixAddress } from "../components/FixAddress";
import { Chip, DestinationText, Notice, RunSteps, TxLink, useTitle } from "../components/ui";
import { PageHead, type How } from "../components/PageHead";
import { useChecks } from "../hooks/useChecks";
import { claimLinkFor } from "../lib/claimLinks";
import { isReady, type CheckResult } from "../lib/readiness";
import { formatUsdCents, nameList, pluralize } from "../lib/format";
import { runOrigin } from "../lib/client";
import { entryStatus, runName } from "../lib/entryView";
import { paymentState, pendingEntries } from "../lib/rounds";

function resultChip(r: CheckResult | undefined) {
  if (!r || r.status === "checking") return <Chip tone="muted" busy>Checking…</Chip>;
  if (r.status === "ready") return <Chip tone={r.code === "claim_link" ? "accent" : "ok"}>{r.code === "claim_link" ? "Claim link" : "Ready"}</Chip>;
  if (r.status === "blocked") return <Chip tone="bad">Blocked</Chip>;
  return <Chip tone="warn">Could not check</Chip>;
}

const HOW: How = {
  steps: [
    { title: "Each address is looked up", text: "On testnet, and in a list of exchange addresses." },
    { title: "Fix what is blocked", text: "Or pay the others first and fix it later." },
    { title: "Save the claim links", text: "A winner without a wallet gets one." },
    { title: "Continue to payment", text: "Nothing is paid before you sign there." },
  ],
  note: "This site checks the addresses, not the contract.",
};

const cents = (entries: Entry[]) => entries.reduce((sum, e) => sum + e.usdCents, 0n);

export function readySummary(run: Run, results: Record<number, CheckResult>) {
  const pending = pendingEntries(run);
  const ready = pending.filter((e) => isReady(results[e.index]));
  const blocked = pending.filter((e) => results[e.index]?.status === "blocked");
  const errored = pending.filter((e) => results[e.index]?.status === "error");
  const checking = pending.filter((e) => !results[e.index] || results[e.index].status === "checking");
  const readyCents = cents(ready);
  return { pending, ready, blocked, errored, checking, readyCents };
}

/** `saving`: the run is on its way to the network. It can be read and checked, but not fixed or paid yet. */
export function CheckView({ run, reload, saving }: { run: Run; reload: () => void; saving?: "now" | "slow" }) {
  useTitle(saving ? "Demo payout" : `Check addresses, run ${run.id}`);
  const { results, recheck, running } = useChecks(run);
  const state = paymentState(run);
  const origin = runOrigin(run);
  const sum = readySummary(run, results);
  const id = run.id.toString();
  const [fixed, setFixed] = useState<{ label: string; txHash: string } | null>(null);

  const claimEntries = saving ? [] : run.entries.filter((e) => e.destination.kind === "claim" && (e.status === "pending" || claimLinkFor(run.id, e)));

  return (
    <div className="stack-lg">
      <PageHead
        title={saving ? "Demo payout" : "Check addresses"}
        line={`${runName(run)}. ${saving ? "Demo run on testnet" : origin.label}. ${pluralize(run.entries.length, "winner")}, ${formatUsdCents(run.totalUsdCents)}. Nothing is paid on this page.`}
        how={HOW}
      />
      <RunSteps current={2} />

      {state === "full" ? (
        <Notice tone="accent" title="Nobody on this run is waiting to be paid" action={<Link to={`/r/${id}`} className="btn">Open receipt</Link>}>
          Every prize is paid, or waiting for its winner to claim it.
        </Notice>
      ) : null}
      {state === "part" ? (
        <Notice tone="accent" title={`Part paid: ${pluralize(run.receipts.length, "round")} done, ${pluralize(sum.pending.length, "winner")} still to be paid`} action={<Link to={`/r/${id}`} className="btn">Open receipt</Link>}>
          Winners that were already paid are not touched. Fix a blocked address below, then pay the ones still waiting in a new round.
        </Notice>
      ) : null}
      {fixed ? (
        <Notice tone="ok" title={`${fixed.label}'s address was updated on-chain`}>
          Transaction: <TxLink hash={fixed.txHash} />. The address is being checked again; once it shows Ready it is included in the next payment. Nothing has been paid yet.
        </Notice>
      ) : null}

      {sum.pending.length > 0 ? (
        <section className="panel" aria-label="Result of the check">
          <div className="panel-body row between">
            <div role="status">
              {sum.checking.length > 0 ? (
                <p>Checking {pluralize(sum.pending.length, "address", "addresses")} on testnet…</p>
              ) : (
                <>
                  <p><strong>{sum.ready.length > 0 ? `${pluralize(sum.ready.length, "winner")} can be paid, ${formatUsdCents(sum.readyCents)}.` : "Nobody can be paid yet."}</strong></p>
                  {sum.blocked.length > 0 ? <p>{sum.blocked.length} blocked, {formatUsdCents(cents(sum.blocked))} ({nameList(sum.blocked)}). Fix the address below, now or after paying the others.</p> : null}
                  {sum.errored.length > 0 ? <p>{sum.errored.length} could not be checked, {formatUsdCents(cents(sum.errored))} ({nameList(sum.errored)}), and won't be paid. Check again.</p> : null}
                </>
              )}
            </div>
            {saving ? (
              <span className="row">
                <span id="saving-note"><Chip tone="muted" busy>{saving === "slow" ? "Still saving. The network is slower than usual" : "Saving this run on Stellar, a few seconds"}</Chip></span>
                <button type="button" className="btn primary" disabled aria-describedby="saving-note">Continue to payment</button>
              </span>
            ) : sum.ready.length > 0 && sum.checking.length === 0 ? (
              <span className="row">
                {isDemoRun(run) ? null : <Link to={`/run/${id}/fund`} className="small">Add funds first</Link>}
                <Link to={`/run/${id}/pay`} className="btn primary">
                  Continue to payment, {formatUsdCents(sum.readyCents)}
                </Link>
              </span>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="panel" aria-labelledby="chk-h">
        <div className="panel-head row between">
          <h2 id="chk-h">Winners</h2>
          <button type="button" className="btn" onClick={() => recheck()} disabled={running || sum.pending.length === 0}>{running ? "Checking…" : "Check again"}</button>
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
                  saving={saving !== undefined}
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
          <div className="panel-head">
            <h2 id="claim-h">Claim links</h2>
            <p className="muted">Anyone with a link can claim that prize. {claimEntries.some((e) => claimLinkFor(run.id, e)) ? "The links exist only in this browser tab, so save them before you close or reload it." : ""}</p>
          </div>
          <div className="panel-body stack">
            {claimEntries.map((e) => (
              <ClaimLinkRow key={e.index} run={run} entry={e} onReplaced={reload} />
            ))}
            <CopyAllLinks run={run} entries={claimEntries} />
          </div>
        </section>
      ) : null}
    </div>
  );
}

function FragmentRows({ run, entry, result, saving, onRetry, onFixed }: { run: Run; entry: Entry; result: CheckResult | undefined; saving: boolean; onRetry: () => void; onFixed: (txHash: string) => void }) {
  const done = entry.status !== "pending";
  const fixable = !done && !saving && (result?.status === "blocked" || result?.status === "error");
  return (
    <>
      <tr className="has-sub">
        <td data-label="Winner" className="lead-cell">{entry.label}</td>
        <td className="num usd" data-label="USD">{formatUsdCents(entry.usdCents)}</td>
        <td data-label="Where it goes"><DestinationText entry={entry} /></td>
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
  return <RunGate param={runId} skeleton={<AddressSkeleton />}>{(run, reload) => <CheckView run={run} reload={reload} />}</RunGate>;
}
