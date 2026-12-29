import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ShutPurse } from "../components/Purse";
import { useTitle } from "../components/ui";
import { deployment } from "../deployment";
import { makeBallotKeys } from "../lib/ballotSecrets";
import { canBeJudge, makeJudgeKey } from "../lib/judge";
import { LockApiError, startJuryDemo } from "../lib/lockApi";

type Step = "idle" | "passkey" | "locking";

/** Prize money that is locked before the judging, and a seat on a jury nobody can look into. */
export default function LockIntroPage() {
  useTitle("Judged in secret, paid in public");
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("idle");
  const [problem, setProblem] = useState<string | null>(null);

  async function sit() {
    setProblem(null);
    setStep("passkey");
    let keyHex: string;
    try {
      keyHex = (await makeJudgeKey("You")).keyHex;
    } catch {
      setProblem("Your device didn't make a passkey, so nothing was locked. Try again, and say yes when it asks.");
      return setStep("idle");
    }
    setStep("locking");
    let ballot;
    try {
      ballot = makeBallotKeys(keyHex);
    } catch {
      setProblem("This browser doesn't keep data for this site, and the secret that seals your scores has to stay here. Try outside a private window.");
      return setStep("idle");
    }
    try {
      navigate(`/lock/${await startJuryDemo(keyHex, ballot)}`);
    } catch (e) {
      setProblem(e instanceof LockApiError ? e.message : "The lock couldn't be made. Try again.");
      setStep("idle");
    }
  }

  const able = canBeJudge();
  const example = deployment.clasp.juryExample?.lockId;
  return (
    <div className="stack-xl">
      <section className="lock-top">
        <div className="stack">
          <h1 className="big">Judged in secret, paid in public</h1>
          <p className="lead">The prize money is locked first. Judges score on their own phones, and nobody sees who gave what. A contract adds the scores up and pays the winners.</p>
          <div className="panel"><div className="panel-body stack">
            <h2 className="h3">You are the third judge</h2>
            <p>Score three projects for $100.00 of test prizes. Your scores are sealed on this device, with a real passkey, before anything is sent.</p>
            <div className="row">
              <button type="button" className="btn primary" onClick={() => void sit()} disabled={!able || step !== "idle"}>
                {step === "passkey" ? "Your device is asking…" : step === "locking" ? "Locking $100.00 on testnet…" : "Take your seat"}
              </button>
              {!able ? <p className="small">This browser can't make passkeys. Try a phone, or a current Chrome, Safari or Edge.</p> : null}
            </div>
            {problem ? <p className="err" role="alert">{problem}</p> : null}
            <p className="small muted">About a minute, and no wallet. The other two judges are ours.{example ? <> Or <Link to={`/lock/${example}`}>look at a finished one</Link>.</> : null}</p>
          </div></div>
        </div>
        <ShutPurse className="lock-art" />
      </section>

      <section aria-labelledby="how-h">
        <h2 id="how-h" className="h2">How can a sum be public when the numbers aren't?</h2>
        <p className="gap-top measure">Each judge's device hides every score under a mask it shares with the other judges. One sheet alone means nothing. Add all of them up and the masks cancel, so only the total is left. No single key opens a sheet. All the other judges together could work one out, so one real judge beside you keeps your scores secret. And each sheet carries a proof that its scores are between 0 and 10, which the contract checks.</p>
      </section>

      <section aria-labelledby="cant-h">
        <h2 id="cant-h" className="h2">What nobody can do</h2>
        <dl className="columns three gap-top">
          <div><dt>Read a judge's scores</dt><dd>It would take all the other judges together. A sponsor who made them all up would be that, so each judge can check that another one is real before sealing.</dd></div>
          <div><dt>Choose the winners</dt><dd>The entries, their addresses and the prizes are fixed before the judging. After it the contract pays the highest totals.</dd></div>
          <div><dt>Decide whether to pay</dt><dd>When the sheets are in, anyone can start the count, an AI agent too. It has nothing to decide. It waits only while a price can't be trusted or the lock holds too little XLM, and anyone can add some.</dd></div>
          <div><dt>Block it by staying away</dt><dd>A judge who never scores doesn't count. The others finish without them, as long as enough of them do.</dd></div>
          <div><dt>Take the money early</dt><dd>The sponsor gets it back only if the judging fails, and only after the deadline.</dd></div>
          <div><dt>Promise what isn't there</dt><dd>The contract won't lock less XLM than the promised dollars are worth at that moment.</dd></div>
        </dl>
      </section>

      <section aria-labelledby="own-h" className="stack">
        <h2 id="own-h" className="h2">For your own event</h2>
        <p className="measure">Judges can score in secret, or sign a list of winners they agreed on elsewhere. Both pay only from the lock.</p>
        <div className="row">
          <Link to="/lock/new" className="btn">Lock your prizes</Link>
          <Link to="/judge" className="btn">I was asked to judge</Link>
        </div>
        <p className="small muted measure">What it can't prove: that the judging was wise, that the judges didn't talk to each other, or who holds a judge's passkey. The sponsor names the judges and the entries. A lock starts with 20% more XLM than it needs. If XLM falls further than that, nobody is paid until somebody adds some. We hold one key: it sets how old and how far apart the two prices may be. It can't move money, but set badly it could hold a payment up. No outside audit yet.</p>
      </section>
    </div>
  );
}
