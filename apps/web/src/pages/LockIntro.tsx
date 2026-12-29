import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PageHead } from "../components/PageHead";
import { useTitle } from "../components/ui";
import { deployment } from "../deployment";
import { makeBallotKeys } from "../lib/ballotSecrets";
import { canBeJudge, makeJudgeKey } from "../lib/judge";
import { rememberLock } from "../lib/localLocks";
import { LockApiError, startJuryDemo } from "../lib/lockApi";

type Step = "idle" | "passkey" | "locking";

/** Where a lock begins: a seat on our practice jury, or a lock of your own. */
export default function LockIntroPage() {
  useTitle("Lock prizes");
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
      const id = await startJuryDemo(keyHex, ballot);
      rememberLock(id, "judge");
      navigate(`/lock/${id}`);
    } catch (e) {
      setProblem(e instanceof LockApiError ? e.message : "The lock couldn't be made. Try again.");
      setStep("idle");
    }
  }

  const able = canBeJudge();
  const example = deployment.clasp.juryExample?.lockId;
  return (
    <div className="stack-lg">
      <PageHead title="Lock prizes" line="The money is locked before the judging. Judges score in secret, and the highest totals are paid." how={HOW_IT_WORKS} />

      <div className="two-cards">
        <section className="panel" aria-labelledby="try-h">
          <div className="panel-body stack">
            <h2 id="try-h">Be a judge for a minute</h2>
            <p>Score three projects for $100.00 of test prizes. Your scores are sealed on this device, with a real passkey, before anything is sent.</p>
            <div className="row">
              <button type="button" className="btn primary" onClick={() => void sit()} disabled={!able || step !== "idle"}>
                {step === "passkey" ? "Your device is asking…" : step === "locking" ? "Locking $100.00 on testnet…" : "Take your seat"}
              </button>
            </div>
            {!able ? <p className="small">This browser can't make passkeys. Try a phone, or a current Chrome, Safari or Edge.</p> : null}
            {problem ? <p className="err" role="alert">{problem}</p> : null}
            <p className="small muted">No wallet needed. The other two judges are ours.{example ? <> Or <Link to={`/lock/${example}`}>look at a finished judging</Link>.</> : null}</p>
          </div>
        </section>
        <section className="panel" aria-labelledby="own-h">
          <div className="panel-body stack">
            <h2 id="own-h">For your own event</h2>
            <p>Name the entries, the prizes and the judges, and lock the XLM from your wallet. Judges score in secret, or sign a list they agreed on elsewhere.</p>
            <div className="row"><Link to="/lock/new" className="btn">Set up a lock</Link></div>
            <p className="small muted">Asked to judge one? <Link to="/judge">Make your judge code</Link>.</p>
          </div>
        </section>
      </div>

      <section className="panel" aria-labelledby="cant-h">
        <div className="panel-head"><h2 id="cant-h">What nobody can do</h2></div>
        <dl className="panel-body facts-grid">
          <div><dt>Read a judge's scores alone</dt><dd>It would take all the other judges together. Each judge can check that another one is real before sealing.</dd></div>
          <div><dt>Choose the winners afterwards</dt><dd>Entries, addresses and prizes are fixed before the judging. The contract pays the highest totals.</dd></div>
          <div><dt>Decide whether to pay</dt><dd>Anyone can start the count, an AI agent too. It waits only while a price can't be trusted or the lock holds too little XLM.</dd></div>
          <div><dt>Block it by staying away</dt><dd>The others finish without a judge who never scores, as long as enough of them do.</dd></div>
          <div><dt>Take the money early</dt><dd>The sponsor gets it back only if the judging fails, and only after the deadline.</dd></div>
          <div><dt>Promise what isn't there</dt><dd>The contract won't lock less XLM than the promised dollars are worth at that moment.</dd></div>
        </dl>
        <p className="panel-body rule small muted">What it can't prove: that the judging was wise, that the judges didn't talk to each other, or that they are real people. The sponsor names them. A lock starts with 20% more XLM than it needs. If XLM falls further than that, nobody is paid until somebody adds some. We hold one key: it sets how old and how far apart the two prices may be. It can't move money, but set badly it could hold a payment up. No outside audit yet.</p>
      </section>
    </div>
  );
}

const HOW_IT_WORKS = {
  steps: [
    { title: "The sponsor locks the prizes", text: "The entries, their addresses, the prizes and the judges are fixed at the same moment." },
    { title: "Each judge seals their scores on their own device", text: "Every score is hidden under a mask shared with the other judges, and carries a proof that it is between 0 and 10. One sheet alone means nothing." },
    { title: "The contract adds the sheets up", text: "The masks cancel, so only each entry's total is left. No sheet is opened. That is how a sum can be public when the numbers aren't." },
    { title: "The highest totals are paid", text: "At a rate the contract reads itself, with a public receipt. What isn't needed goes back to the sponsor." },
  ],
  note: "No single key opens a sheet. All the other judges together could work one out, so one real judge beside you keeps your scores secret.",
};
