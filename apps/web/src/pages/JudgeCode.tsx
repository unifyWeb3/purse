import { useState } from "react";
import { BackLink, CopyButton, Notice, useTitle } from "../components/ui";
import { canBeJudge, judgesOnThisDevice, makeJudgeKey, type DeviceJudge } from "../lib/judge";
import { encodeJudgeCode, judgeNameProblem, judgePasskeyProblem, MAX_JUDGE_NAME_BYTES } from "../lib/judgeCode";

/** What this page shows once a code exists. Pure, so it can be drawn without a passkey. */
export function JudgeCodeResult({ code, name, again }: { code: string; name: string; again: boolean }) {
  return (
    <section className="panel" aria-labelledby="code-h">
      <div className="panel-body stack">
        <h2 id="code-h">Your judge code{again ? " (the passkey you made before)" : ""}</h2>
        <p className="mono" aria-label={`Judge code for ${name}`}>{code}</p>
        <div className="row"><CopyButton text={code} label="Copy code" small={false} /></div>
        <p>Send this code to the organizer. They add it to the lock, and you will be shown as &ldquo;{name}&rdquo; in public.</p>
        <p className="muted">The passkey stays on this device and never leaves it, so use this same browser and device when it is time to sign. The code holds only the public half, so it is safe to send in a chat.</p>
      </div>
    </section>
  );
}

export default function JudgeCodePage() {
  useTitle("Judge code");
  const [name, setName] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<{ code: string; name: string; again: boolean } | null>(null);
  // The newest passkey made on this device. Read once: making another changes the list.
  const [older] = useState<DeviceJudge | null>(() => judgesOnThisDevice()[0] ?? null);
  const [fresh, setFresh] = useState(false);
  const supported = canBeJudge();
  const reuse = older !== null && !fresh;

  const nameProblem = judgeNameProblem(name);

  /** Straight from the click: the browser only makes a passkey for something the person just did. */
  function make() {
    setShown(true);
    setProblem(null);
    if (nameProblem) return;
    const trimmed = name.trim();
    if (reuse && older) {
      setMade({ code: encodeJudgeCode({ name: trimmed, keyHex: older.keyHex }), name: trimmed, again: true });
      return;
    }
    setBusy(true);
    makeJudgeKey(trimmed).then(
      (judge) => {
        setMade({ code: encodeJudgeCode({ name: trimmed, keyHex: judge.keyHex }), name: trimmed, again: false });
        setFresh(false);
      },
      (e) => setProblem(judgePasskeyProblem(e)),
    ).finally(() => setBusy(false));
  }

  const reason = busy ? "Waiting for your device. Follow what it asks." : !supported ? "This browser can't make a passkey" : null;

  return (
    <div className="stack-lg">
      <BackLink to="/">Front page</BackLink>
      <div>
        <h1 className="big">Be a judge</h1>
        <p className="muted">An organizer is locking prize money until the judges have decided. You approve the winners later with a passkey, which is your fingerprint, your face or your screen lock. Here you make that passkey and get a code for the organizer.</p>
      </div>

      {!supported ? (
        <Notice tone="warn" title="This browser can't make a passkey">
          Open this page in Chrome, Safari or Edge, on a phone or laptop that has a fingerprint, face or screen lock.
        </Notice>
      ) : null}

      <form className="panel" onSubmit={(e) => { e.preventDefault(); make(); }} noValidate>
        <div className="panel-body stack">
          <div className="field">
            <label htmlFor="judge-name">Your name, as it will be shown in public</label>
            <input id="judge-name" type="text" autoComplete="name" value={name} placeholder="Ife Adeyemi" aria-invalid={shown && nameProblem ? true : undefined} aria-describedby="judge-name-help" disabled={busy} onChange={(e) => { setName(e.target.value); setMade(null); }} />
            <span id="judge-name-help" className={shown && nameProblem ? "err" : "hint"}>{shown && nameProblem ? nameProblem : `A nickname is fine. Up to ${MAX_JUDGE_NAME_BYTES} bytes. Everyone who opens the lock sees it.`}</span>
          </div>
          {reuse ? (
            <p className="muted">This device already has a judge passkey. It will be used again, so you don't need a second one. <button type="button" className="btn link" onClick={() => setFresh(true)} disabled={busy}>Make a new passkey instead</button></p>
          ) : older ? (
            <p className="muted">A new passkey will be made. <button type="button" className="btn link" onClick={() => setFresh(false)} disabled={busy}>Use the one from before</button></p>
          ) : null}
          <div className="row">
            <button type="submit" className="btn primary" disabled={reason !== null}>{busy ? "Making…" : "Make my judge code"}</button>
            <span className="hint" id="judge-reason" role="status">{reason}</span>
          </div>
          {problem ? <p className="err" role="alert">{problem}</p> : null}
        </div>
      </form>

      {made ? <JudgeCodeResult {...made} /> : null}
    </div>
  );
}
