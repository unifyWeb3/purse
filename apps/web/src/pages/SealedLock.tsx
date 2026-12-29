import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { coverFor, sealSheet, sheetChallenge } from "@purse/client/ballot";
import { encodeMuxedAddress } from "@purse/client";
import { sealedFreeAfter, type Ballot, type Lock } from "@purse/client/clasp";
import { bytesToHex, hexToBytes } from "@purse/client/encoding";
import { AddXlm } from "../components/AddXlm";
import { OtherJudge } from "../components/OtherJudge";
import { OpenPurse, ShutPurse } from "../components/Purse";
import { RunSlip } from "../components/RunSlip";
import { SealedInk } from "../components/SealedInk";
import { AccountLink, Chip, ContractLink, CopyButton, Notice, useTitle } from "../components/ui";
import { SCORED } from "../components/lockHow";
import { PageHead } from "../components/PageHead";
import { deployment } from "../deployment";
import { useRun } from "../hooks/data";
import { clasp } from "../hooks/useLock";
import { keepSheet, mayTakeOut, secretFor, type BallotSecret, type KeptSheet } from "../lib/ballotSecrets";
import { wasChecked } from "../lib/checkedJudges";
import { absoluteAppUrl } from "../lib/claimLinks";
import { focusTitleIfLost } from "../lib/focus";
import { receiptPath } from "../lib/explorer";
import { formatUsdCents, formatUtcDate, formatUtcDateTime, formatXlmRounded, pluralize, shortAddress } from "../lib/format";
import { approve, isBy, judgesOnThisDevice } from "../lib/judge";
import { keyMark } from "../lib/judgeCode";
import { askDemoJudgeToScore, countSheets, deliverCover, deliverSheet, LockApiError, returnRest } from "../lib/lockApi";
import { JURY_DEMO_ENTRIES, JURY_DEMO_NAME, VISITOR } from "../lib/lockDemo";
import { checkDestination } from "../lib/readiness";
import { missingJudges, ranking, sealedPhase, sealOf, silentJudges, weekIsOver } from "../lib/sealedView";

const listOf = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const nowSeconds = () => Date.now() / 1000;
/** Seconds after the deadline before a device takes anyone out: by then every sheet that made it is on record. */
const SETTLE = 120;
const SOON = "This takes about two minutes after the deadline, until it is certain that nobody else has scored.";

interface Mine {
  seat: number;
  credentialId: string | undefined;
  secret: BallotSecret | null;
}

/** Every judge's sealed sheet as the chain has it. A sheet never changes, so each is read once. */
function useSheets(lock: Lock, ballot: Ballot): (string | null)[] {
  const [sheets, setSheets] = useState<Record<number, string>>({});
  const cast = ballot.cast.map(Number).join("");
  useEffect(() => {
    let here = true;
    [...cast].forEach((c, i) => {
      if (c === "1") void clasp.getSheet(lock.id, i).then((s) => here && s && setSheets((all) => ({ ...all, [i]: s })), () => undefined);
    });
    return () => {
      here = false;
    };
  }, [lock.id, cast]);
  return ballot.cast.map((_, i) => sheets[i] ?? null);
}

function useTotals(lock: Lock, on: boolean): number[] | null {
  const [totals, setTotals] = useState<number[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let here = true;
    clasp.totals(lock.id).then((t) => here && setTotals(t), () => undefined);
    return () => {
      here = false;
    };
  }, [lock.id, on]);
  return totals;
}

