import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { NewEntry, Run } from "@purse/client";
import { freeAfter, type Lock } from "@purse/client/clasp";
import { AddXlm } from "../components/AddXlm";
import { OpenPurse, ShutPurse } from "../components/Purse";
import { RunSlip } from "../components/RunSlip";
import { WriteWinners } from "../components/WriteWinners";
import { AccountLink, Chip, ContractLink, CopyButton, Notice, SkeletonRows, TabTitle, useTitle } from "../components/ui";
import { SIGNED } from "../components/lockHow";
import { PageHead } from "../components/PageHead";
import { deployment } from "../deployment";
import { useRate, useRun } from "../hooks/data";
import { clasp, useBallot, useLock } from "../hooks/useLock";
import { absoluteAppUrl } from "../lib/claimLinks";
import { parseRunIdParam } from "../lib/client";
import { receiptPath } from "../lib/explorer";
import { formatUsdCents, formatUtcDate, formatUtcDateTime, formatXlm, formatXlmRounded, pluralize, quoteStroops, shortAddress } from "../lib/format";
import { approve, isBy, judgesOnThisDevice } from "../lib/judge";
import { keyMark } from "../lib/judgeCode";
import { askDemoJudge, deliverSignature, LockApiError, openLock, returnRest } from "../lib/lockApi";
import { LOCK_DEMO_NAME } from "../lib/lockDemo";
import { agentRequest, listInFragment, listTotal, lockPath } from "../lib/lockList";
import { checkDestination, type CheckResult } from "../lib/readiness";
import { encodeMuxedAddress } from "@purse/client";
import { FIRST_LOCK_ID } from "@purse/client/clasp";
import SealedLock from "./SealedLock";

export default function LockPage() {
  const id = parseRunIdParam(useParams().id);
  const { load, reload } = useLock(id);
  if (load.state === "loading") return <div className="stack"><TabTitle title="Lock" /><h1 className="page-title">Reading the lock…</h1><SkeletonRows rows={5} /></div>;
  if (load.state !== "ready")
    return <div className="stack"><TabTitle title="The lock couldn't be read" /><h1 className="page-title">The lock couldn't be read</h1><Notice tone="warn" title="Stellar testnet didn't answer" action={<button type="button" className="btn primary" onClick={reload}>Try again</button>}>The money in it is safe either way.</Notice></div>;
  if (!load.data) return <div className="stack"><TabTitle title="No such lock" /><h1 className="page-title">No such lock</h1><p>{id !== null && id < FIRST_LOCK_ID ? `Locks below ${FIRST_LOCK_ID} were made with an earlier version of the contract, which was replaced on 29 December 2026. Their receipts still work. ` : "Check the link. "}Or <Link to="/lock">see how a lock works</Link>.</p></div>;
  return <EitherLock lock={load.data} reload={reload} />;
}

/** Judges either sign a list, or score in secret. The contract knows which. */
function EitherLock({ lock, reload }: { lock: Lock; reload: () => void }) {
  const { load, reload: readAgain } = useBallot(lock.id, lock);
  if (load.state === "loading") return <div className="stack"><TabTitle title="Lock" /><h1 className="page-title">Reading the lock…</h1><SkeletonRows rows={5} /></div>;
  if (load.state !== "ready")
    return <div className="stack"><TabTitle title="The lock couldn't be read" /><h1 className="page-title">The lock couldn't be read</h1><Notice tone="warn" title="Stellar testnet didn't answer" action={<button type="button" className="btn primary" onClick={readAgain}>Try again</button>}>The money in it is safe either way.</Notice></div>;
  return load.data ? <SealedLock lock={lock} ballot={load.data} reload={reload} /> : <LockView lock={lock} reload={reload} />;
}

