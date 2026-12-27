import { MAX_WINNERS_PER_ROUND } from "../constants";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { Entry, Run } from "@purse/client";
import { RunGate } from "../components/RunGate";
import { RateProofTable, RefusalPanel } from "../components/Oracle";
import { NotLive } from "../components/Layout";
import { BackLink, Chip, CopyButton, Notice, Skeleton, TxLink } from "../components/ui";
import { ClaimLinkRow } from "../components/ClaimLinkRow";
import { canFundClaims } from "../lib/claimLinks";
import { isDemoRun } from "../lib/demoRuns";
import { useRate } from "../hooks/data";
import { useChecks } from "../hooks/useChecks";
import { useWallet } from "../hooks/useWallet";
import { createSignedPurseClient, getPurseClient, isDeploymentUnavailable } from "../lib/client";
import { DemoApiError, payDemoRun } from "../lib/demoApi";
import { ClaimLinkActions } from "../components/ClaimLinkActions";
import { createWalletSigner, describeSendProblem, type WalletSigner } from "../lib/wallet";
import { waitForEffect } from "../lib/settle";
import { GetTestXlm } from "../components/GetTestXlm";
import { recordPayTx, recordRefusalTx } from "../lib/txstore";
import { useRunTxs } from "../hooks/useRunTxs";
import { formatCentsPlain, formatRate, formatUsdCents, formatXlm, pluralize, quoteStroops } from "../lib/format";
import { destinationText, entryStatus } from "../lib/entryView";
import { entriesByRound, paymentState, pendingEntries, roundLabel, roundTx, totalsAcrossRounds } from "../lib/rounds";
import { runOrigin } from "../lib/client";
import { isReady } from "../lib/readiness";
import { readySummary } from "./Check";