export default function SealedLock({ lock, ballot, reload }: { lock: Lock; ballot: Ballot; reload: () => void }) {
  useTitle(`Lock ${lock.id}: ${lock.name}`);
  const phase = sealedPhase(lock, ballot, nowSeconds());
  const { load } = useRun(lock.state.kind === "paid" ? lock.state.runId : null);
  const run = lock.state.kind === "paid" && load.state === "ready" ? load.data : null;
  const demo = lock.name === JURY_DEMO_NAME;
  const sheets = useSheets(lock, ballot);
  const totals = useTotals(lock, phase === "paid");

  const [kept, setKept] = useState(0);
  const mine = useMemo<Mine | null>(() => {
    const here = judgesOnThisDevice();
    const seat = lock.judges.findIndex((j, i) => secretFor(ballot.keysHex[i]) !== null || here.some((k) => k.keyHex === j.keyHex));
    if (seat < 0) return null;
    return { seat, credentialId: here.find((k) => k.keyHex === lock.judges[seat].keyHex)?.credentialId, secret: secretFor(ballot.keysHex[seat]) };
    // `kept` counts what this page wrote to the device.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lock.judges, ballot.keysHex, kept]);

  // The two demo judges score by themselves, one after the other, while the visitor is still thinking.
  const asked = useRef(new Set<number>());
  const next = demo && phase === "scoring" ? ballot.cast.findIndex((c, i) => !c && i !== VISITOR) : -1;
  useEffect(() => {
    if (next < 0 || asked.current.has(next)) return;
    asked.current.add(next);
    askDemoJudgeToScore(lock.id, next).then(reload, reload);
  }, [next, lock.id, reload]);

  const usd = formatUsdCents(lock.promisedCents);
  return (
    <div className="stack-lg">
      <PageHead
        over={lock.name}
        how={SCORED}
        title={phase === "paid" ? `${usd} paid to the highest totals` : phase === "returned" ? "Nobody was paid, so it went back" : phase === "ready" ? "Every score is in, and still sealed" : `${usd} waits for the judges' secret scores`}
        line={phase === "paid"
              ? "The contract added the sealed sheets up without opening any. The totals are public. How each judge scored is not."
              : phase === "returned"
                ? `The judges had until ${formatUtcDate(lock.decideBy)}.`
                : `${pluralize(lock.judges.length, "judge")} score ${pluralize(ballot.entries.length, "entry", "entries")}. The contract adds the sealed sheets up without opening any, and pays the highest totals.`}
      />
      <section className="lock-top">
        <div className="stack">
          <Action lock={lock} ballot={ballot} phase={phase} mine={mine} demo={demo} sheets={sheets} onKept={() => setKept((n) => n + 1)} reload={reload} />
          {phase === "paid" ? <Result ballot={ballot} totals={totals} judges={lock.judges.length} run={run} demo={demo} /> : null}
        </div>
        <div>{run ? <OpenPurse><RunSlip run={run} short /></OpenPurse> : <ShutPurse className="lock-art" />}</div>
      </section>

      <AddXlm lock={lock} reload={reload} />
      <Judges lock={lock} ballot={ballot} seat={mine?.seat ?? null} sheets={sheets} />
      {phase === "paid" ? null : <Entries ballot={ballot} demo={demo} />}
      <Facts lock={lock} ballot={ballot} />
    </div>
  );
}

function Action({ lock, ballot, phase, mine, demo, sheets, onKept, reload }: { lock: Lock; ballot: Ballot; phase: ReturnType<typeof sealedPhase>; mine: Mine | null; demo: boolean; sheets: (string | null)[]; onKept: () => void; reload: () => void }) {
  const [busy, setBusy] = useState<null | "count" | "back" | "cover">(null);
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null);
  const [refusedRun, setRefusedRun] = useState<string | null>(null);
  const missing = missingJudges(ballot);
  const names = missing.map((i) => lock.judges[i].name);
  const fail = (title: string, e: unknown) => setProblem({ title: e instanceof LockApiError && e.sent ? "Not confirmed yet" : title, text: e instanceof LockApiError ? e.message : "Try again." });

  async function run(what: "count" | "back" | "cover", work: () => Promise<unknown>, title: string) {
    setProblem(null);
    setBusy(what);
    await work().catch((e: unknown) => fail(title, e));
    setBusy(null);
    focusTitleIfLost();
    reload();
  }
  const count = () =>
    run("count", async () => {
      setRefusedRun(null);
      const r = await countSheets(lock.id);
      if (r.paid) void returnRest(lock.id).then(reload, () => undefined);
      else setRefusedRun(r.runId);
    }, "Not paid");
  const back = () => run("back", () => returnRest(lock.id), "Not sent back");

  const marks = lock.judges.map((j, i) => keyMark({ keyHex: j.keyHex, keysHex: ballot.keysHex[i] }));
  // Once the missing judges are out, only the others who scored stand between the sponsor and these scores.
  const others = mine ? ballot.cast.flatMap((c, i) => (c && i !== mine.seat ? [i] : [])) : [];
  const [, setChecked] = useState(0);
  const relied = demo || others.some((i) => wasChecked(marks[i]));
  const mustCover = phase === "covering" && mine !== null && mine.secret !== null && ballot.cast[mine.seat] && !ballot.covered[mine.seat];
  // By the network's clock, asked again with every look at the lock.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!mustCover || settled) return;
    let here = true;
    clasp.ledgerTime().then((at) => here && at > lock.decideBy + SETTLE && setSettled(true), () => undefined);
    return () => {
      here = false;
    };
  }, [mustCover, settled, lock]);
  const cover = () =>
    run("cover", async () => {
      // Read again, now that nobody can score any more. Two covers for different judges would open a sheet.
      const last = await clasp.getBallot(lock.id);
      if (!last || last.covered[mine!.seat]) return;
      const out = missingJudges(last);
      if (!mayTakeOut(ballot.keysHex[mine!.seat], out)) throw new LockApiError("This device already took other judges out of your sheet. Doing it for different ones as well would open your scores, so nothing was sent.", "other_cover", false);
      await deliverCover(lock.id, mine!.seat, coverFor(clasp.seat(lock.id, mine!.seat, last), mine!.secret!.secretHex, out));
    }, "Not sent");
  const covering = useRef(false);
  useEffect(() => {
    if (!mustCover || !settled || !relied || covering.current) return;
    covering.current = true;
    void cover();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mustCover, settled, relied]);

  const notices = (
    <>
      {refusedRun ? <Notice tone="warn" title="Refused, nobody paid">The price couldn't be trusted just now. The reason is on <Link to={receiptPath(refusedRun)}>record {refusedRun}</Link>. The money is still locked and the scores still count, so anyone can try again.</Notice> : null}
      {problem ? <Notice tone="warn" title={problem.title}>{problem.text}</Notice> : null}
    </>
  );

  const late = weekIsOver(lock, ballot, nowSeconds());
  const lateBack = late ? (
    <Notice tone="warn" title="The winners' week is over" action={<button type="button" className="btn" onClick={() => void back()} disabled={busy !== null}>{busy === "back" ? "Sending it back…" : "Send it back to the sponsor"}</button>}>They can still be paid, but the money can now be sent back as well. Whichever comes first is what happens.</Notice>
  ) : null;

  if (lock.state.kind === "paid")
    return (
      <div className="stack">
        <div className="row"><Link to={receiptPath(lock.state.runId)} className="btn primary">Open the receipt</Link><CopyButton text={absoluteAppUrl(`/lock/${lock.id}`)} label="Copy link to this page" /></div>
        {lock.held > 0n && demo ? <p className="small muted">What wasn't needed is on its way back to the sponsor.</p> : lock.held > 0n ? <div><button type="button" className="btn" onClick={() => void back()} disabled={busy !== null}>{busy === "back" ? "Sending it back…" : `Send ${formatXlmRounded(lock.held)} XLM that wasn't needed back to the sponsor`}</button></div> : <p className="small muted">What wasn't needed went back to the sponsor.</p>}
        {notices}
      </div>
    );
  if (phase === "returned") return <Chip tone="muted">Returned to the sponsor</Chip>;
  if (phase === "failed")
    return (
      <div className="stack">
        <Notice tone="warn" title="The judging didn't finish in time">Fewer than {lock.needed} judges scored, so nothing can be counted. The money can go back to the sponsor, and nowhere else.</Notice>
        <div><button type="button" className="btn primary" onClick={() => void back()} disabled={busy !== null}>{busy === "back" ? "Sending it back…" : "Send it back to the sponsor"}</button></div>
        {notices}
      </div>
    );
  if (phase === "ready")
    return (
      <div className="panel"><div className="panel-body stack" aria-live="polite">
        {/* Whoever scores last lands here at once, and still has to see what became of their scores. */}
        {mine && ballot.cast[mine.seat] ? <YourSheet lock={lock} ballot={ballot} mine={mine} demo={demo} sheet={sheets[mine.seat]} /> : null}
        <p><Chip tone="ok"><strong>{ballot.cast.filter(Boolean).length} of {lock.judges.length} sheets are in</strong></Chip></p>
        <p>Anyone can start the count. There is nothing to choose: <strong>the contract adds the sheets up and pays.</strong></p>
        <div><button type="button" className="btn primary" onClick={() => void count()} disabled={busy !== null}>{busy === "count" ? "Counting on testnet…" : "Count and pay"}</button></div>
        <Unpayable ballot={ballot} />
        {lateBack}
        {missing.length > 0 ? <p className="small muted">{listOf(names)} never scored and {names.length > 1 ? "don't" : "doesn't"} count.</p> : null}
        {notices}
      </div></div>
    );
  if (phase === "covering") {
    const silent = silentJudges(ballot).map((i) => lock.judges[i].name);
    return (
      <div className="panel"><div className="panel-body stack" aria-live="polite">
        <p><Chip tone="accent"><strong>{listOf(names)} never scored</strong></Chip></p>
        <p>The count can go on without {names.length > 1 ? "them" : "that judge"}. Everyone who did score has to open this page once, on the device they scored with. It takes {names.length > 1 ? "the missing judges" : "the missing judge"} out of their sealed sheet and says nothing about their scores.</p>
        {busy === "cover" ? <p>Your device is doing it now…</p>
          : mustCover && !relied ? (
            <>
              <p>After that, only {listOf(others.map((i) => lock.judges[i].name))} {others.length > 1 ? "stand" : "stands"} between the sponsor and your scores.</p>
              <OtherJudge label={others.length > 1 ? "So check that one of them is real" : "So check that this judge is real"} names={lock.judges.map((j) => j.name)} marks={marks} seat={mine.seat} among={others} onChecked={() => setChecked((n) => n + 1)} />
              <div><button type="button" className="btn primary" onClick={() => void cover()} disabled={!settled} aria-describedby="settle-note">Go on without {listOf(names)}</button></div>
              {settled ? null : <p id="settle-note" className="hint">{SOON}</p>}
            </>
          ) : mustCover && !settled ? <p>{SOON}</p> : mustCover ? <div><button type="button" className="btn primary" onClick={() => void cover()}>Take {listOf(names)} out of my sheet</button></div> : null}
        <p className="small muted">Still needed: {listOf(silent)}. {late ? "" : `If ${silent.length > 1 ? "one of them" : silent[0]} never does it, nobody can be paid, and after ${formatUtcDate(sealedFreeAfter(lock, ballot))} the money can be sent back to the sponsor.`}</p>
        {lateBack}
        <div><CopyButton text={absoluteAppUrl(`/lock/${lock.id}`)} label="Copy the link for the judges" /></div>
        {notices}
      </div></div>
    );
  }
  if (mine && !ballot.cast[mine.seat])
    return mine.secret && mine.credentialId !== undefined ? (
      <ScoreForm lock={lock} ballot={ballot} mine={{ ...mine, secret: mine.secret }} demo={demo} onKept={onKept} reload={reload} />
    ) : (
      <Notice tone="warn" title="This isn't the device you made your code on">The secret that seals your scores is only there, in that browser. Open this page on it before {formatUtcDateTime(lock.decideBy)}. Without your sheet the others can go on, if enough of them scored and each one finishes.</Notice>
    );
  return (
    <div className="panel"><div className="panel-body stack" aria-live="polite">
      {!mine && !demo && judgesOnThisDevice().length > 0 ? <Notice tone="warn" title="You judge on this device, but have no seat here">If you were asked to judge this, tell the other judges before they score. Somebody else&rsquo;s keys may stand in your place.</Notice> : null}
      {mine ? <YourSheet lock={lock} ballot={ballot} mine={mine} demo={demo} sheet={sheets[mine.seat]} /> : null}
      <p><Chip tone="accent"><strong>{ballot.cast.filter(Boolean).length} of {lock.judges.length} sheets are in</strong></Chip></p>
      <p>{demo ? `${listOf(names)} ${names.length > 1 ? "are" : "is"} scoring now…` : `Waiting for ${listOf(names)}, until ${formatUtcDateTime(lock.decideBy)}.`}</p>
      {demo ? null : <div><CopyButton text={absoluteAppUrl(`/lock/${lock.id}`)} label="Copy the link for the judges" /></div>}
      {notices}
    </div></div>
  );
}

/** All winners are paid together, so one account that is gone would hold everybody up. Anyone can open it again. */
function Unpayable({ ballot }: { ballot: Ballot }) {
  const [gone, setGone] = useState<string[]>([]);
  useEffect(() => {
    let here = true;
    void Promise.all(ballot.entries.map((e) => checkDestination({ destination: e.destination, label: e.label, deadline: 0 }).then((r) => (r.status === "blocked" && r.code === "account_not_found" ? e.label : null), () => null))).then((r) => here && setGone(r.filter((l) => l !== null)));
    return () => {
      here = false;
    };
  }, [ballot.entries]);
  return gone.length > 0 ? <Notice tone="warn" title={`${listOf(gone)} can't receive money right now`}>That account doesn't exist on testnet. If it is among the winners, nobody is paid until somebody opens it by sending it 1 XLM. The scores and the money stay as they are.</Notice> : null;
}

const aboutOf = (demo: boolean, label: string) => (demo ? JURY_DEMO_ENTRIES.find((e) => e.label === label)?.about : undefined);

function ScoreForm({ lock, ballot, mine, demo, onKept, reload }: { lock: Lock; ballot: Ballot; mine: Mine & { secret: BallotSecret }; demo: boolean; onKept: () => void; reload: () => void }) {
  const kept = mine.secret.sheet;
  const again = kept?.lockId === lock.id.toString() ? kept : null;
  const [scores, setScores] = useState<(number | null)[]>(() => again?.scores ?? ballot.entries.map(() => null));
  const [busy, setBusy] = useState<null | "sealing" | "device" | "sending">(null);
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null);
  const left = scores.filter((s) => s === null).length;

  async function send() {
    if (left > 0) return;
    setProblem(null);
    setBusy("sealing");
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    try {
      const seat = clasp.seat(lock.id, mine.seat, ballot);
      // Kept first. Whatever happens to it on the way, only this sheet is ever sent, from any tab.
      let first = again ?? secretFor(mine.secret.keysHex)?.sheet;
      if (!first) {
        const made: KeptSheet = { lockId: lock.id.toString(), sheetHex: bytesToHex(sealSheet(seat, mine.secret.secretHex, scores as number[])), scores: scores as number[] };
        try {
          first = keepSheet(mine.secret.keysHex, made);
        } catch {
          setProblem({ title: "Not sealed, and nothing was sent", text: "This browser couldn't store your sealed sheet, and without that a lost answer could cost you your seat. Free some space, or leave the private window, and try again." });
          return setBusy(null);
        }
      }
      onKept();
      if (!again && first.scores.join() !== scores.join()) {
        setScores(first.scores);
        setProblem({ title: "You had already sealed other scores", text: "Probably in another tab. A judge seals once, so those are shown now, and only they can be sent." });
        return setBusy(null);
      }
      const sheet = hexToBytes(first.sheetHex);
      setBusy("device");
      const approval = await approve(sheetChallenge(seat, sheet), mine.credentialId);
      if (!(await isBy(lock.judges[mine.seat].keyHex, approval))) setProblem({ title: "Another passkey answered", text: "Choose the one you made for judging. Nothing was sent." });
      else {
        setBusy("sending");
        await deliverSheet(lock.id, mine.seat, sheet, approval);
      }
    } catch (e) {
      if (e instanceof LockApiError) setProblem({ title: e.sent ? "Not confirmed yet" : "Your sheet didn't arrive", text: e.message });
      else setProblem({ title: "Not sent", text: "Your device didn't approve it, so nothing was sent. Your sealed sheet is kept here. Press the button again." });
    }
    setBusy(null);
    focusTitleIfLost();
    reload();
  }

  return (
    <div className="panel"><div className="panel-body stack">
      <h2 className="h3">Your scores, {lock.judges[mine.seat].name === "You" ? "third judge" : lock.judges[mine.seat].name}</h2>
      <ul className="plain-list score-list">
        {ballot.entries.map((entry, e) => (
          <li key={entry.label}>
            <label htmlFor={`score-${e}`}><strong>{entry.label}</strong>{aboutOf(demo, entry.label) ? <span className="small muted block">{aboutOf(demo, entry.label)}</span> : null}</label>
            <output htmlFor={`score-${e}`} className="score-figure">{scores[e] ?? "–"}<span className="small muted"> of {ballot.top}</span></output>
            <input id={`score-${e}`} type="range" min={0} max={ballot.top} step={1} value={scores[e] ?? 0} disabled={busy !== null || again !== null} aria-valuetext={scores[e] === null ? "not scored yet" : `${scores[e]} of ${ballot.top}`}
              onChange={(ev) => setScores((all) => all.map((s, i) => (i === e ? Number(ev.target.value) : s)))}
              onPointerDown={() => setScores((all) => all.map((s, i) => (i === e ? (s ?? 0) : s)))}
              onKeyDown={(ev) => { if (["Enter", " ", "Home", "ArrowLeft", "ArrowDown"].includes(ev.key)) setScores((all) => all.map((s, i) => (i === e ? (s ?? 0) : s))); }} />
          </li>
        ))}
      </ul>
      {demo || again ? null : <OtherJudge label="First, check that another judge is real" names={lock.judges.map((j) => j.name)} marks={lock.judges.map((j, i) => keyMark({ keyHex: j.keyHex, keysHex: ballot.keysHex[i] }))} seat={mine.seat} />}
      <div className="row">
        <button type="button" className="btn primary" onClick={() => void send()} disabled={busy !== null || left > 0}>{busy === "sealing" ? "Sealing on your device…" : busy === "device" ? "Your device is asking…" : busy === "sending" ? "The contract is checking the seal…" : again ? "Send my sealed scores again" : "Seal my scores"}</button>
        {left > 0 ? <p className="small muted">{left === ballot.entries.length ? "Move each slider first." : `${pluralize(left, "entry", "entries")} still without a score.`}</p> : null}
      </div>
      <p className="small muted">They are sealed on this device before anything is sent. After that nobody can change them, not even you.{again ? " These are the scores you sealed." : ""}</p>
      {problem ? <Notice tone="warn" title={problem.title}>{problem.text}</Notice> : null}
    </div></div>
  );
}

/** What only this device knows, beside what everybody can see. */
function YourSheet({ lock, ballot, mine, demo, sheet }: { lock: Lock; ballot: Ballot; mine: Mine; demo: boolean; sheet: string | null }) {
  const own = mine.secret?.sheet?.lockId === lock.id.toString() ? mine.secret.sheet : null;
  if (!sheet) return <p>Your sheet is in. Reading it back from the chain…</p>;
  return (
    <>
      <h2 className="h3">Sealed. This is all anybody can see</h2>
      {demo ? null : <p className="small">Another judge may ask for your mark: <span className="mono">{keyMark({ keyHex: lock.judges[mine.seat].keyHex, keysHex: ballot.keysHex[mine.seat] })}</span></p>}
      {own ? <p className="small muted">Your own numbers are kept on this device and nowhere else.{demo || lock.state.kind !== "locked" ? "" : " Keep this browser and its data until the winners are paid: if a judge never scores, it has to help once more."}</p> : null}
      <ul className="plain-list sealed-list">
        {ballot.entries.map((entry, e) => (
          <li key={entry.label}>
            <span><strong>{entry.label}</strong>{own ? <span className="small muted block">You gave {own.scores[e]}</span> : null}</span>
            <span><SealedInk hex={sealOf(sheet, e)} label={`Your sealed score for ${entry.label}`} /><span className="mono small muted block nowrap">{sealOf(sheet, e).slice(0, 12)}…</span></span>
          </li>
        ))}
      </ul>
      {demo ? <p className="small muted">In this demo the other two judges are ours, so from the totals we could work your scores out. When at least one other judge who scored is real and keeps their scores to themselves, nobody can.</p> : null}
    </>
  );
}

function Result({ ballot, totals, judges, run, demo }: { ballot: Ballot; totals: number[] | null; judges: number; run: Parameters<typeof ranking>[2]; demo: boolean }) {
  const labels = ballot.entries.map((e) => e.label);
  const most = ballot.cast.filter(Boolean).length * ballot.top;
  return (
    <section className="panel" aria-labelledby="result-h">
      <div className="panel-head">
        <h2 id="result-h">The result</h2>
        <p className="muted">Each total is the sum of {ballot.cast.filter(Boolean).length === judges ? `all ${judges}` : ballot.cast.filter(Boolean).length} sealed scores, worked out by the contract. {demo ? "Two of the judges here are ours, so from the totals we could work out the third." : "It would take all the other judges who scored, together, to work out how one of them did."}</p>
      </div>
      {totals && run ? (
        <div className="panel-body table-wrap">
          <table className="cards-narrow" aria-label="The result">
            <thead><tr><th scope="col">Entry</th><th scope="col" className="num">Prize</th><th scope="col" className="num">Total</th><th scope="col">Place</th></tr></thead>
            <tbody>
              {ranking(totals, ballot.entries, run).map((p) => (
                <tr key={p.entry}>
                  <td data-label="Entry" className="lead-cell">{labels[p.entry]}</td>
                  <td data-label="Prize" className="num usd">{p.cents > 0n ? formatUsdCents(p.cents) : "no prize"}</td>
                  <td data-label="Total" className="num">{p.total} of {most}</td>
                  <td data-label="Place">{p.place}{p.shared ? ", shared" : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="panel-body muted">Reading the totals from the contract…</p>}
    </section>
  );
}

function Judges({ lock, ballot, seat, sheets }: { lock: Lock; ballot: Ballot; seat: number | null; sheets: (string | null)[] }) {
  const over = lock.state.kind !== "locked" || nowSeconds() > lock.decideBy;
  return (
    <section className="panel" aria-labelledby="judges-h">
      <div className="panel-head"><h2 id="judges-h">The judges</h2><p className="muted">Named by the sponsor when the money was locked. {ballot.cast.every(Boolean) ? "All of them scored." : lock.needed < lock.judges.length ? `If somebody never scores, ${lock.needed} sheets are enough.` : "All of them have to score."}</p></div>
      <ul className="panel-body plain-list lock-judges">
        {lock.judges.map((j, i) => (
          <li key={j.keyHex}>
            <span><strong>{j.name}</strong>{i === seat && j.name !== "You" ? " (you)" : ""}</span>
            {ballot.cast[i] ? (
              <span className="row sealed-row">{sheets[i] ? <SealedInk hex={sealOf(sheets[i]!, 0)} label={`${j.name}'s first sealed score`} /> : null}<Chip tone="ok">Scored, sealed</Chip></span>
            ) : <Chip tone="muted">{over ? "Never scored" : "Not scored yet"}</Chip>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Entries({ ballot, demo }: { ballot: Ballot; demo: boolean }) {
  const ordinal = ["First", "Second", "Third"];
  return (
    <section className="panel" aria-labelledby="entries-h">
      <div className="panel-head"><h2 id="entries-h">Who can win</h2><p className="muted">Fixed when the money was locked, before anyone scored. {ballot.prizes.map((p, i) => `${ordinal[i] ?? `Place ${i + 1}`}: ${formatUsdCents(p)}`).join(". ")}. Equal totals share.</p></div>
      <div className="panel-body table-wrap">
        <table className="cards-narrow" aria-label="Entries">
          <thead><tr><th scope="col">Entry</th><th scope="col">Where a prize would go</th></tr></thead>
          <tbody>
            {ballot.entries.map((e) => (
              <tr key={e.label}>
                <td data-label="Entry" className="lead-cell">{e.label}{aboutOf(demo, e.label) ? <span className="small muted block">{aboutOf(demo, e.label)}</span> : null}</td>
                <td data-label="Where a prize would go">{e.destination.kind === "wallet" ? <AccountLink address={e.destination.address} /> : e.destination.kind === "muxed" ? <span className="mono nowrap">{shortAddress(encodeMuxedAddress(e.destination.address, e.destination.id))}</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Facts({ lock, ballot }: { lock: Lock; ballot: Ballot }) {
  return (
    <section className="panel" aria-labelledby="facts-h">
      <div className="panel-head"><h2 id="facts-h">The lock</h2></div>
      <dl className="panel-body facts-grid">
        <div><dt>Locked</dt><dd>{formatUtcDateTime(lock.lockedAt)} by <AccountLink address={lock.sponsor} /></dd></div>
        <div><dt>In it now</dt><dd>{formatXlmRounded(lock.held)} XLM</dd></div>
        {lock.state.kind === "locked" ? <div><dt>When the sponsor can take it back</dt><dd>After {formatUtcDateTime(sealedFreeAfter(lock, ballot))}, if nobody was paid.{sealedFreeAfter(lock, ballot) === lock.decideBy ? ` A week later once ${lock.needed} judges have scored.` : ""}</dd></div> : null}
        <div><dt>Contract</dt><dd><ContractLink id={deployment.clasp.contractId} />. It has no admin.</dd></div>
      </dl>
      <p className="panel-body rule small muted">Test money on Stellar testnet. It proves that the money was there and that the winners are what the judges' scores add up to. It can't prove the judging was wise, that the judges didn't talk to each other, or that they are real people: the sponsor named them, and all the others who scored could work out one judge's scores together. The judge who scores last could work out what the others gave together. No outside audit.</p>
    </section>
  );
}
