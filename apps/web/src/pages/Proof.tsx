import { useState } from "react";
import { Link } from "react-router-dom";
import { ShutPurse } from "../components/Purse";
import { Chip, ContractLink, Notice, TxLink, useTitle } from "../components/ui";
import { deployedContractId, deployment, refusalRunId } from "../deployment";
import { absoluteAppUrl } from "../lib/claimLinks";
import { cheats, exhibitLock, proofRun, recordedTxs, type Cheat, type Verdict } from "../lib/cheats";
import { receiptPath } from "../lib/explorer";

type State = { step: "idle" | "running" | "failed" } | { step: "done"; verdict: Verdict };

const KINDS = {
  "live simulation": "Live simulation: the network runs the real contract now. Nothing is signed or sent.",
  "recorded transaction": "Recorded transaction: it happened on testnet, and this page reads it back.",
  "app check": "App check: this site does it in your browser.",
} as const;

export default function ProofPage() {
  useTitle("Seven ways to cheat Purse");
  const [list] = useState(() => cheats());
  const [states, setStates] = useState<Record<string, State>>({});
  const running = list.some((c) => states[c.id]?.step === "running");
  const done = list.flatMap((c) => { const s = states[c.id]; return s?.step === "done" ? [s.verdict] : []; });

  async function run(cheat: Cheat) {
    const set = (state: State) => setStates((all) => ({ ...all, [cheat.id]: state }));
    set({ step: "running" });
    try {
      set({ step: "done", verdict: await cheat.run() });
    } catch {
      set({ step: "failed" });
    }
  }

  return (
    <div className="stack-xl">
      <section className="receive-hero">
        <div className="stack">
          <h1 className="big">Seven ways to cheat Purse</h1>
          <p className="lead">Try each one. Its honest version runs beside it, so a refusal means something.</p>
          <div className="row">
            <button type="button" className="btn primary" disabled={running} onClick={() => list.forEach((c) => void run(c))}>{running ? "Trying…" : "Try all seven"}</button>
            <p role="status">{done.length === list.length ? `${done.filter((v) => v.cheat.stopped).length} of ${list.length} were stopped.` : ""}</p>
          </div>
          <p className="muted small">No wallet needed. Nothing here is signed or sent.</p>
        </div>
        <ShutPurse className="receive-art" />
      </section>

      <ol className="plain-list cheats">
        {list.map((c, i) => <Try key={c.id} number={i + 1} cheat={c} state={states[c.id] ?? { step: "idle" }} onRun={() => void run(c)} />)}
      </ol>

      <section aria-labelledby="who-h">
        <h2 id="who-h" className="h2">Who enforces what</h2>
        <div className="receive-grid gap-top">
          <div className="panel"><div className="panel-body stack">
            <h3 className="h3">The contract, for everyone</h3>
            <ul>
              <li>Both prices recent and close to each other, or nobody is paid.</li>
              <li>Every amount follows from their midpoint.</li>
              <li>A prize is paid once.</li>
              <li>Only the organizer pays, changes an unpaid address, or takes a prize back after its deadline.</li>
              <li>A claim goes only to the wallet the link's key signed for.</li>
            </ul>
            <p className="small">Nobody outside has audited it. What still rests on trust: an admin key can change the limits for later payments, though every receipt records the ones it was paid under. The organizer has seen every claim link. And one who calls the contract without this site can fill a run until a claim no longer fits; the claim page measures that and warns. Contract <ContractLink id={deployedContractId()} />.</p>
          </div></div>
          <div className="panel"><div className="panel-body stack">
            <h3 className="h3">This site, for people who use it</h3>
            <ul>
              <li>Listed exchange addresses and missing accounts are blocked.</li>
              <li>A payment over 1% above the amount on screen isn't sent.</li>
              <li>The wallet is never asked for more than the one call on screen.</li>
              <li>Claim links must be saved before money is locked behind them.</li>
            </ul>
            <p className="small">Calling the contract without this site skips these checks.</p>
          </div></div>
        </div>
      </section>

      <section aria-labelledby="own-h">
        <h2 id="own-h" className="h2">Check it with your own tools</h2>
        <div className="panel gap-top"><div className="panel-body stack">
          <p>A script or an assistant can read rates, receipts and locks, rerun the checks and prepare a list. Six of the seven tools only read. pay_lock moves money, but it can't choose where: it pays locked prizes only to the winners the judges signed. No tool asks for a key, and a list you prepare is paid only when you sign it in your own wallet.</p>
          <dl className="facts">
            <div><dt>MCP endpoint</dt><dd className="mono">{absoluteAppUrl("/api/mcp")}</dd></div>
            <div><dt>Tools</dt><dd>check_address, get_live_rate, get_receipt, verify_receipt, prepare_run, check_lock, pay_lock</dd></div>
          </dl>
          <p className="small muted">No key, no account. A request with a secret key or a claim link in it is refused. <a href="/llms.txt">Read the details</a>.</p>
        </div></div>
      </section>

      <section aria-labelledby="tx-h">
        <h2 id="tx-h" className="h2">Every recorded transaction</h2>
        <p className="muted">On Stellar testnet, each on a public explorer that isn't ours.</p>
        <details className="gap-top">
          <summary>Show all {recordedTxs().reduce((n, g) => n + g.txs.length, 0)}</summary>
        <div className="tx-groups">
          {recordedTxs().map((g) => (
            <div key={g.title}>
              <h3 className="h3">{g.runId !== null ? <Link to={receiptPath(g.runId)}>{g.title}</Link> : g.title}</h3>
              <ul className="plain-list">{g.txs.map((t) => <li key={t.hash}>{t.what} <TxLink hash={t.hash} label={`${t.hash.slice(0, 8)}… ↗`} /></li>)}</ul>
            </div>
          ))}
        </div>
        </details>
      </section>
    </div>
  );
}

