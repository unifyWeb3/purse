import { useLayoutEffect } from "react";
import { Link } from "react-router-dom";
import type { Run } from "@purse/client";
import { demoRunId, deployment, isDeploymentReady, refusalRunId } from "../deployment";
import { useRate, useRun, type Load } from "../hooks/data";
import { CheckReceipt } from "../components/CheckReceipt";
import { NotLive } from "../components/Layout";
import { limitsSentence, LivePrices } from "../components/Oracle";
import { OpenPurse, ShutPurse } from "../components/Purse";
import { Reveal } from "../components/Reveal";
import { motionAllowed } from "../lib/motion";
import { TwoSides } from "../components/TwoSides";
import { RunSlip } from "../components/RunSlip";
import { Seal } from "../components/Seal";
import { Chip, Notice, SkeletonRows, useTitle } from "../components/ui";
import { formatRate, shortAddress } from "../lib/format";

export default function Landing() {
  useTitle("Prize money with public proof");
  const rate = useRate(60_000);
  const refusal = refusalRunId();
  const runId = isDeploymentReady() ? demoRunId() : null;
  const { load, reload } = useRun(runId);
  const example = load.state === "ready" ? load.data : null;

  // Things below the fold rise into place as they are reached. The class is added before the first paint,
  // and only when motion is welcome.
  useLayoutEffect(() => {
    if (!motionAllowed(window)) return;
    const root = document.documentElement;
    root.classList.add("js-motion");
    return () => root.classList.remove("js-motion");
  }, []);

  return (
    <div className="landing">
      <section className="hero">
        <div className="hero-text">
          <h1>
            <span className="line"><span className="line-in" style={{ "--i": 0 } as React.CSSProperties}>Prize money</span></span>{" "}
            <span className="line"><span className="line-in" style={{ "--i": 1 } as React.CSSProperties}>with public</span></span>{" "}
            <span className="line"><span className="line-in" style={{ "--i": 2 } as React.CSSProperties}>proof</span></span>
          </h1>
          <p className="lead">Lock the prizes before the judging. Judges score in secret, a contract adds the scores up, and the winners are paid at a rate anyone can check.</p>
          {isDeploymentReady() ? (
            <>
              <div className="row">
                <Link to="/lock" className="btn primary">Take a seat on the jury</Link>
                <Link to="/demo" className="btn">Try the demo</Link>
              </div>
              <p>Been sent a prize? <Link to="/receive">Open it here</Link>. Already paid in XLM? <Link to="/rate">See which rate you got</Link>.</p>
              <p className="small muted">Stellar testnet, so no real money. Both take a minute or two and no wallet.</p>
            </>
          ) : (
            <NotLive />
          )}
        </div>
        {runId !== null ? (
          <div>
            <OpenPurse><ExampleReceipt load={load} reload={reload} /></OpenPurse>
            <p className="small muted purse-caption">{example ? <>A real test payment, read from the contract just now. <Link to={`/r/${runId}`}>Open this receipt</Link></> : " "}</p>
          </div>
        ) : null}
      </section>

      <Reveal><section aria-labelledby="three-h">
        <h2 id="three-h" className="h1">Three things to prove about prize money</h2>
        <dl className="columns three gap-top">
          <div><dt>The money was there</dt><dd>Locked in public before the judging. The sponsor can't take it back early, and the contract won't lock less than was promised. <Link to="/lock" className="block">See a locked purse</Link></dd></div>
          <div><dt>The scores chose the winners</dt><dd>Each judge's scores are sealed on their own phone. The contract adds them up without opening any, and pays the highest totals. <Link to="/lock" className="block">Seal some yourself</Link></dd></div>
          <div><dt>The rate was the market's</dt><dd>Two price services are read inside the payment, and a bad price pays nobody. Every receipt can be recomputed. <Link to="/rate" className="block">Check a rate you got</Link></dd></div>
        </dl>
      </section></Reveal>

      {runId !== null ? <TwoSides load={load} /> : null}

      {example && example.receipts[0]?.payouts[0] ? <Reveal><CheckReceipt run={example} title="Change one payment and the seal won't match" /><p className="proof-line">Or try <Link to="/proof">seven ways to cheat Purse</Link>.</p></Reveal> : null}

      <HowItWorks run={example} loading={load.state === "loading"} />

      <Reveal><section className="refuse" aria-labelledby="rate-h">
        <ShutPurse className="refuse-art" />
        <div className="stack">
          <h2 id="rate-h" className="h1">If the price can't be trusted, the purse stays shut</h2>
          <p>
            The contract reads prices from two separate services, Reflector and RedStone, in the same transaction that pays. {limitsSentence(deployment.limits)} The refusal goes on record too.
            {refusal !== null ? <> <Link to={`/r/${refusal}`}>See a payment the contract refused</Link>.</> : null}
          </p>
          <LivePrices load={rate.load} reading={rate.reading} onRefresh={rate.refresh} />
        </div>
      </section></Reveal>

      <Reveal><section aria-labelledby="who-h">
        <h2 id="who-h" className="h2">Priced in dollars, paid in tokens</h2>
        <p className="under-h">An ordinary payment doesn't say which rate was used. Purse can work it out for any XLM payment on Stellar, even one it didn't make.</p>
        <p className="under-h"><Link to="/rate" className="btn">Check a payment you received</Link></p>
        <dl className="columns">
          <div><dt>This hackathon</dt><dd>"Valued in U.S. dollars and paid in XLM." <a className="block" href="https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules">Rules, section 6 ↗</a></dd></div>
          <div><dt>Stellar Community Fund</dt><dd>Awards of up to $150,000, "valued in USD", paid in XLM. <a className="block" href="https://stellar.gitbook.io/scf-handbook/additional-support/faq">Handbook ↗</a></dd></div>
          <div><dt>Stellar's bug bounty</dt><dd>A "USD value", turned into XLM on the day it is paid. <a className="block" href="https://stellar.org/grants-and-funding/bug-bounty">Rules, section 1.6 ↗</a></dd></div>
          <div><dt>NEAR Hackathon</dt><dd>$250,000, "fixed in USD and paid in NEAR". Purse pays only XLM. <a className="block" href="https://nearhackathon.com/HACKATHON.md">Rules ↗</a></dd></div>
        </dl>
        <p className="small muted">From their own pages, read on 28 December 2026. None of them uses Purse, and the two other Stellar programmes name one price index, so they would have to accept these two sources first. Someone outside the project has tried it: <Link to="/r/1570">$600.00 of test money to three winners</Link>.</p>
      </section></Reveal>

      <Reveal><section aria-labelledby="know-h">
        <h2 id="know-h" className="h2">Before you use it</h2>
        <dl className="columns">
          <div><dt>What it costs</dt><dd>Purse takes nothing. Your wallet pays the network's fee and shows it first.</dd></div>
          <div><dt>Who holds the money</dt><dd>You, until you pay or lock it. What waits in a contract comes back to you if nobody claims it, or if the judging fails.</dd></div>
          <div><dt>What is public</dt><dd>Everything in a run, and every total. Use nicknames. How a judge scored is not.</dd></div>
          <div><dt>What it isn't yet</dt><dd>Testnet only, with no outside audit.</dd></div>
        </dl>
      </section></Reveal>
    </div>
  );
}

