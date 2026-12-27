import { MAX_WINNERS_PER_ROUND } from "../constants";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { Entry, Run } from "@purse/client";
import { RunGate } from "../components/RunGate";
import { RateProofTable, RefusalPanel } from "../components/Oracle";
import { NotLive } from "../components/Layout";
import { BackLink, Chip, CopyButton, Notice, Skeleton, TxLink, useTitle } from "../components/ui";
import { ClaimLinkRow, CopyAllLinks } from "../components/ClaimLinkRow";
import { canFundClaims } from "../lib/claimLinks";
import { isDemoRun } from "../lib/demoRuns";
import { useRate } from "../hooks/data";
import { useChecks } from "../hooks/useChecks";
import { useWallet } from "../hooks/useWallet";
import { createSignedPurseClient, getPurseClient, isDeploymentUnavailable } from "../lib/client";
import { DemoApiError, payDemoRun } from "../lib/demoApi";
import { ClaimLinkActions } from "../components/ClaimLinkActions";
import { createWalletSigner, describeSendProblem, type WalletSigner } from "../lib/wallet";
import { settle } from "../lib/settle";
import { addPending, pendingPayment, removePending, type SignedTx } from "../lib/pending";
import { GetTestXlm } from "../components/GetTestXlm";
import { recordPayTx, recordRefusalTx } from "../lib/txstore";
import { useRunTxs } from "../hooks/useRunTxs";
import { formatCentsPlain, formatRate, formatUsdCents, formatXlm, formatXlmRounded, pluralize, quoteStroops } from "../lib/format";
import { destinationText, entryStatus } from "../lib/entryView";
import { entriesByRound, paymentState, pendingEntries, roundLabel, roundTx, totalsAcrossRounds } from "../lib/rounds";
import { runOrigin } from "../lib/client";
import { isReady } from "../lib/readiness";
import { payBlocker, paySummary } from "../lib/paySummary";
import { useWalletFunds } from "../hooks/useWalletFunds";
import { readySummary } from "./Check";