function LockView({ lock, reload }: { lock: Lock; reload: () => void }) {
  useTitle(`Lock ${lock.id}: ${lock.name}`);
  const paidRun = lock.state.kind === "paid" ? lock.state.runId : null;
  const { load } = useRun(paidRun);
  const run = paidRun !== null && load.state === "ready" ? load.data : null;
  const demo = lock.name === LOCK_DEMO_NAME;
  const waiting = lock.state.kind === "locked";
  const [linked, setLinked] = useState(() => listInFragment(window.location.hash));
  const showList = (list: NewEntry[] | null) => {
    setLinked(list);
    window.history.replaceState(null, "", list ? lockPath(lock.id, list) : window.location.pathname);
  };
  const winners = useMemo<NewEntry[] | null>(() => (run ? run.entries : waiting ? linked : null), [run, linked, waiting]);
  const mine = useMemo(() => {
    const here = judgesOnThisDevice();
    const seat = lock.judges.findIndex((j) => here.some((k) => k.keyHex === j.keyHex));
    return seat < 0 ? null : { seat, credentialId: here.find((k) => k.keyHex === lock.judges[seat].keyHex)!.credentialId };
  }, [lock.judges]);

  const late = waiting && Date.now() / 1000 > freeAfter(lock);

  // In our own demo one demo judge signs by itself, as soon as the page shows the list.
  const asked = useRef(false);
  const demoWaits = demo && lock.state.kind === "locked" && !lock.votes.some((v) => v.judge === 0);
  useEffect(() => {
    if (!demoWaits || asked.current) return;
    asked.current = true;
    askDemoJudge(lock.id).then(reload, reload);
  }, [demoWaits, lock.id, reload]);

  const list = winners ? <Winners winners={winners} lock={lock} paid={run !== null} onOther={!demo && lock.state.kind === "locked" ? () => showList(null) : null} /> : null;
  return (
    <div className="stack-lg">
      <PageHead
        over={lock.name}
        how={SIGNED}
        title={lock.state.kind === "paid" ? `${formatUsdCents(lock.promisedCents)} paid to the judges' winners` : lock.state.kind === "returned" ? "Nobody was paid, so it went back" : `${formatUsdCents(lock.promisedCents)} is locked for the winners`}
        line={lock.state.kind === "paid"
              ? `It was locked on ${formatUtcDate(lock.lockedAt)}, before the judges decided, and went only where they signed.`
              : lock.state.kind === "returned"
                ? `The judges had until ${formatUtcDate(lock.decideBy)}.`
                : `It can go only to winners that ${lock.needed} of ${pluralize(lock.judges.length, "judge")} sign. ${late ? "Time is up, so it can now go back to the sponsor instead." : lock.agreedAt === null ? `Until ${formatUtcDate(lock.decideBy)}, not even the sponsor can take it back.` : `They have agreed, so the winners have until ${formatUtcDate(freeAfter(lock))} before the sponsor can take it back.`}`}
      />
      <section className="lock-top">
        <div className="stack">
          <Action lock={lock} winners={winners} run={run} mine={mine} demoWaits={demoWaits} reload={reload} />
          {late ? <GiveBack lock={lock} reload={reload} /> : null}
          {run ? list : null}
        </div>
        <div>{run ? <OpenPurse><RunSlip run={run} short /></OpenPurse> : <ShutPurse className="lock-art" />}</div>
      </section>

      <AddXlm lock={lock} reload={reload} />
      {!winners && lock.state.kind === "locked" ? <WriteWinners lock={lock} onList={showList} /> : null}
      <Judges lock={lock} winners={winners} seat={mine?.seat ?? null} />
      {winners && !run ? list : null}
      <Facts lock={lock} />
    </div>
  );
}

type Busy = null | "device" | "signing" | "paying" | "cheating";