/** A real run read from the contract, not a picture of one. */
function ExampleReceipt({ load, reload }: { load: Load<Run | null>; reload: () => void }) {
  if (load.state === "ready" && load.data) return <RunSlip run={load.data} short />;
  if (load.state === "loading") return <div className="slip short stack"><p className="small muted">Reading a real receipt from testnet…</p><SkeletonRows rows={7} /></div>;
  return (
    <div className="slip short stack">
      <Notice tone="warn" title="The example receipt couldn't be read">Stellar testnet didn't answer.</Notice>
      <button type="button" className="btn wide" onClick={reload}>Try again</button>
    </div>
  );
}

/** The four steps, each with the piece of the product it is about. The figures are the example receipt's. */
function HowItWorks({ run, loading }: { run: Run | null; loading: boolean }) {
  const proof = run?.receipts[0]?.rate;
  const show = run !== null || loading;
  return (
    <section aria-labelledby="how-h">
      <h2 id="how-h" className="h1">A payout in four steps</h2>
      <ol className="steps">
        <Reveal as="li" index={0}>
          <div className="step-show" aria-hidden="true" hidden={!show}>
            <ul className="plain-list step-list">
              {(run?.entries ?? []).slice(0, 4).map((e) => (
                <li key={e.index} className="nowrap">{e.label}, {Number(e.usdCents) / 100}, {e.destination.kind === "claim" ? "claim" : shortAddress(e.destination.address, 3, 3)}</li>
              ))}
            </ul>
          </div>
          <h3>1. List winners</h3>
          <p>Type them, or paste a spreadsheet with a name, a dollar amount and an address.</p>
        </Reveal>
        <Reveal as="li" index={1}>
          <div className="step-show" aria-hidden="true" hidden={!show}>
            <div className="stack">
              <Chip tone="ok">Ada O. is ready</Chip>
              <Chip tone="bad">Chidi E. first gave an exchange address. It needs a memo, or the money is lost</Chip>
            </div>
          </div>
          <h3>2. Check addresses</h3>
          <p>This site stops known exchange addresses and accounts that don't exist before any money moves.</p>
        </Reveal>
        <Reveal as="li" index={2}>
          <div className="step-show" aria-hidden="true" hidden={!show}>
            {proof ? (
              <dl className="midpoint num">
                <div><dt>Reflector</dt><dd>${formatRate(proof.reflectorPrice)}</dd></div>
                <div className="mid"><dt>Midpoint</dt><dd>${formatRate(proof.medianPrice)}</dd></div>
                <div><dt>RedStone</dt><dd>${formatRate(proof.redstonePrice)}</dd></div>
              </dl>
            ) : null}
          </div>
          <h3>3. Pay</h3>
          <p>Your wallet signs once for up to 20 winners, and no prize can be paid twice. A winner without a wallet gets a link and claims with a fingerprint.</p>
        </Reveal>
        <Reveal as="li" index={3}>
          <div className="step-show" aria-hidden="true" hidden={!show}>{run && run.receipts.length > 0 ? <Seal run={run} size={148} line={0.45} /> : null}</div>
          <h3>4. Share the receipt</h3>
          <p>Every amount, the rate behind it and every transaction, on a public page with its own seal.</p>
        </Reveal>
      </ol>
    </section>
  );
}
