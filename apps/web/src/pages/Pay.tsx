import { MAX_WINNERS_PER_ROUND } from "../constants";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { Entry, Run } from "@purse/client";
import { RunGate } from "../components/RunGate";
import { PaySkeleton } from "../components/Skeletons";
import { RateTable, RefusalPanel } from "../components/Oracle";
import { RunSlip } from "../components/RunSlip";
import { NotLive } from "../components/Layout";
import { BackLink, Chip, CopyButton, DestinationText, Notice, RunSteps, Settle, Skeleton, TxLink, useTitle } from "../components/ui";
import { PageHead, type How } from "../components/PageHead";
import { ClaimLinkRow, CopyAllLinks } from "../components/ClaimLinkRow";
import { canFundClaims, claimLinkFor } from "../lib/claimLinks";
import { isDemoRun } from "../lib/demoRuns";
import { useRate } from "../hooks/data";
import { useChecks } from "../hooks/useChecks";
import { useWallet } from "../hooks/useWallet";
import { createSignedPurseClient, getPurseClient } from "../lib/client";
import { DEMO_NO_ANSWER, DemoApiError, payDemoRun } from "../lib/demoApi";
import { demoRound, followPayment, payRound, type PayResult, type PaySteps } from "../lib/deliver";
import { ClaimLinkActions } from "../components/ClaimLinkActions";
import { PayBar, useBarWanted } from "../components/PayBar";
import { announcement, isOnScreen, paymentPhase, readyLine, resultHeadline, ROW_LABEL, rowPhase } from "../lib/payRows";
import { createWalletSigner } from "../lib/wallet";
import { settle } from "../lib/settle";
import { addPending, pendingPayment, removePending } from "../lib/pending";
import { GetTestXlm } from "../components/GetTestXlm";
import { recordPayTx, recordRefusalTx } from "../lib/txstore";
import { formatRate, formatUsdCents, formatXlmRounded, nameList, pluralize, quoteStroops } from "../lib/format";
import { runName } from "../lib/entryView";
import { paymentState, pendingEntries } from "../lib/rounds";
import { runOrigin } from "../lib/client";
import { isReady } from "../lib/readiness";
import { payBlocker, paySummary } from "../lib/paySummary";
import { useWalletFunds } from "../hooks/useWalletFunds";
import { readySummary } from "./Check";

const HOW: How = {
  steps: [
    { title: "See who gets paid", text: "Only winners whose address passed the check." },
    { title: "Two prices are read", text: "The contract takes the midpoint. If one is too old, or they are too far apart, nobody is paid." },
    { title: "Sign once", text: `One payment holds at most ${MAX_WINNERS_PER_ROUND} winners, and no prize is paid twice.` },
    { title: "Share the receipt", text: "It is public and needs no wallet." },
  ],
};

