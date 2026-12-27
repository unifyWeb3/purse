import { Link } from "react-router-dom";
import { demoRunId, deployment, isDeploymentReady, refusalRunId } from "../deployment";
import { useRate, useRun } from "../hooks/data";
import { limitsSentence, LivePrices } from "../components/Oracle";
import { NotLive, TryDemoButton } from "../components/Layout";
import { RunSlip } from "../components/RunSlip";
import { YourRuns } from "../components/YourRuns";
import { Notice, SkeletonRows, useTitle } from "../components/ui";

export default function Landing() {
  useTitle("Dollar-priced prizes, paid in XLM");
  const rate = useRate(60_000);
  const refusal = refusalRunId();

  return (
    <div className="stack-lg">
      <section className="band">
        <div className="hero">
          <div className="hero-text stack">
            <h1>Pay hackathon winners in XLM, at a rate anyone can check.</h1>
            <p className="lead">For organizers who promise prizes in dollars. Purse checks every address, converts at two live prices, pays the whole list and publishes the receipt. Winners without a wallet claim from a link.</p>
            {isDeploymentReady() ? (
              <>
                <div className="row">
                  <TryDemoButton />
                  <Link to="/new" className="btn on-band">Pay your own list</Link>
                </div>
                <p className="small">Stellar testnet, so no real money. The demo needs no wallet.</p>
              </>
            ) : (
              <NotLive />
            )}
          </div>
          <ExampleReceipt />
        </div>
      </section>

      <YourRuns />

      <section className="section stack" aria-labelledby="how-h">
        <h2 id="how-h" className="h2">How a payout works</h2>
        <ol className="columns">
          <li><h3>1. List winners</h3><p>Type them, or paste a spreadsheet with a name, a dollar amount and an address.</p></li>
          <li><h3>2. Check addresses</h3><p>Exchange deposit addresses and accounts that don't exist are stopped before any money moves.</p></li>
          <li><h3>3. Pay</h3><p>Your wallet signs once for up to 20 winners. Longer lists take more payments, and nobody in a run can be paid twice.</p></li>
          <li><h3>4. Share the receipt</h3><p>Every amount, the rate behind it and every transaction, on a public page.</p></li>
        </ol>
      </section>

      <section className="section panel" aria-labelledby="rate-h">
        <div className="panel-head stack">
          <h2 id="rate-h">If the price can't be trusted, nobody is paid</h2>
          <p>
            The contract reads two independent prices in the same transaction that pays. {limitsSentence(deployment.limits)} The refusal goes on record too.
            {refusal !== null ? <> <Link to={`/r/${refusal}`}>See a payment the contract refused</Link>.</> : null}
          </p>
        </div>
        <div className="panel-body"><LivePrices load={rate.load} reading={rate.reading} onRefresh={rate.refresh} /></div>
      </section>

      <section className="section stack" aria-labelledby="know-h">
        <h2 id="know-h" className="h2">Before you use it</h2>
        <dl className="columns">
          <div><dt>What it costs</dt><dd>Purse takes nothing. Your wallet pays the network: about 1 XLM in all for four winners, 6 for forty.</dd></div>
          <div><dt>Who holds the money</dt><dd>Your own wallet, until you pay. Only prizes for claim links wait in the contract: the winner's link takes them out, or you can after the deadline.</dd></div>
          <div><dt>What is public</dt><dd>Everything in a run: names, amounts, addresses and times. Use nicknames.</dd></div>
          <div><dt>What it isn't yet</dt><dd>Testnet only, and not audited by anyone outside the project.</dd></div>
        </dl>
      </section>
    </div>
  );
}

/** A real run read from the contract, not a picture of one. */
function ExampleReceipt() {
  const runId = demoRunId();
  const { load, reload } = useRun(isDeploymentReady() ? runId : null);
  if (!isDeploymentReady() || runId === null) return null;
  if (load.state === "ready" && load.data) {
    return (
      <div className="stack">
        <RunSlip run={load.data} />
        <p className="small">A real test payment, read from the contract just now. <Link to={`/r/${runId}`}>Open this receipt</Link></p>
      </div>
    );
  }
  if (load.state === "loading") return <div className="slip stack"><p className="small muted">Reading a real receipt from testnet…</p><SkeletonRows rows={11} /></div>;
  return (
    <Notice tone="warn" title="The example receipt couldn't be read" action={<button type="button" className="btn" onClick={reload}>Try again</button>}>
      Stellar testnet didn't answer.
    </Notice>
  );
}