function PayView({ run, reload }: { run: Run; reload: () => void }) {
  useTitle(`Pay run ${run.id}`);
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
  const [topUp, setTopUp] = useState(false);
  const [alreadyPaid, setAlreadyPaid] = useState(false);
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
  // Paying locks a claim prize until its deadline, and the link exists only in this tab.
  const claimsToFund = isDemoOrganizer ? [] : thisRound.filter((e) => e.destination.kind === "claim");
  const summary = paySummary(sum.ready, [...sum.blocked, ...sum.errored], fresh?.medianPrice ?? null, run.receipts.length);
  const { funds, refresh: refreshFunds } = useWalletFunds(!done && !isDemoOrganizer && walletOk ? wallet.address : null);
  const spendable = funds?.state === "ready" ? funds.spendable : funds?.state === "missing" ? 0n : null;
  const linksHere = canFundClaims(run.id, claimsToFund, true);
  const blocker = payBlocker({
    checking: running || sum.checking.length > 0,
    ready: sum.ready.length,
    blocked: sum.blocked.length,
    errored: sum.errored.length,
    price: fresh ? "fresh" : rate.load.state === "loading" ? "loading" : quote ? "refused" : "unavailable",
    wallet: isDemoOrganizer ? "demo" : wallet.address === null ? "none" : walletOk ? "organizer" : "other",
    linksMissing: !linksHere,
    linksUnsaved: !canFundClaims(run.id, claimsToFund, linksSaved),
    spendable,
    needed: summary.stroops,
  });
  const short = spendable !== null && summary.stroops !== null && spendable < summary.stroops;
  const canPay = !done && !paying && blocker === null;

  /** Show a payment that is on-chain: a refusal is one too, and moved nothing. */
  async function showResult(txHash: string, refused: boolean) {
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
    refreshFunds();
    window.scrollTo({ top: 0 }); // the result and the claim link are at the top
  }

  /** The run as the contract has it now, or null when it can't be read. */
  const readAgain = () => getPurseClient().getRun(run.id).catch(() => null);

  /** Wait for a payment that was signed here, in another tab or before a reload. */
  async function follow(tx: SignedTx) {
    setConfirming(true);
    const end = await settle(tx, { stop: () => gone.current });
    if (end.status === "stopped") return;
    removePending(tx.hash);
    if (end.status === "success") {
      const latest = await readAgain();
      await showResult(tx.hash, latest !== null && latest.refusals.length > run.refusals.length);
      return;
    }
    if (end.status === "failed") setError("The network turned this payment down, so it had no effect. Check the list below, then try again.");
    if (end.status === "never") setError("The network never accepted this payment, and it can't go through any more. Check the list below, then pay again.");
    setLinksSaved(false);
    reload();
  }

  /** After a payment that wasn't made: say so only once the run confirms nobody in it was paid. */
  async function explain(message: string, indices: number[]) {
    const latest = await readAgain();
    if (latest && indices.some((i) => latest.entries[i]?.status !== "pending")) {
      setAlreadyPaid(true);
      reload();
    } else {
      setError(latest ? message : `${message} The run can't be read right now, so reload this page before you do.`);
    }
  }

  async function pay() {
    setPaying(true);
    setError(null);
    setTopUp(false);
    setAlreadyPaid(false);
    let signer: WalletSigner | null = null;
    const indices = thisRound.map((e) => e.index);
    try {
      if (isDemoOrganizer) {
        const res = await payDemoRun(run.id, indices);
        return await showResult(res.txHash, res.outcome === "refused");
      }
      const address = wallet.address;
      if (!address) return;
      const earlier = pendingPayment(run.id);
      if (earlier) return await follow(earlier);
      const latest = await readAgain();
      if (!latest) return setError("Stellar testnet can't be reached, so this payment wasn't sent. Try again in a moment.");
      if (indices.some((i) => latest.entries[i]?.status !== "pending")) {
        setAlreadyPaid(true);
        return reload();
      }
      if (claimLinksReplaced(latest, claimsToFund)) {
        setLinksSaved(false);
        setError("A claim link was replaced in another tab, so this payment wasn't sent. Save the new link from that tab, or make a new one here.");
        return reload();
      }
      signer = await createWalletSigner(address, (tx) => addPending({ ...tx, kind: "pay", runId: run.id.toString() }));
      const res = await createSignedPurseClient(signer).payRun({ organizer: address, runId: run.id, entryIndices: indices });
      removePending(res.txHash);
      await showResult(res.txHash, res.outcome.status === "refused");
    } catch (e) {
      if (isDeploymentUnavailable(e)) return setError("Purse isn't live on testnet yet.");
      if (e instanceof DemoApiError) {
        // Without an answer from the demo server, the payment may be on its way.
        const unsure = e.status === 0 || e.status >= 500;
        return await explain(unsure ? "The demo server didn't confirm this payment. It may still go through, so reload in a minute before you try again." : e.message, indices);
      }
      const problem = describeSendProblem(e, Boolean(signer?.tx), "payment");
      if (problem.kind === "unknown" && signer?.tx) return await follow(signer.tx);
      if (signer?.tx) removePending(signer.tx.hash);
      setTopUp(problem.kind === "no-account" || problem.kind === "low-balance");
      if (problem.kind === "cancelled") setError(problem.message);
      else await explain(problem.message, indices);
    } finally {
      setPaying(false);
      setConfirming(false);
    }
  }

  // A payment signed before a reload, or in another tab, is waited for as if it were made here.
  useEffect(() => {
    const earlier = done || isDemoOrganizer ? null : pendingPayment(run.id);
    if (!earlier) return;
    setPaying(true);
    void follow(earlier).finally(() => {
      if (gone.current) return;
      setPaying(false);
      setConfirming(false);
    });
    // Only when the page opens: a payment made on this page follows itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.id]);

  const txs = useRunTxs(run);
  const lastRefusal = run.refusals.length > 0 ? run.refusals[run.refusals.length - 1] : null;

  if (done) {
    const totals = totalsAcrossRounds(run.receipts);
    return (
      <div className="stack-lg">
        <div className="row between"><BackLink to={`/run/${id}/check`}>Address check</BackLink><span className="tag">{origin.label}</span></div>
        <h1 className="big">Pay run</h1>
        {alreadyPaid ? <AlreadyPaid /> : null}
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

      {alreadyPaid ? <AlreadyPaid /> : null}
      {state === "part" ? (
        <Notice tone="accent" title={`Part paid — ${pluralize(run.receipts.length, "round")} done, ${pluralize(waiting.length, "winner")} still waiting`} action={<Link to={`/r/${id}`} className="btn">Open receipt</Link>}>
          {lastPaidTx ? <>The round you just paid: <TxLink hash={lastPaidTx} />. </> : null}
          Winners already paid are not shown here and are not paid twice.
          {run.entries.filter((e) => e.status === "held").map((e) => (
            <span key={e.index} className="row gap-top">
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
          <table aria-label="Payment preview" className="cards-narrow">
            <thead>
              <tr><th scope="col">Winner</th><th scope="col" className="num">USD</th><th scope="col" className="num">XLM</th><th scope="col">Status</th></tr>
            </thead>
            <tbody>
              {waiting.map((e) => {
                const r = results[e.index];
                const ready = isReady(r);
                return (
                  <tr key={e.index}>
                    <td data-label="Winner"><div>{e.label}<div className="mono muted small">{destinationText(e)}</div></div></td>
                    <td className="num" data-label="USD">{formatCentsPlain(e.usdCents)}</td>
                    <td className="num" data-label="XLM">{ready && fresh ? formatXlm(quoteStroops(e.usdCents, fresh.medianPrice)) : <span className="muted">{!ready ? "—" : rate.load.state === "loading" ? "reading…" : "unavailable"}</span>}</td>
                    <td data-label="Status">
                      {!r || r.status === "checking" ? <Chip tone="muted" busy>Checking…</Chip> : ready ? (e.destination.kind === "claim" ? <Chip tone="accent">Claim link</Chip> : <Chip tone="ok">Ready</Chip>) : r.status === "blocked" ? <Chip tone="bad">Not paid (blocked)</Chip> : <Chip tone="warn">Could not check — not paid</Chip>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="panel-body stack rule">
          {summary.winners > 0 ? <dl className="summary" aria-label="Payment summary">
            <div><dt>{summary.rounds > 1 ? `Payment ${summary.round} of ${summary.rounds}` : "Pays"}</dt><dd>{pluralize(summary.winners, "winner")}{summary.claims > 0 ? <span className="muted"> · {summary.claims} held for a claim link</span> : null}</dd></div>
            <div><dt>Prizes</dt><dd className="num">{formatUsdCents(summary.cents)}</dd></div>
            <div><dt>Leaves the wallet</dt><dd className="num">{summary.stroops !== null ? <>about {formatXlmRounded(summary.stroops)} XLM <span className="muted">+ network fee</span></> : rate.load.state === "loading" ? "reading…" : "unavailable"}</dd></div>
            {isDemoOrganizer ? null : <div><dt>Your wallet can spend</dt><dd className="num">{funds === null ? (wallet.address === null ? "not connected" : "another wallet is connected") : funds.state === "loading" ? "reading…" : spendable !== null ? `${formatXlmRounded(spendable)} XLM` : "unavailable"}</dd></div>}
          </dl> : null}
          {summary.leftOut.length > 0 ? (
            <p>
              <strong>Left out: {pluralize(summary.leftOut.length, "winner")}, {formatUsdCents(summary.leftOut.reduce((a, e) => a + e.cents, 0n))}</strong> ({summary.leftOut.slice(0, 5).map((e) => e.label).join(", ")}{summary.leftOut.length > 5 ? ` and ${summary.leftOut.length - 5} more` : ""}). They stay unpaid. <Link to={`/run/${id}/check`}>Fix their addresses</Link> and pay them in a later round.
            </p>
          ) : null}
          {summary.later > 0 ? <p className="muted small">Winners are paid {MAX_WINNERS_PER_ROUND} at a time. The other {summary.later} come right after this payment, and nobody is paid twice.</p> : null}
          {fresh ? <p className="muted small">At the midpoint, {formatRate(fresh.medianPrice)} XLM/USD. The rate read when the payment is confirmed decides the exact amounts. Your wallet shows the network fee, usually under 1 XLM.</p> : null}
          {!isDemoOrganizer ? (
            wallet.address === null ? (
              <Notice tone="accent" title="Connect the organizer wallet to pay" action={<button type="button" className="btn" onClick={() => void wallet.connect()} disabled={wallet.busy}>{wallet.busy ? "Connecting…" : "Connect wallet"}</button>}>
                This run belongs to a wallet account. Payments are signed in your wallet.
                {wallet.error ? <span className="err block">{wallet.error}</span> : null}
              </Notice>
            ) : wallet.address !== run.organizer ? (
              <Notice tone="warn" title="This wallet didn't create the run" action={<button type="button" className="btn" onClick={() => void wallet.connect()} disabled={wallet.busy}>Connect another wallet</button>}>Connect the wallet that created this run to pay it.</Notice>
            ) : null
          ) : null}
          {claimsToFund.length > 0 ? (
            <Notice tone="warn" title={claimsToFund.length === 1 ? "Save the claim link before you pay" : "Save the claim links before you pay"}>
              {claimsToFund.map((e) => (
                <ClaimLinkRow key={e.index} run={run} entry={e} onReplaced={() => { setLinksSaved(false); reload(); }} />
              ))}
              <CopyAllLinks run={run} entries={claimsToFund} />
              <label className="check gap-top">
                <input type="checkbox" checked={linksSaved && linksHere} disabled={!linksHere} onChange={(ev) => setLinksSaved(ev.target.checked)} />
                <span>I've saved {claimsToFund.length === 1 ? "it" : "them"}. Without the link, the prize stays locked until its deadline.</span>
              </label>
            </Notice>
          ) : null}
          {confirming ? (
            <Notice tone="warn" title="Checking whether the payment went through">
              The network was slow to answer. This page shows the result as soon as it's certain, usually within a few minutes. Don't pay these winners another way in the meantime.
            </Notice>
          ) : null}
          {error ? <Notice tone="bad" title="This payment wasn't completed">{error}</Notice> : null}
          {topUp || short ? (
            wallet.address ? <Notice tone="warn" title="The wallet needs more XLM" action={<GetTestXlm address={wallet.address} onFunded={() => { setError(null); setTopUp(false); refreshFunds(); }} />}>The testnet faucet adds 10,000 test XLM at a time. It's free, and it isn't real money.</Notice> : null
          ) : null}
          <div className="row between" aria-live="polite">
            <p className={blocker && !paying ? "caution" : "muted"}>{paying ? "" : (blocker ?? "Everything is ready.")}</p>
            {sum.ready.length === 0 && sum.checking.length === 0 && sum.blocked.length > 0 ? (
              <Link to={`/run/${id}/check`} className="btn primary">
                {sum.blocked.length === 1 ? `Fix ${sum.blocked[0].label}'s address` : `Fix ${sum.blocked.length} addresses`}
              </Link>
            ) : (
            <button type="button" className="btn primary" disabled={!canPay} onClick={pay}>
              {confirming ? "Checking…" : paying ? "Waiting for confirmation…" : sum.checking.length > 0 ? "Checking addresses…" : `Pay ${pluralize(summary.winners, "winner")} — ${formatUsdCents(summary.cents)}`}
            </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

/** Paying a replaced link would lock the prize behind a key nobody was given. */
function claimLinksReplaced(latest: Run, entries: Entry[]): boolean {
  return entries.some((e) => {
    const now = latest.entries[e.index]?.destination;
    return e.destination.kind === "claim" && (now?.kind !== "claim" || now.pubkeyHex !== e.destination.pubkeyHex);
  });
}

function AlreadyPaid() {
  return (
    <Notice tone="accent" title="Already paid">
      Someone in that payment had been paid before, in another tab or an earlier payment, so it wasn't sent again. This page now shows the run as it is on-chain.
    </Notice>
  );
}

function PayoutRows({ run }: { run: Run }) {
  const txs = useRunTxs(run);
  const total = run.receipts.length;
  return (
    <div className="panel table-wrap">
      <table aria-label="Payouts" className="cards-narrow">
        <thead>
          <tr><th scope="col">Winner</th><th scope="col" className="num">USD</th><th scope="col" className="num">XLM</th><th scope="col">Status</th><th scope="col">Transaction</th><th scope="col">Round</th></tr>
        </thead>
        <tbody>
          {entriesByRound(run).map(({ entry: e, round }) => {
            const st = entryStatus(e, true);
            const tx = round !== null ? roundTx(txs, round, total) : undefined;
            return (
              <tr key={e.index}>
                <td data-label="Winner">{e.label}</td>
                <td className="num" data-label="USD">{formatCentsPlain(e.usdCents)}</td>
                <td className="num" data-label="XLM">{e.stroops > 0n ? formatXlm(e.stroops) : <span className="muted">not paid</span>}</td>
                <td data-label="Status"><Chip tone={st.tone}>{st.label}</Chip></td>
                <td data-label="Transaction">
                  {e.status === "paid" ? <TxLink hash={tx} looking={txs.source === "looking"} /> : null}
                  {e.status === "held" ? <ClaimLinkActions runId={run.id} entry={e} /> : null}
                  {e.status === "pending" ? <span className="muted">—</span> : null}
                </td>
                <td data-label="Round" className="nowrap">{round !== null ? roundLabel(round) : <span className="muted">—</span>}</td>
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