export function PayView({ run, reload }: { run: Run; reload: () => void }) {
  useTitle(`Pay winners, run ${run.id}`);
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
  // The wallet has signed (or an earlier signed payment is being followed): from here it is only waiting for the network.
  const [signed, setSigned] = useState(false);
  const [justPaid, setJustPaid] = useState<ReadonlySet<number>>(new Set());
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
  // A confirmed payment that the run on screen doesn't show yet. The result opens once it does, never before.
  const [landed, setLanded] = useState<{ tx: string; entries: readonly number[] } | null>(null);
  if (landed && isOnScreen(run, landed.entries)) {
    setLastPaidTx(landed.tx);
    setLanded(null);
  }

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
  const busy = paying || landed !== null;
  const canPay = !done && !busy && blocker === null;

  const steps: PaySteps = {
    readRun: () => getPurseClient().getRun(run.id),
    settle: (tx, overtaken) => settle(tx, { overtaken, stop: () => gone.current }),
    forget: removePending,
    onUnknown: () => setConfirming(true),
  };

  /** Do one payment attempt, or wait for an earlier one, and show how it ended. */
  async function attempt(work: () => Promise<PayResult>, entries: readonly number[]) {
    setPaying(true);
    setError(null);
    setTopUp(false);
    setAlreadyPaid(false);
    try {
      const end = await work();
      if (end.kind === "left" || gone.current) return;
      if (end.kind === "paid") {
        recordPayTx(run.id, end.txHash);
        setLanded({ tx: end.txHash, entries });
        setLinksSaved(false); // the next round has its own links to save
      } else if (end.kind === "refused") {
        recordRefusalTx(run.id, end.txHash);
        setLastRefusalTx(end.txHash);
        window.scrollTo({ top: 0 });
      } else if (end.kind === "already") {
        setAlreadyPaid(true);
        setLinksSaved(false);
      } else if (end.kind === "links-replaced") {
        setLinksSaved(false);
        setError("A claim link was replaced in another tab, so this payment wasn't sent. Save the new link from that tab, or make a new one here.");
      } else if (end.kind === "address-changed") {
        setError("A winner's address was changed in another tab, so this payment wasn't sent. The list below is up to date now: look at it again, then pay.");
      } else {
        setError(end.message);
        setTopUp(end.topUp ?? false);
      }
      reload();
      rate.refresh();
      refreshFunds();
    } finally {
      if (!gone.current) {
        setPaying(false);
        setConfirming(false);
        setSigned(false);
      }
    }
  }

  const demoPayment = () => {
    const winners = thisRound.map((e) => e.index);
    return demoRound(winners, () => payDemoRun(run.id, winners), (e) => (e instanceof DemoApiError ? e.message : DEMO_NO_ANSWER), steps);
  };

  async function walletPayment(address: string): Promise<PayResult> {
    // The rate is read again while paying. Small moves are normal; more than 1% over the amount on screen isn't what was agreed to.
    const shown = summary.stroops === null ? undefined : (summary.stroops * 101n) / 100n;
    return payRound(thisRound, {
      ...steps,
      pending: () => pendingPayment(run.id),
      remember: (tx) => {
        addPending({ ...tx, kind: "pay", runId: run.id.toString(), entries: thisRound.map((e) => e.index) });
        setSigned(true);
      },
      send: async (onSigned) => {
        const client = createSignedPurseClient(await createWalletSigner(address, onSigned));
        const res = await client.payRun({ organizer: address, runId: run.id, entryIndices: thisRound.map((e) => e.index), maxStroops: shown });
        return { txHash: res.txHash, refused: res.outcome.status === "refused" };
      },
    });
  }

  function pay() {
    const entries = thisRound.map((e) => e.index);
    setJustPaid(new Set(entries)); // their rows stay, to show how it ended
    const address = wallet.address;
    if (isDemoOrganizer) void attempt(demoPayment, entries);
    else if (address) void attempt(() => walletPayment(address), entries);
  }

  // A payment signed before a reload, or in another tab, is waited for as if it were made here.
  useEffect(() => {
    const earlier = isDemoOrganizer ? null : pendingPayment(run.id);
    if (earlier && done) removePending(earlier.hash); // the run itself has the answer
    else if (earlier) {
      setSigned(true);
      setJustPaid(new Set(earlier.entries));
      void attempt(() => followPayment(earlier, earlier.entries, steps), earlier.entries);
    }
    // Only when the page opens: a payment made on this page follows itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.id]);

  const lastRefusal = run.refusals.length > 0 ? run.refusals[run.refusals.length - 1] : null;
  const held = run.entries.filter((e) => e.status === "held");

  // The Pay button is gone once everyone is paid, so the keyboard moves to what happened.
  const paidHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!lastPaidTx) return;
    window.scrollTo({ top: 0 }); // the result and the claim link are at the top
    paidHeading.current?.focus();
  }, [state, done, lastPaidTx]);

  const payment = paymentPhase({ paying: busy, signed: signed || landed !== null, slow: confirming });
  const summaryEl = useRef<HTMLElement>(null);
  const barWanted = useBarWanted(summaryEl);
  const headline = resultHeadline(run);
  const reasonText = landed ? "Payment confirmed. Reading the run again." : confirming ? "" : paying ? "Paying on Stellar. This usually takes a few seconds." : (blocker ?? readyLine(sum.ready, sum.blocked, sum.errored));
  const needWallet = !isDemoOrganizer && wallet.address === null && sum.ready.length > 0;
  const fixOnly = sum.ready.length === 0 && sum.checking.length === 0 && sum.blocked.length > 0;
  const said = announcement({ phase: payment, round: summary.winners, checking: sum.checking.length, demo: isDemoOrganizer, text: reasonText });

  const rows = run.entries.filter((e) => e.status === "pending" || justPaid.has(e.index));
  const connectButton = (primary: boolean) => (
    <button type="button" className={primary ? "btn primary" : "btn"} onClick={() => void wallet.connect()} disabled={wallet.busy}>{wallet.busy ? "Connecting…" : "Connect wallet"}</button>
  );
  const payLabel = landed ? "Payment confirmed" : confirming ? "Checking…" : paying ? "Waiting for confirmation…" : sum.checking.length > 0 ? "Checking addresses…" : `Pay ${pluralize(summary.winners, "winner")}, ${formatUsdCents(summary.cents)}`;
  const payButton = (
    <button type="button" className={needWallet ? "btn" : "btn primary"} disabled={!canPay} onClick={pay} aria-describedby="pay-reason">{payLabel}</button>
  );
  const fixLink = (
    <Link to={`/run/${id}/check`} className="btn primary">
      {sum.blocked.length === 1 ? `Fix ${sum.blocked[0].label}'s address` : `Fix ${sum.blocked.length} addresses`}
    </Link>
  );
  /** The button to press next. Without a wallet that is connecting; Pay waits beside it. */
  const next = (where: "summary" | "bar") =>
    fixOnly ? fixLink : where === "bar" ? (needWallet ? connectButton(true) : payButton) : <>{needWallet ? connectButton(true) : null}{payButton}</>;

  const tablePanel = (
    <section className="panel" aria-labelledby="s2">
      <div className="panel-head"><h2 id="s2">Who gets paid</h2></div>
      <div className="table-wrap">
        <table aria-label="Payment preview" className="cards-narrow">
          <thead>
            <tr><th scope="col">Winner</th><th scope="col" className="num">USD</th><th scope="col" className="num">XLM, about</th><th scope="col">Where it goes</th><th scope="col">Status</th></tr>
          </thead>
          <tbody>
            {rows.map((e) => {
              const r = results[e.index];
              const ready = isReady(r);
              const phase = rowPhase({ entry: e, check: r, inRound: thisRound.some((t) => t.index === e.index), claim: e.destination.kind === "claim", payment });
              const mark = ROW_LABEL[phase];
              return (
                <tr key={e.index}>
                  <td data-label="Winner" className="lead-cell">{e.label}</td>
                  <td className="num usd" data-label="USD">{formatUsdCents(e.usdCents)}</td>
                  <td className="num" data-label="XLM, about">{e.stroops > 0n ? formatXlmRounded(e.stroops) : ready && fresh ? formatXlmRounded(quoteStroops(e.usdCents, fresh.medianPrice)) : <span className="muted">{!ready ? "none" : rate.load.state === "loading" ? "reading…" : "unavailable"}</span>}</td>
                  <td data-label="Where it goes"><DestinationText entry={e} /></td>
                  <td data-label="Status" className="nowrap"><Chip tone={mark.tone} busy={mark.busy}>{mark.label}</Chip></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {summary.winners > 0 && summary.leftOut.length > 0 ? (
        <div className="panel-body rule">
          <p>
            <strong>Left out: {pluralize(summary.leftOut.length, "winner")}, {formatUsdCents(summary.leftOut.reduce((a, e) => a + e.cents, 0n))}</strong> ({nameList(summary.leftOut)}). They stay unpaid. <Link to={`/run/${id}/check`}>Fix their addresses</Link> and pay them in a later round.
          </p>
        </div>
      ) : null}
      {summary.later > 0 ? <p className="panel-body rule muted">Winners are paid {MAX_WINNERS_PER_ROUND} at a time. The other {summary.later} come right after this payment, and no prize is paid twice.</p> : null}
    </section>
  );
  const notices = (
    <>
    {!isDemoOrganizer && wallet.address === null ? (
      <p className="hint">This run belongs to a wallet account. Payments are signed in your wallet.{wallet.error ? <span className="err block">{wallet.error}</span> : null}</p>
    ) : !isDemoOrganizer && wallet.address !== run.organizer ? (
      <Notice tone="warn" title="This wallet didn't create the run" action={<button type="button" className="btn" onClick={() => void wallet.connect()} disabled={wallet.busy}>Connect another wallet</button>}>Connect the wallet that created this run to pay it.</Notice>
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

    </>
  );
  const claimsFund = claimsToFund.length > 0 ? (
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
  ) : null;

  // After a payment the page is about the result, and what to do with it.
  if (done || lastPaidTx) {
    const first = held.find((e) => claimLinkFor(run.id, e));
    const stillUnpaid = waiting.length > 0;
    return (
      <div className="stack-lg pay-page">
        {done ? null : <BackLink to={`/run/${id}/check`}>Check addresses</BackLink>}
        <PageHead title="Pay winners" line={`${runName(run)}. ${origin.label}.`} how={HOW} />
        <RunSteps current={done ? 4 : 3} />
        <div>
          <h2 className="h2" tabIndex={-1} ref={paidHeading}>{headline.title}</h2>
          <p>
            {done ? <>Every winner is paid{held.length > 0 ? " or can claim" : ""}. </> : null}
            {lastPaidTx ? <>Payment confirmed: <TxLink hash={lastPaidTx} />.</> : null}
          </p>
        </div>
        {alreadyPaid ? <AlreadyPaid /> : null}
        <div className="pay-grid">
          <div className="stack-lg pay-main">
            <section aria-labelledby="next-h" className="stack">
              <h2 id="next-h" className="h2">What to do next</h2>
              <ol className="next-steps">
                {held.length > 0 ? (
                  <li>
                    <h3 className="h3">{held.length === 1 ? "Send the claim link" : "Send the claim links"}</h3>
                    <p className="muted">Whoever opens a link first can claim that prize.</p>
                    {held.map((e) => (
                      <div key={e.index} className="row between next-row">
                        <span>{e.label}, {formatUsdCents(e.usdCents)}</span>
                        <ClaimLinkActions run={run} entry={e} primary={e === first ? (isDemoOrganizer ? "claim" : "copy") : undefined} />
                      </div>
                    ))}
                  </li>
                ) : null}
                <li>
                  <h3 className="h3">Open the receipt</h3>
                  <p className="muted">The public page with the rate, the transactions and the seal.</p>
                  <div className="row">
                    <Link to={`/r/${id}`} className={first ? "btn" : "btn primary"}>Open receipt</Link>
                    <CopyButton text={() => `${window.location.origin}/r/${id}`} label="Copy receipt link" />
                  </div>
                </li>
                {stillUnpaid ? (
                  <li>
                    <h3 className="h3">Still to pay</h3>
                    <p>{headline.rest}</p>
                    <div className="row">
                      {sum.ready.length > 0 ? <button type="button" className="btn" disabled={!canPay} onClick={pay} aria-describedby="pay-reason">{payLabel}</button> : null}
                      {sum.checking.length === 0 && (sum.blocked.length > 0 || sum.errored.length > 0) ? (
                        <Link to={`/run/${id}/check`} className="btn">{waiting.length === 1 ? `Fix ${waiting[0].label}'s address` : `Fix ${waiting.length} addresses`}</Link>
                      ) : null}
                    </div>
                    {sum.ready.length > 0 || sum.checking.length > 0 ? <p id="pay-reason" className={blocker && !busy ? "caution small" : "hint"}>{reasonText}</p> : null}
                  </li>
                ) : null}
              </ol>
            </section>
            {claimsFund}
            {notices}
          </div>
          <aside className="pay-aside" aria-label="The receipt so far"><RunSlip run={run} /></aside>
        </div>
        {stillUnpaid && sum.ready.length > 0 ? tablePanel : null}
        <p role="status" className="sr-only">{done ? "Every winner is paid." : "Payment confirmed."}{headline.rest ? ` ${headline.rest}` : ""}</p>
      </div>
    );
  }

  return (
    <div className="stack-lg pay-page">
      <BackLink to={`/run/${id}/check`}>Check addresses</BackLink>
      <PageHead title="Pay winners" line={`${runName(run)}. ${origin.label}.`} how={HOW} />
      <RunSteps current={3} />

      {alreadyPaid ? <AlreadyPaid /> : null}
      {state === "part" ? (
        <Notice tone="accent" title={`Part paid. ${pluralize(waiting.length, "winner")} still to be paid.`} action={<Link to={`/r/${id}`} className="btn">Open receipt</Link>}>
          <strong>{headline.title}.</strong>{headline.rest ? <> {headline.rest}.</> : null} A prize that was paid can't be paid again.
        </Notice>
      ) : null}

      {held.length > 0 ? <HeldPrizes run={run} held={held} /> : null}

      {lastRefusal && (state === "none" || lastRefusalTx) ? (
        <section className="stack">
          <h2 className="h2">Last attempt</h2>
          <RefusalPanel refusal={lastRefusal} />
          {lastRefusalTx ? <p className="small">The refusal on the network: <TxLink hash={lastRefusalTx} /></p> : null}
        </section>
      ) : null}

      <div className="pay-grid">
        <div className="stack-lg pay-main">
          {tablePanel}

          {summary.winners > 0 || sum.checking.length > 0 ? <section className="panel" aria-label="The rate"><div className="panel-body"><LiveRate rate={rate} paying={busy} /></div></section> : null}

          {claimsFund}
        </div>

        <aside className="pay-aside" ref={summaryEl} aria-labelledby="pay-sum-h">
          <div className="panel pay-summary">
            <div className="panel-body stack">
              <h2 id="pay-sum-h" className="sr-only">Payment summary</h2>
              {summary.winners > 0 ? (
                <>
                  <div>
                    <p className="small muted" id="paying-h">Paying now</p>
                    <p className="pay-total num" aria-labelledby="paying-h">{formatUsdCents(summary.cents)}</p>
                    <p className="hint">{pluralize(summary.winners, "winner")}{summary.rounds > 1 ? `, payment ${summary.round} of ${summary.rounds}` : ""}</p>
                  </div>
                  <dl className="summary-list" aria-label="Payment summary">
                    <div><dt>Leaves {isDemoOrganizer ? "the demo wallet" : "your wallet"}</dt><dd>{summary.stroops !== null ? <Settle value={String(summary.stroops)}>about {formatXlmRounded(summary.stroops)} XLM</Settle> : <span className="muted">{rate.load.state === "loading" ? "reading…" : "unavailable"}</span>}</dd></div>
                    {summary.claims > 0 ? <div><dt>Held for claim links</dt><dd>{formatUsdCents(summary.claimCents)}<span className="meta block">{pluralize(summary.claims, "winner")}</span></dd></div> : null}
                    <div><dt>Network fee</dt><dd><span className="meta">{isDemoOrganizer ? "paid by the demo" : "shown by your wallet"}</span></dd></div>
                    <div><dt>Rate</dt><dd>{fresh ? <span className="num">1 XLM = ${formatRate(fresh.medianPrice)}</span> : <span className="muted">{rate.load.state === "loading" ? "reading…" : "unavailable"}</span>}</dd></div>
                    {isDemoOrganizer ? null : <div><dt>Your wallet can spend</dt><dd>{spendable !== null ? `${formatXlmRounded(spendable)} XLM` : <span className="muted">{funds === null ? (wallet.address === null ? "no wallet connected" : "another wallet is connected") : funds.state === "loading" ? "reading…" : "unavailable"}</span>}</dd></div>}
                  </dl>
                </>
              ) : (
                <p className="muted">{sum.checking.length > 0 ? "Checking the addresses first." : "The total shows here once a winner is ready to be paid."}</p>
              )}

              {notices}

              <div className="pay-actions">{next("summary")}</div>
              <p id="pay-reason" className={blocker && !busy ? "caution" : "hint"}>{reasonText}{short && !busy ? <> <Link to={`/run/${id}/fund`}>Add funds</Link></> : null}</p>
              {/* One line for a screen reader, changing once per state. */}
              <p role="status" className="sr-only">{said}</p>
            </div>
          </div>
        </aside>
      </div>

      <PayBar wanted={barWanted} label="Paying now" total={formatUsdCents(summary.cents)} reason={blocker || busy ? reasonText : sum.blocked.length > 0 ? `${sum.blocked.length} blocked: ${sum.blocked.map((e) => e.label).join(", ")}` : null}>{next("bar")}</PayBar>
    </div>
  );
}

function AlreadyPaid() {
  return (
    <Notice tone="accent" title="Already paid">
      One or more winners in that payment have been paid, by it or by an earlier one. This page shows the run as it is on-chain, and no prize in it can be paid twice.
    </Notice>
  );
}

/** The rate this payment would use, in one line, with the proof one click away. */
function LiveRate({ rate, paying }: { rate: ReturnType<typeof useRate>; paying: boolean }) {
  const { load } = rate;
  if (load.state === "loading") return <div role="status" aria-label="Reading the two prices"><Skeleton height={24} /></div>;
  if (load.state === "undeployed") return <NotLive />;
  if (load.state === "error") {
    return <Notice tone="warn" title="Could not read the prices" action={<button type="button" className="btn" onClick={rate.refresh} disabled={rate.reading}>{rate.reading ? "Reading…" : "Check prices again"}</button>}>You can't pay until both can be read.</Notice>;
  }
  if (load.data.status === "refused") return <RefusalPanel live refusal={load.data.refusal} onRetry={rate.refresh} retrying={rate.reading} />;
  const { proof } = load.data;
  return (
    <div>
      <p>
        1 XLM is ${formatRate(proof.medianPrice)} now. The contract reads both prices again when you pay, and that decides the exact amounts.{" "}
        <button type="button" className="btn link" onClick={rate.refresh} disabled={rate.reading || paying}>{rate.reading ? "Reading…" : "Check prices again"}</button>
      </p>
      <details>
        <summary>Both prices, their age and the limits</summary>
        <RateTable rows={[{ proof }]} label="Live prices" />
      </details>
    </div>
  );
}

/** Prizes that are paid but still need the organizer to pass the link on. */
function HeldPrizes({ run, held }: { run: Run; held: Entry[] }) {
  return (
    <section className="panel" id="held" tabIndex={-1} aria-labelledby="held-h">
      <div className="panel-head">
        <h2 id="held-h">{held.length === 1 ? "One prize is waiting for its winner" : `${held.length} prizes are waiting for their winners`}</h2>
        <p className="muted">Send each winner their own link. Whoever opens it first can claim the prize.</p>
      </div>
      <ul className="plain-list">
        {held.map((e) => (
          <li key={e.index} className="panel-body rule row between">
            <span>{e.label}, {formatUsdCents(e.usdCents)}</span>
            <ClaimLinkActions run={run} entry={e} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function PayPage() {
  const { runId } = useParams();
  return <RunGate param={runId} skeleton={<PaySkeleton />}>{(run, reload) => <PayView run={run} reload={reload} />}</RunGate>;
}