function PayView({ run, reload }: { run: Run; reload: () => void }) {
  const state = paymentState(run);
  const done = state === "full";
  const id = run.id.toString();
  const origin = runOrigin(run);
  const waiting = pendingEntries(run);
  const isDemoOrganizer = isDemoRun(run);
  const wallet = useWallet();
  const rate = useRate();
  const { results, running } = useChecks(done ? null : run);
  const sum = readySummary(run, results);

  const [paying, setPaying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [unfunded, setUnfunded] = useState(false);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [lastRefusalTx, setLastRefusalTx] = useState<string | null>(null);
  const [linksSaved, setLinksSaved] = useState(false);
  const [lastPaidTx, setLastPaidTx] = useState<string | null>(null);

  const quote = rate.load.state === "ready" ? rate.load.data : null;
  const fresh = quote?.status === "fresh" ? quote.proof : null;
  const walletOk = isDemoOrganizer || (wallet.address !== null && wallet.address === run.organizer);
  // A Stellar transaction has a size limit, so long prize lists are paid in batches.
  const thisRound = sum.ready.slice(0, MAX_WINNERS_PER_ROUND);
  const thisRoundCents = thisRound.reduce((a, e) => a + e.usdCents, 0n);
  // Paying locks a claim prize until its deadline, and the link exists only in this tab.
  const claimsToFund = isDemoOrganizer ? [] : thisRound.filter((e) => e.destination.kind === "claim");
  const canPay = !done && !paying && fresh !== null && sum.ready.length > 0 && !running && sum.checking.length === 0 && walletOk && canFundClaims(run.id, claimsToFund, linksSaved);
  const linksHere = canFundClaims(run.id, claimsToFund, true);

  async function pay() {
    setPaying(true);
    setError(null);
    setUnfunded(false);
    let signer: WalletSigner | null = null;
    const indices = thisRound.map((e) => e.index);
    try {
      let txHash: string;
      let refused: boolean;
      if (isDemoOrganizer) {
        const res = await payDemoRun(run.id, indices);
        txHash = res.txHash;
        refused = res.outcome === "refused";
      } else {
        const address = wallet.address;
        if (!address) throw new Error("no wallet");
        if (claimsToFund.length > 0 && (await claimLinksReplaced(run.id, claimsToFund))) {
          setLinksSaved(false);
          setError("A claim link was replaced in another tab, so nothing was paid. Save the new link from that tab, or make a new one here.");
          reload();
          return;
        }
        signer = await createWalletSigner(address);
        const client = createSignedPurseClient(signer);
        const res = await client.payRun({ organizer: address, runId: run.id, entryIndices: indices });
        txHash = res.txHash;
        refused = res.outcome.status === "refused";
      }
      if (refused) {
        recordRefusalTx(run.id, txHash);
        setLastRefusalTx(txHash);
      } else {
        recordPayTx(run.id, txHash);
        setLastPaidTx(txHash);
        setLinksSaved(false); // the next round has its own links to save
      }
      reload();
      rate.refresh();
      window.scrollTo({ top: 0 }); // the result and the claim link are at the top
    } catch (e) {
      if (e instanceof DemoApiError) setError(e.message);
      else if (isDeploymentUnavailable(e)) setError("Purse isn't live on testnet yet.");
      else {
        const problem = describeSendProblem(e, signer?.signed ?? false, "paid");
        if (problem.kind !== "unknown") {
          setError(problem.message);
          setUnfunded(problem.kind === "no-account");
          return;
        }
        setConfirming(true);
        const settled = await waitForEffect(
          async () => {
            const latest = await getPurseClient().getRun(run.id);
            if (!latest) return null;
            if (indices.every((i) => latest.entries[i]?.status !== "pending")) return "paid";
            return latest.refusals.length > run.refusals.length ? "refused" : null;
          },
          { stop: () => gone.current },
        );
        if (gone.current) return;
        if (settled === null) setError("The network never accepted this payment, so nothing was paid. You can pay again.");
        setLinksSaved(false);
        reload();
      }
    } finally {
      setPaying(false);
      setConfirming(false);
    }
  }

  const txs = useRunTxs(run);
  const lastRefusal = run.refusals.length > 0 ? run.refusals[run.refusals.length - 1] : null;

  if (done) {
    const totals = totalsAcrossRounds(run.receipts);
    return (
      <div className="stack-lg">
        <div className="row between"><BackLink to={`/run/${id}/check`}>Address check</BackLink><span className="tag">{origin.label}</span></div>
        <h1 className="big">Pay run</h1>
        <Notice tone="ok" title={`Run paid — ${formatUsdCents(totals.usdCents)} converted · ${formatXlm(totals.stroops)} XLM${run.receipts.length > 1 ? ` in ${run.receipts.length} rounds` : ""}`}>
          Converted at the midpoint of two live prices. {run.receipts.length > 1 ? "Each round's proof is below and recorded on-chain." : "The proof below is recorded on-chain."}
        </Notice>
        {run.receipts.map((receipt, i) => (
          <section key={i} className="stack">
            <h2 className="eyebrow">{roundLabel(i + 1)} · payment transaction {roundTx(txs, i + 1, run.receipts.length) ? <TxLink hash={roundTx(txs, i + 1, run.receipts.length)} /> : <span className="muted">{txs.source === "looking" ? "looking up…" : "link unavailable"}</span>}</h2>
            <RateProofTable proof={receipt.rate} caption={`${roundLabel(i + 1)} rate proof`} />
          </section>
        ))}
        <PayoutRows run={run} />
        <div className="row">
          <Link to={`/r/${id}`} className="btn primary">Open receipt</Link>
          <CopyButton text={() => `${window.location.origin}/r/${id}`} label="Copy receipt link" />
        </div>
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <div className="row between"><BackLink to={`/run/${id}/check`}>Address check</BackLink><span className="tag">{origin.label}</span></div>
      <div className="stack">
        <h1 className="big">Pay run</h1>
        <p className="muted">{run.name}</p>
      </div>

      {state === "part" ? (
        <Notice tone="accent" title={`Part paid — ${pluralize(run.receipts.length, "round")} done, ${pluralize(waiting.length, "winner")} still waiting`} action={<Link to={`/r/${id}`} className="btn">Open receipt</Link>}>
          {lastPaidTx ? <>The round you just paid: <TxLink hash={lastPaidTx} />. </> : null}
          Winners already paid are not shown here and are not paid twice.
          {run.entries.filter((e) => e.status === "held").map((e) => (
            <span key={e.index} className="row" style={{ marginTop: 8 }}>
              <span>{formatUsdCents(e.usdCents)} is waiting for {e.label}, who has no wallet.</span>
              <ClaimLinkActions runId={run.id} entry={e} />
            </span>
          ))}
        </Notice>
      ) : null}

      <section className="panel" aria-labelledby="s1">
        <div className="panel-head row between">
          <h2 id="s1">Step 1 · Read the rate from two sources</h2>
          <button type="button" className="btn small" onClick={rate.refresh} disabled={rate.reading || paying}>{rate.reading ? "Reading…" : "Check prices again"}</button>
        </div>
        <div className="panel-body">
          {rate.load.state === "loading" ? (
            <div className="stack" role="status"><Skeleton height={20} /><Skeleton height={20} /></div>
          ) : rate.load.state === "undeployed" ? (
            <NotLive />
          ) : rate.load.state === "error" || !quote ? (
            <Notice tone="bad" title="Could not read the prices — nothing was paid.">Prices are unavailable right now. Check again in a moment.</Notice>
          ) : quote.status === "fresh" ? (
            <RateProofTable proof={quote.proof} caption="Live rate proof" />
          ) : (
            <RefusalPanel refusal={quote.refusal} onRetry={rate.refresh} retrying={rate.reading} />
          )}
        </div>
      </section>

      {lastRefusal && (state === "none" || lastRefusalTx) ? (
        <section className="stack">
          <h2 className="eyebrow">Last attempt on-chain</h2>
          <RefusalPanel refusal={lastRefusal} />
          {lastRefusalTx ? <p className="small">Refusal transaction: <TxLink hash={lastRefusalTx} /></p> : null}
        </section>
      ) : null}

      <section className="panel" aria-labelledby="s2">
        <div className="panel-head"><h2 id="s2">Step 2 · Convert and pay</h2></div>
        <div className="table-wrap">
          <table aria-label="Payment preview">
            <thead>
              <tr><th>Winner</th><th className="num">USD</th><th className="num">XLM</th><th>Status</th></tr>
            </thead>
            <tbody>
              {waiting.map((e) => {
                const r = results[e.index];
                const ready = isReady(r);
                return (
                  <tr key={e.index}>
                    <td>{e.label}<div className="mono muted small">{destinationText(e)}</div></td>
                    <td className="num">{formatCentsPlain(e.usdCents)}</td>
                    <td className="num">{ready && fresh ? formatXlm(quoteStroops(e.usdCents, fresh.medianPrice)) : <span className="muted">{!ready ? "—" : rate.load.state === "loading" ? "reading…" : "unavailable"}</span>}</td>
                    <td>
                      {!r || r.status === "checking" ? <Chip tone="muted" busy>Checking…</Chip> : ready ? <Chip tone="ok">Ready</Chip> : r.status === "blocked" ? <Chip tone="bad">Not paid (blocked)</Chip> : <Chip tone="warn">Could not check — not paid</Chip>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="panel-body stack" style={{ borderTop: "1px solid var(--border)" }}>
          {waiting.some((e) => results[e.index]?.status === "blocked") ? (
            <p className="muted small">A blocked winner is left out of this round and stays unpaid. <Link to={`/run/${id}/check`}>Fix the address</Link> and pay them in a later round.</p>
          ) : null}
          {sum.ready.length > thisRound.length ? (
            <p className="muted small">Winners are paid {MAX_WINNERS_PER_ROUND} at a time. The other {sum.ready.length - thisRound.length} can be paid right after this round.</p>
          ) : null}
          {fresh ? <p className="muted small">Preview at the midpoint, {formatRate(fresh.medianPrice)} XLM/USD. The exact amounts are fixed by the rate read when the payment is confirmed.</p> : null}
          {!isDemoOrganizer ? (
            wallet.address === null ? (
              <Notice tone="accent" title="Connect the organizer wallet to pay" action={<button type="button" className="btn" onClick={() => void wallet.connect()} disabled={wallet.busy}>{wallet.busy ? "Connecting…" : "Connect wallet"}</button>}>
                This run belongs to a wallet account. Payments are signed in your wallet.
                {wallet.error ? <span className="err" style={{ display: "block" }}>{wallet.error}</span> : null}
              </Notice>
            ) : wallet.address !== run.organizer ? (
              <Notice tone="warn" title="This wallet didn't create the run">Connect the wallet that created this run to pay it.</Notice>
            ) : null
          ) : null}
          {claimsToFund.length > 0 ? (
            <Notice tone="warn" title={claimsToFund.length === 1 ? "Save the claim link before you pay" : "Save the claim links before you pay"}>
              {claimsToFund.map((e) => (
                <ClaimLinkRow key={e.index} run={run} entry={e} onReplaced={() => { setLinksSaved(false); reload(); }} />
              ))}
              <label className="row" style={{ marginTop: 8 }}>
                <input type="checkbox" checked={linksSaved && linksHere} disabled={!linksHere} onChange={(ev) => setLinksSaved(ev.target.checked)} />
                <span>I've saved {claimsToFund.length === 1 ? "it" : "them"}. Without the link, the prize stays locked until its deadline.</span>
              </label>
            </Notice>
          ) : null}
          {confirming ? (
            <Notice tone="warn" title="Checking whether the payment went through">
              The network was slow to answer. Keep this page open: it shows the result as soon as it's certain, at most 6 minutes from now. No winner can be paid twice in a run.
            </Notice>
          ) : null}
          {error ? <Notice tone="bad" title="Payment didn't go through" action={unfunded && wallet.address ? <GetTestXlm address={wallet.address} onFunded={() => { setError(null); setUnfunded(false); }} /> : undefined}>{error}</Notice> : null}
          <div className="row between" aria-live="polite">
            <p>
              {sum.checking.length > 0 ? "Checking addresses…" : `${pluralize(sum.ready.length, "winner")} ready · ${sum.blocked.length} blocked${sum.errored.length ? ` · ${sum.errored.length} not checked` : ""}`}
            </p>
            {sum.ready.length === 0 && sum.checking.length === 0 && sum.blocked.length > 0 ? (
              <Link to={`/run/${id}/check`} className="btn primary">
                {sum.blocked.length === 1 ? `Fix ${sum.blocked[0].label}'s address` : `Fix ${sum.blocked.length} addresses`}
              </Link>
            ) : (
            <button type="button" className="btn primary" disabled={!canPay} onClick={pay}>
              {confirming ? "Checking…" : paying ? "Waiting for confirmation…" : sum.checking.length > 0 ? "Checking addresses…" : `Pay ${thisRound.length} ${thisRound.length === 1 ? "winner" : "winners"} — ${formatUsdCents(thisRoundCents)}`}
            </button>
            )}
          </div>
          {!canPay && !paying && fresh === null && rate.load.state !== "loading" ? <p className="muted small">Paying is disabled until both prices are inside the limits.</p> : null}
        </div>
      </section>
    </div>
  );
}

/** Paying a replaced link would lock the prize, so look at the contract once more first. */
async function claimLinksReplaced(runId: bigint, entries: Entry[]): Promise<boolean> {
  const latest = await getPurseClient().getRun(runId);
  return entries.some((e) => {
    const now = latest?.entries[e.index]?.destination;
    return e.destination.kind === "claim" && (now?.kind !== "claim" || now.pubkeyHex !== e.destination.pubkeyHex);
  });
}

function PayoutRows({ run }: { run: Run }) {
  const txs = useRunTxs(run);
  const total = run.receipts.length;
  return (
    <div className="panel table-wrap">
      <table aria-label="Payouts">
        <thead>
          <tr><th>Round</th><th>Winner</th><th className="num">USD</th><th className="num">XLM</th><th>Status</th><th>Tx / link</th></tr>
        </thead>
        <tbody>
          {entriesByRound(run).map(({ entry: e, round }) => {
            const st = entryStatus(e, true);
            const tx = round !== null ? roundTx(txs, round, total) : undefined;
            return (
              <tr key={e.index}>
                <td>{round !== null ? roundLabel(round) : <span className="muted">—</span>}</td>
                <td>{e.label}</td>
                <td className="num">{formatCentsPlain(e.usdCents)}</td>
                <td className="num">{e.stroops > 0n ? formatXlm(e.stroops) : <span className="muted">not paid</span>}</td>
                <td><Chip tone={st.tone}>{st.label}</Chip></td>
                <td>
                  {e.status === "paid" ? <TxLink hash={tx} looking={txs.source === "looking"} /> : null}
                  {e.status === "held" ? <ClaimLinkActions runId={run.id} entry={e} /> : null}
                  {e.status === "pending" ? <span className="muted">—</span> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function PayPage() {
  const { runId } = useParams();
  return <RunGate param={runId}>{(run, reload) => <PayView run={run} reload={reload} />}</RunGate>;
}