function Try({ number, cheat, state, onRun }: { number: number; cheat: Cheat; state: State; onRun: () => void }) {
  const refusal = refusalRunId();
  const drill = deployment.refusalRun as { armTxHash: string; payTxHash: string; restoreTxHash: string } | undefined;
  return (
    <li className="panel">
      <div className="panel-body cheat">
        <div className="stack">
          <h2 className="h2">{number}. {cheat.title}</h2>
          <p>{cheat.how}</p>
          <button type="button" className="btn" disabled={state.step === "running"} onClick={onRun}>{state.step === "running" ? "Trying…" : state.step === "idle" ? "Run" : "Run again"}<span className="sr-only">: {cheat.title}</span></button>
        </div>
        <div className={`stack cheat-result${state.step === "idle" ? " idle" : ""}`} role="status">
          {state.step === "done" ? (
            <>
              <p className="outcome"><Chip tone={state.verdict.cheat.stopped ? "ok" : "bad"}><strong>{state.verdict.cheat.stopped ? "Stopped" : "Not stopped"}</strong></Chip>{state.verdict.cheat.text}</p>
              <p className="outcome"><Chip tone={state.verdict.honest.ok ? "ok" : "warn"}><strong>Done honestly</strong></Chip>{state.verdict.honest.text}</p>
            </>
          ) : state.step === "failed" ? (
            <Notice tone="warn" title="Stellar testnet didn't answer">This shows nothing either way. Try again.</Notice>
          ) : (
            <p className="muted">{state.step === "running" ? "Asking the network…" : "Not tried yet."}</p>
          )}
          <p className="small muted">{KINDS[cheat.kind]}</p>
        </div>
        <div className="cheat-why small">
          <p><strong>{cheat.enforcedBy === "contract" ? "The contract stops it." : "This site stops it, not the contract."}</strong> {cheat.because}</p>
          <p>
            {cheat.id === "stale-price" && refusal !== null && drill ? <><Link to={receiptPath(refusal)}>Receipt {refusal.toString()}</Link>, <TxLink hash={drill.armTxHash} label="limit lowered ↗" />, <TxLink hash={drill.payTxHash} label="payment refused ↗" />, <TxLink hash={drill.restoreTxHash} label="limit put back ↗" /></> : null}
            {cheat.id === "edited-receipt" ? <Link to={receiptPath(deployment.demoRunId!)}>Receipt {deployment.demoRunId}</Link> : null}
            {cheat.id === "pay-twice" || cheat.id === "redirect-claim" ? <><Link to={receiptPath(proofRun.runId)}>Run {proofRun.runId}</Link>, made for this page. We threw its keys away, so it stays as it is.</> : null}
            {cheat.id === "eleven-points" || cheat.id === "another-seat" ? <><Link to={`/lock/${exhibitLock.lockId}`}>Lock {exhibitLock.lockId}</Link>, made for this page. This judge's secret is public on purpose, so nobody's real scores are touched.</> : null}
            {cheat.id === "exchange-address" ? <Link to={`/address#${deployment.sampleWinners!.exchangeBlocked}`}>Check that address yourself</Link> : null}
          </p>
        </div>
      </div>
    </li>
  );
}
