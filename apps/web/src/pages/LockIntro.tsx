import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ShutPurse } from "../components/Purse";
import { useTitle } from "../components/ui";
import { canBeJudge, makeJudgeKey } from "../lib/judge";
import { LockApiError, startLockDemo } from "../lib/lockApi";
import { lockDemoWinners } from "../lib/lockDemo";
import { lockPath } from "../lib/lockList";

type Step = "idle" | "passkey" | "locking";

/** What a lock is, and a seat on the jury of one. */
export default function LockIntroPage() {
  useTitle("Prizes locked before the judging");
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
    try {
      navigate(lockPath(await startLockDemo(keyHex), lockDemoWinners()));
    } catch (e) {
      setProblem(e instanceof LockApiError ? e.message : "The lock couldn't be made. Try again.");
      setStep("idle");
    }
  }

  const able = canBeJudge();
  return (
    <div className="stack-xl">
      <section className="lock-top">
        <div className="stack">
          <h1 className="big">Locked before anyone has won</h1>
          <p className="lead">The sponsor locks the prize money in public, before the judging. It can only go to the winners the judges sign with their fingerprint.</p>
          <div className="panel"><div className="panel-body stack">
            <h2 className="h3">You are the third judge</h2>
            <p>Two of three judges have to sign before anybody is paid. Ife and Bayo are demo judges on our server. The third seat is yours, with a real passkey on this device.</p>
            <div className="row">
              <button type="button" className="btn primary" onClick={() => void sit()} disabled={!able || step !== "idle"}>
                {step === "passkey" ? "Your device is asking…" : step === "locking" ? "Locking $100.00 on testnet…" : "Take your seat"}
              </button>
              {!able ? <p className="small">This browser can't make passkeys. Try a phone, or a current Chrome, Safari or Edge.</p> : null}
            </div>
            {problem ? <p className="err" role="alert">{problem}</p> : null}
            <p className="small muted">About a minute. Test money on Stellar testnet, and no wallet.</p>
          </div></div>
        </div>
        <ShutPurse className="lock-art" />
      </section>

      <section aria-labelledby="cant-h">
        <h2 id="cant-h" className="h2">What nobody can do, us included</h2>
        <dl className="columns three gap-top">
          <div><dt>Change the winners</dt><dd>The judges sign the exact names, amounts and addresses. Any other list stays unsigned, and the contract won't pay it.</dd></div>
          <div><dt>Take the money early</dt><dd>The sponsor gets it back only after the deadline, and only if nobody was paid.</dd></div>
          <div><dt>Stop the payment</dt><dd>Once enough judges have signed, anyone can press Pay. Nobody has to be asked.</dd></div>
          <div><dt>Promise what isn't there</dt><dd>The contract won't lock less XLM than the promised dollars are worth at that moment.</dd></div>
          <div><dt>Let an AI agent decide</dt><dd>An AI agent can press Pay, but it decides nothing. The winners and amounts are the ones the judges signed.</dd></div>
          <div><dt>See the winners early on-chain</dt><dd>Until the payment the contract holds only a hash of the list. The names travel in the part of the link after #, which isn't sent to a server when the page opens. Anyone with the judges' link can read them, and pressing Pay publishes the list.</dd></div>
        </dl>
      </section>

      <section aria-labelledby="own-h" className="stack">
        <h2 id="own-h" className="h2">For your own event</h2>
        <div className="row">
          <Link to="/lock/new" className="btn">Lock your prizes</Link>
          <Link to="/judge" className="btn">I was asked to judge</Link>
        </div>
        <p className="small muted">What it can't prove: that the judging was fair, or who holds a judge's passkey. The sponsor names the judges. If XLM falls more than the cushion, somebody has to add some before the winners can be paid. No outside audit yet.</p>
      </section>
    </div>
  );
}
