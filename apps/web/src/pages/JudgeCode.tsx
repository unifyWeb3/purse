import { useReducer, useState } from "react";
import { Link } from "react-router-dom";
import { PageHead } from "../components/PageHead";
import { CopyButton, Notice, useTitle } from "../components/ui";
import { canBeJudge, judgesOnThisDevice, makeJudgeKey, type DeviceJudge } from "../lib/judge";
import { judgeNameProblem, judgePasskeyProblem, keyMark, MAX_JUDGE_NAME_BYTES, newJudgeCode, parseJudgeCode, passkeyChoice, type PasskeyChoice } from "../lib/judgeCode";

/** What this page shows once a code exists. Pure, so it can be drawn without a passkey. */
export function JudgeCodeResult({ code, name, again }: { code: string; name: string; again: boolean }) {
  const parsed = parseJudgeCode(code);
  return (
    <section className="panel" aria-labelledby="code-h">
      <div className="panel-body stack">
        <h2 id="code-h">Your judge code{again ? " (the passkey you made before)" : ""}</h2>
        <p className="mono code-box" tabIndex={0} aria-label={`Judge code for ${name}`}>{code}</p>
        <div className="row"><CopyButton text={code} label="Copy my code" primary /></div>
        {parsed.ok ? <p>Your mark: <span className="mono">{keyMark({ keyHex: parsed.judge.keyHex, keysHex: parsed.judge.ballot?.keysHex })}</span>. Ask the organizer whether they see the same mark next to your name, and send it to another judge you know. With it they can check that your seat is really yours.</p> : null}
        {parsed.ok && parsed.judge.ballot ? <p className="muted small">If the judges sign a list, the lock&rsquo;s own page shows your passkey mark instead: <span className="mono">{keyMark({ keyHex: parsed.judge.keyHex })}</span>.</p> : null}
        <p>Send this code to the organizer. They add it to the lock, and you will be shown as &ldquo;{name}&rdquo; in public.</p>
        <p><strong>Score from this same browser on this same device.</strong> The secret that seals your scores is only here.</p>
        <p className="muted">The passkey stays with you and isn't sent to us. The code holds only public keys, so it is safe to send in a chat.</p>
      </div>
    </section>
  );
}

export default function JudgeCodePage() {
  useTitle("Judge");
  const [name, setName] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<{ code: string; name: string; again: boolean } | null>(null);
  // The passkey the next code will use: the newest on this device, including one made just now.
  const [{ older, fresh }, choose] = useReducer(passkeyChoice<DeviceJudge>, null, (): PasskeyChoice<DeviceJudge> => ({ older: judgesOnThisDevice()[0] ?? null, fresh: false }));
  const supported = canBeJudge();
  const reuse = older !== null && !fresh;

  const nameProblem = judgeNameProblem(name);

  /** Straight from the click: the browser only makes a passkey for something the person just did. */
  function make() {
    setShown(true);
    setProblem(null);
    if (nameProblem) return;
    const trimmed = name.trim();
    const show = (keyHex: string, again: boolean) => {
      const next = newJudgeCode(trimmed, keyHex);
      setMade(next.ok ? { code: next.code, name: trimmed, again } : null);
      if (!next.ok) setProblem(next.error);
    };
    if (reuse && older) return show(older.keyHex, true);
    setBusy(true);
    makeJudgeKey(trimmed).then(
      (judge) => {
        choose({ type: "made", judge });
        show(judge.keyHex, false);
      },
      (e) => setProblem(judgePasskeyProblem(e)),
    ).finally(() => setBusy(false));
  }

  const reason = busy ? "Waiting for your device. Follow what it asks." : !supported ? "This browser can't make a passkey" : null;

  return (
    <div className="stack-lg">
      <PageHead title="Judge" line="Make the code an organizer needs from you." how={HOW_IT_WORKS} />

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
            <p className="muted">This device already has a judge passkey. The one with the passkey mark <span className="mono">{keyMark({ keyHex: older.keyHex })}</span> will be used again, so you don't need a second one. <button type="button" className="btn link" onClick={() => { choose({ type: "new" }); setMade(null); }} disabled={busy}>Make a new passkey instead</button></p>
          ) : older ? (
            <p className="muted">A new passkey will be made. <button type="button" className="btn link" onClick={() => { choose({ type: "old" }); setMade(null); }} disabled={busy}>Use the one from before</button></p>
          ) : null}
          <div className="row">
            <button type="submit" className={`btn${made ? "" : " primary"}`} disabled={reason !== null}>{busy ? "Making…" : made ? "Make another code" : "Make my judge code"}</button>
            <span className="hint" id="judge-reason" role="status">{reason}</span>
          </div>
          {problem ? <p className="err" role="alert">{problem}</p> : null}
        </div>
      </form>

      {made ? <JudgeCodeResult {...made} /> : <p>Nobody asked you yet? <Link to="/lock">Take a seat on our practice jury</Link>. It takes about a minute.</p>}
    </div>
  );
}

const HOW_IT_WORKS = {
  steps: [
    { title: "You make a passkey here", text: "That is your fingerprint, your face or your screen lock. It stays with you." },
    { title: "You send the code to the organizer", text: "It holds public keys and your name, nothing secret." },
    { title: "They lock the prizes and send you a link", text: "Open it in this same browser. The secret that seals your scores is only here." },
    { title: "You score, or approve the winners", text: "Your scores are sealed on this device before anything is sent." },
  ],
};