export function Action({ lock, winners, run, mine, demoWaits, reload }: { lock: Lock; winners: NewEntry[] | null; run: Run | null; mine: { seat: number; credentialId: string } | null; demoWaits: boolean; reload: () => void }) {
  const [busy, setBusy] = useState<Busy>(null);
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null);
  const [cheat, setCheat] = useState<"idle" | "refused" | "paid">("idle");
  const [refusedRun, setRefusedRun] = useState<string | null>(null);

  if (lock.state.kind === "paid")
    return (
      <div className="stack">
        <Chip tone="ok"><strong>Paid{run?.receipts[0] ? ` on ${formatUtcDateTime(run.receipts[0].rate.observedAt)}` : ""}</strong></Chip>
        <div className="row"><Link to={receiptPath(lock.state.runId)} className="btn primary">Open the receipt</Link><CopyButton text={absoluteAppUrl(`/lock/${lock.id}`)} label="Copy link to this lock" /></div>
        <p className="small muted">{lock.held > 0n ? `${formatXlm(lock.held)} XLM wasn't needed. It can only go back to the sponsor.` : "What wasn't needed went back to the sponsor."}</p>
        {lock.held > 0n ? <GiveBack lock={lock} reload={reload} /> : null}
      </div>
    );
  if (lock.state.kind === "returned") return <Chip tone="muted">Returned to the sponsor</Chip>;
  if (!winners) return <Notice tone="accent" title="No winners yet">When the judges have decided, write the winners below and send the judges the link. If you are a judge, open the link the organizer sends you.</Notice>;

  const listHex = clasp.listHash(lock.id, winners);
  const signed = lock.votes.filter((v) => v.listHex === listHex);
  const enough = lock.agreedHex === listHex;
  const iSigned = mine !== null && signed.some((v) => v.judge === mine.seat);
  const right = listTotal(winners) === lock.promisedCents;

  const fail = (title: string, e: unknown) => setProblem({ title: e instanceof LockApiError && e.sent ? "Not confirmed yet" : title, text: e instanceof LockApiError ? e.message : "Try again." });

  async function signIt() {
    if (!mine || !winners) return;
    setProblem(null);
    setBusy("device");
    const turn = (lock.votes.find((v) => v.judge === mine.seat)?.turn ?? 0) + 1;
    try {
      const approval = await approve(clasp.challenge(lock.id, mine.seat, listHex, turn), mine.credentialId);
      if (!(await isBy(lock.judges[mine.seat].keyHex, approval))) {
        setProblem({ title: "Another passkey answered", text: "Choose the one you made for judging. Nothing was sent." });
        return setBusy(null);
      }
      setBusy("signing");
      await deliverSignature(lock.id, mine.seat, listHex, turn, approval);
    } catch (e) {
      if (e instanceof LockApiError) fail("Your signature didn't arrive", e);
      else setProblem({ title: "Not signed", text: "Your device didn't approve it. Nothing was sent." });
    }
    setBusy(null);
    reload();
  }

  async function pay() {
    if (!winners) return;
    setProblem(null);
    setRefusedRun(null);
    setBusy("paying");
    try {
      const { paid, runId } = await openLock(lock.id, winners);
      if (paid) void returnRest(lock.id).then(reload, () => undefined);
      else setRefusedRun(runId);
    } catch (e) {
      fail("Not paid", e);
    }
    setBusy(null);
    reload();
  }

  async function tryToCheat() {
    if (!winners) return;
    setProblem(null);
    setBusy("cheating");
    try {
      const changed = winners.map((w, i) => (i === 0 ? { ...w, destination: { kind: "wallet" as const, address: lock.sponsor } } : w));
      setCheat((await clasp.wouldOpen(lock.id, changed)) ? "paid" : "refused");
    } catch {
      setProblem({ title: "The network didn't answer", text: "So we can't show what the contract says to the changed list. Try again." });
    }
    setBusy(null);
  }

  return (
    <div className="panel"><div className="panel-body stack" aria-live="polite">
      <p className="row"><Chip tone={enough ? "ok" : "accent"}><strong>{enough ? "The judges agreed on these winners" : `${signed.length} of the ${lock.needed} signatures needed`}</strong></Chip></p>
      {!right ? (
        <Notice tone="bad" title="This list can't be paid">It adds up to {formatUsdCents(listTotal(winners))}, and the promise is {formatUsdCents(lock.promisedCents)}. The contract pays the whole promise or nothing.</Notice>
      ) : enough ? (
        <>
          <p>The judges have decided. <strong>Anyone can pay now, and the sponsor can't stop it.</strong></p>
          <div className="row">
            <button type="button" className="btn primary" onClick={() => void pay()} disabled={busy !== null}>{busy === "paying" ? "Paying on testnet…" : "Pay the winners"}</button>
            <button type="button" className="btn" onClick={() => void tryToCheat()} disabled={busy !== null}>{busy === "cheating" ? "Asking the contract…" : `Swap ${winners[0].label} for the sponsor, then pay`}</button>
          </div>
          {cheat === "refused" ? <Notice tone="ok" title="The contract refused. The purse stays shut">With {winners[0].label}'s {formatUsdCents(winners[0].usdCents)} going to the sponsor's own wallet it is another list, and no judge signed that one. This was a live simulation on testnet: nothing was sent.</Notice> : cheat === "paid" ? <Notice tone="bad" title="The contract would have paid it">That should never happen. Please tell us.</Notice> : null}
          <details>
            <summary>Or let an AI agent press Pay</summary>
            <div className="stack">
              <p>It can't change the winners or the amounts, because the judges signed them. Give it a changed list and the contract refuses. This page updates by itself when it has paid.</p>
              <div><CopyButton text={() => agentRequest(absoluteAppUrl("/api/mcp"), absoluteAppUrl(lockPath(lock.id, winners)))} label="Copy the request for your agent" /></div>
            </div>
          </details>
        </>
      ) : mine && !iSigned ? (
        <>
          <p><strong>Your turn.</strong> Read the winners below. Your signature stands behind exactly these names, amounts and addresses.</p>
          <div><button type="button" className="btn primary" onClick={() => void signIt()} disabled={busy !== null}>{busy === "device" ? "Your device is asking…" : busy === "signing" ? "Sending your signature…" : "Sign these winners"}</button></div>
          <p className="small muted">Your device asks for your fingerprint, face or screen lock. {lock.needed - signed.length === 1 ? "Yours is the last signature needed. After it, one judge can't take the decision back." : demoWaits ? "Ife is signing at the same time." : "Signing pays nobody by itself."}</p>
        </>
      ) : (
        <>
          <p>{iSigned ? "You signed. " : ""}{demoWaits ? "Ife, a demo judge, is signing now…" : `${pluralize(lock.needed - signed.length, "more judge")} must sign these winners before anybody is paid.`}</p>
          {demoWaits ? null : <div><CopyButton text={absoluteAppUrl(lockPath(lock.id, winners))} label="Copy the link for the other judges" /></div>}
        </>
      )}
      {refusedRun ? <Notice tone="warn" title="Refused, nobody paid">The price couldn't be trusted just now. The reason is on <Link to={receiptPath(refusedRun)}>record {refusedRun}</Link>. The money is still locked and the signatures still count, so anyone can try again.</Notice> : null}
      {problem ? <Notice tone="warn" title={problem.title}>{problem.text}</Notice> : null}
    </div></div>
  );
}

