import { useEffect, useLayoutEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Run } from "@purse/client";
import { demoRunId, deployment, isDeploymentReady } from "../deployment";
import { useRun, type Load } from "../hooks/data";
import { clasp } from "../hooks/useLock";
import { Icon } from "../components/icons";
import { NotLive } from "../components/Layout";
import { OpenPurse, ShutPurse } from "../components/Purse";
import { Reveal } from "../components/Reveal";
import { RunSlip } from "../components/RunSlip";
import { SealedInk } from "../components/SealedInk";
import { TwoSides } from "../components/TwoSides";
import { Notice, SkeletonRows, useTitle } from "../components/ui";
import { formatRate } from "../lib/format";
import { motionAllowed } from "../lib/motion";
import { sealOf } from "../lib/sealedView";

/** A run paid by someone who isn't us. */
const OUTSIDE_RUN = 1570;

const line = (i: number) => ({ "--i": i }) as CSSProperties;

export default function Landing() {
  useTitle("Prize money with public proof");
  const runId = isDeploymentReady() ? demoRunId() : null;
  const { load, reload } = useRun(runId);
  const example = load.state === "ready" ? load.data : null;
  const lockId = deployment.clasp.juryExample?.lockId;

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
            <span className="line"><span className="line-in" style={line(0)}>Prize money</span></span>{" "}
            <span className="line"><span className="line-in" style={line(1)}>with public</span></span>{" "}
            <span className="line"><span className="line-in" style={line(2)}>proof</span></span>
          </h1>
          <p className="lead">Lock the prizes, let judges score in secret, and pay the winners at a rate anyone can check.</p>
          {isDeploymentReady() ? (
            <div className="row hero-actions">
              <Link to="/app" className="btn primary">Open the app</Link>
              <Link to="/lock" className="onward">Be a judge for a minute<Icon name="next" /></Link>
            </div>
          ) : (
            <NotLive />
          )}
          <p className="small muted">Stellar testnet, no real money.</p>
        </div>
        {runId !== null ? (
          <div>
            <OpenPurse><ExampleReceipt load={load} reload={reload} /></OpenPurse>
            <p className="small muted purse-caption">{example ? <>Read from the contract just now. <Link to={`/r/${runId}`}>Open this receipt</Link></> : " "}</p>
          </div>
        ) : null}
      </section>

      <Reveal><section aria-labelledby="proofs-h">
        <h2 id="proofs-h" className="section-title">Three proofs you can check</h2>
        <ul className="coupons">
          <Coupon title="The money was there" show={<ShutPurse className="coupon-purse" />} to={lockId ? `/lock/${lockId}` : "/lock"} action="See a finished lock">
            Locked in public before the judging. The sponsor can't take it back early.
          </Coupon>
          <Coupon title="The scores chose the winners" show={<SealedExample lockId={lockId} />} to="/lock" action="Seal some scores">
            Each judge's scores are sealed on their own device. A contract adds them up without opening any.
          </Coupon>
          <Coupon title="The rate was the market's" show={<ExampleRate run={example} loading={load.state === "loading"} />} to="/rate" action="Check a rate">
            Two price sources are read inside the payment. A bad price pays nobody.
          </Coupon>
        </ul>
      </section></Reveal>

      {runId !== null ? <TwoSides load={load} /> : null}

      <Reveal><section className="before" aria-labelledby="know-h">
        <h2 id="know-h" className="section-title">Before you use it</h2>
        <div>
          <dl>
            <div><dt>What it costs</dt><dd>Purse takes nothing. Your wallet shows the network's fee first.</dd></div>
            <div><dt>Who holds the money</dt><dd>You, until you pay or lock it. It comes back if nobody claims it, or if the judging fails.</dd></div>
            <div><dt>What is public</dt><dd>Everything in a run, and every total. Use nicknames. How a judge scored is not.</dd></div>
            <div><dt>What it isn't yet</dt><dd>Testnet only, with no outside audit.</dd></div>
          </dl>
          <p>Someone outside the project has paid $600.00 of test money to three winners. <Link to={`/r/${OUTSIDE_RUN}`} className="nowrap">See receipt {OUTSIDE_RUN}</Link></p>
        </div>
      </section></Reveal>
    </div>
  );
}

/** One proof: a real piece of the product, what it shows, and one way to try it. */
function Coupon({ title, show, to, action, children }: { title: string; show: ReactNode; to: string; action: string; children: ReactNode }) {
  return (
    <li>
      <div className="coupon-show">{show}</div>
      <h3>{title}</h3>
      <p>{children}</p>
      <Link to={to} className="onward">{action}<Icon name="next" /></Link>
    </li>
  );
}

/** The first judge's sheet in a finished lock, as the chain has it. */
function SealedExample({ lockId }: { lockId: number | undefined }) {
  const [sheet, setSheet] = useState<string | null | undefined>(lockId === undefined ? null : undefined);
  useEffect(() => {
    if (lockId === undefined) return;
    let here = true;
    clasp.getSheet(BigInt(lockId), 0).then(
      (read) => here && setSheet(read),
      () => here && setSheet(null),
    );
    return () => {
      here = false;
    };
  }, [lockId]);
  if (!sheet) return <p className="small muted">{sheet === undefined ? "Reading a sealed sheet…" : "Sealed sheet unavailable"}</p>;
  return (
    <figure>
      {[0, 1, 2].filter((e) => sealOf(sheet, e)).map((e) => <SealedInk key={e} hex={sealOf(sheet, e)} label={`Sealed score ${e + 1}`} />)}
      <figcaption className="small muted">One judge's sheet, lock {lockId}</figcaption>
    </figure>
  );
}

/** The two prices and the midpoint of the example receipt. */
function ExampleRate({ run, loading }: { run: Run | null; loading: boolean }) {
  const rate = run?.receipts[0]?.rate;
  if (!run || !rate) return <p className="small muted">{loading ? "Reading the prices…" : "Prices unavailable"}</p>;
  return (
    <figure>
      <dl className="midpoint num">
        <div><dt>Reflector</dt><dd>${formatRate(rate.reflectorPrice)}</dd></div>
        <div className="mid"><dt>Midpoint</dt><dd>${formatRate(rate.medianPrice)}</dd></div>
        <div><dt>RedStone</dt><dd>${formatRate(rate.redstonePrice)}</dd></div>
      </dl>
      <figcaption className="small muted">From receipt {run.id.toString()}</figcaption>
    </figure>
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