function Judges({ lock, winners, seat }: { lock: Lock; winners: NewEntry[] | null; seat: number | null }) {
  const listHex = winners ? clasp.listHash(lock.id, winners) : null;
  return (
    <section className="panel" aria-labelledby="judges-h">
      <div className="panel-head"><h2 id="judges-h">The judges</h2><p className="muted">Named by the sponsor when the money was locked. {lock.needed} of {lock.judges.length} must sign the same list.</p></div>
      <ul className="panel-body plain-list lock-judges">
        {lock.judges.map((j, i) => {
          const vote = lock.votes.find((v) => v.judge === i);
          return (
            <li key={j.keyHex}>
              <span><strong>{j.name}</strong>{i === seat && j.name !== "You" ? " (you)" : ""} <span className="small muted">passkey <span className="mono">{keyMark(j.keyHex)}</span></span></span>
              {vote ? <Chip tone={listHex === null ? "muted" : vote.listHex === listHex ? "ok" : "warn"}>{listHex === null ? "Signed a list" : vote.listHex === listHex ? "Signed" : "Signed another list"}, {formatUtcDateTime(vote.at)}</Chip> : <Chip tone="muted">{lock.agreedHex !== null ? "Wasn't needed" : lock.state.kind === "locked" ? "Not signed yet" : "Didn't sign"}</Chip>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A lock nobody opened in time, or XLM a payment left over. Anyone can press this: the money can only go to the sponsor. */
function GiveBack({ lock, reload }: { lock: Lock; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function send() {
    setBusy(true);
    setProblem(null);
    await returnRest(lock.id).catch((e: unknown) => setProblem(e instanceof LockApiError ? e.message : "Try again."));
    setBusy(false);
    reload();
  }
  return (
    <div className="stack">
      <div><button type="button" className="btn" onClick={() => void send()} disabled={busy}>{busy ? "Sending it back…" : "Send it back to the sponsor"}</button></div>
      {problem ? <p className="err" role="alert">{problem}</p> : null}
    </div>
  );
}

/** What a judge should know about an address before signing for it. */
function useAddressChecks(winners: NewEntry[], on: boolean): (CheckResult | null)[] {
  const [found, setFound] = useState<(CheckResult | null)[]>([]);
  useEffect(() => {
    if (!on) return;
    let here = true;
    void Promise.all(winners.map((w) => checkDestination({ destination: w.destination, label: w.label, deadline: 0 }))).then((r) => here && setFound(r));
    return () => {
      here = false;
    };
  }, [winners, on]);
  return found;
}

const addressOf = (w: NewEntry) => (w.destination.kind === "muxed" ? encodeMuxedAddress(w.destination.address, w.destination.id) : w.destination.kind === "wallet" ? w.destination.address : "");

function Winners({ winners, lock, paid, onOther }: { winners: NewEntry[]; lock: Lock; paid: boolean; onOther: (() => void) | null }) {
  const checks = useAddressChecks(winners, !paid);
  const twice = new Set(winners.map(addressOf).filter((a, i, all) => a !== "" && all.indexOf(a) !== i));
  return (
    <section className="panel" aria-labelledby="winners-h">
      <div className="panel-head">
        <h2 id="winners-h">{paid ? "The winners they signed" : "The winners to sign"}</h2>
        <p className="muted">{paid ? "Read from the contract." : "From the link you opened. If anything in it was changed, the judges' signatures don't fit it and the contract won't pay it."}</p>
      </div>
      <div className="panel-body table-wrap">
        <table className="cards-narrow" aria-label="Winners">
          <thead><tr><th scope="col">Winner</th><th scope="col" className="num">USD</th><th scope="col">Where it goes</th></tr></thead>
          <tbody>
            {winners.map((w, i) => (
              <tr key={i}>
                <td data-label="Winner" className="lead-cell">{w.label}</td>
                <td data-label="USD" className="num usd">{formatUsdCents(w.usdCents)}</td>
                <td data-label="Where it goes">
                  {/* A judge signs for the whole address, so before that nothing of it is left out. */}
                  {w.destination.kind === "claim" ? "claim link" : paid ? (w.destination.kind === "wallet" ? <AccountLink address={w.destination.address} /> : <span className="mono nowrap">{shortAddress(addressOf(w))}</span>) : <span className="mono whole">{addressOf(w)}</span>}
                  {!paid && twice.has(addressOf(w)) ? <span className="caution block small">Another winner has the same address</span> : null}
                  {checks[i] && checks[i]!.status !== "ready" && checks[i]!.status !== "checking" ? <span className="err block small">{(checks[i] as { detail?: string }).detail ?? "This address may not be able to receive the prize"}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th scope="row">Total</th><td className="num">{formatUsdCents(listTotal(winners))}</td><td /></tr></tfoot>
        </table>
      </div>
      <p className="panel-body small muted">This list's name in the contract: <span className="mono">{clasp.listHash(lock.id, winners).slice(0, 16)}…</span>{onOther ? <> <button type="button" className="btn link" onClick={onOther}>Write another list</button></> : null}</p>
    </section>
  );
}

function Facts({ lock }: { lock: Lock }) {
  const { load } = useRate(60_000);
  const quote = load.state === "ready" ? load.data : null;
  const covers = quote?.status === "fresh" && lock.held > 0n ? (lock.held * 100n) / quoteStroops(lock.promisedCents, quote.proof.medianPrice) : null;
  return (
    <section className="panel" aria-labelledby="facts-h">
      <div className="panel-head"><h2 id="facts-h">The lock</h2></div>
      <dl className="panel-body facts-grid">
        <div><dt>Locked</dt><dd>{formatUtcDateTime(lock.lockedAt)} by <AccountLink address={lock.sponsor} /></dd></div>
        <div><dt>In it now</dt><dd>{formatXlmRounded(lock.held)} XLM{lock.state.kind === "locked" ? covers !== null ? `, ${covers}% of the promise at the rate right now` : "" : ""}</dd></div>
        {lock.state.kind === "locked" ? <div><dt>When the sponsor can take it back</dt><dd>After {formatUtcDateTime(freeAfter(lock))}, if nobody was paid.{freeAfter(lock) === lock.decideBy ? " A week later if the judges have agreed by then." : ""}</dd></div> : null}
        <div><dt>Contract</dt><dd><ContractLink id={deployment.clasp.contractId} />. It has no admin.</dd></div>
      </dl>
      <p className="panel-body rule small muted">Test money on Stellar testnet. It proves the money was there, who signed and that only their list was paid. It can't prove the judging was fair, or who holds a passkey.</p>
    </section>
  );
}
