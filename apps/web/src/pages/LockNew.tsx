import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ClaspClient } from "@purse/client/clasp";
import { CopyButton, Notice, Settle, TxLink, useTitle } from "../components/ui";
import { GetTestXlm } from "../components/GetTestXlm";
import { EntryListField } from "../components/EntryList";
import { destinationKey, useAddressChecks } from "../components/WriteWinners";
import { PageHead } from "../components/PageHead";
import { NotLive } from "../components/Layout";
import { isDeploymentReady } from "../deployment";
import { useRate } from "../hooks/data";
import { useWallet } from "../hooks/useWallet";
import { useWalletFunds } from "../hooks/useWalletFunds";
import { absoluteAppUrl } from "../lib/claimLinks";
import { formatUsdCents, formatUtcDeadline, formatXlmRounded, parseUsdToCents, pluralize, shortAddress } from "../lib/format";
import { keyMark, type JudgeIdentity } from "../lib/judgeCode";
import {
  DEFAULT_DAYS, LONGEST_DAYS, MAX_EVENT_NAME_BYTES, MAX_JUDGES, decideByFor, eventNameProblem, forgetLock, lockBlocker, lockEnd, lockProblem, lockStroops, neededSignatures, parseDays, pendingLock, readJudgeLines, rememberLock, sendUnlessPending,
  type JudgeLineProblem,
} from "../lib/lockForm";
import { rememberLock as rememberMyLock } from "../lib/localLocks";
import type { SignedTx } from "../lib/pending";
import { TOP_SCORE, fewestSheets, parseEntryList, parsePrizes, sealedBlocker, sealedLockProblem } from "../lib/sealedForm";
import { settle } from "../lib/settle";
import { createWalletSigner } from "../lib/wallet";

/** Behind the button at the top. */
const HOW_IT_WORKS = {
  steps: [
    { title: "Each judge sends you a code", text: <>They make it at <Link to="/judge">Judge</Link>. It holds public keys only, so a chat is fine.</> },
    { title: "You lock the prizes", text: "Your wallet signs once. The amount is what the prizes are worth now, plus a 20% cushion." },
    { title: "The judges decide", text: "They score every entry in secret and the highest totals win, or enough of them sign the same list of winners." },
    { title: "Anyone presses pay", text: "What isn't needed comes back to your wallet. If the judges don't decide in time, all of it does." },
  ],
  note: "Tested with Varial (formerly Freighter) and Albedo, set to Testnet. Hana and Rabet are offered too.",
};

/** "secret": the judges seal scores and the contract adds them up. "list": they sign the winners. */
type Mode = "secret" | "list";

export default function LockNewPage({ initialMode = "secret" }: { initialMode?: Mode }) {
  useTitle("Lock prizes for your event");
  const navigate = useNavigate();
  const wallet = useWallet();
  const rate = useRate();
  const { funds, refresh: refreshFunds } = useWalletFunds(wallet.address);

  const [mode, setMode] = useState<Mode>(initialMode);
  const secret = mode === "secret";
  const [entriesText, setEntriesText] = useState("");
  const [prizesText, setPrizesText] = useState("");
  const [sheetChoice, setSheetChoice] = useState<number | null>(null);
  const [again, setAgain] = useState(0);
  const [name, setName] = useState("");
  const [usd, setUsd] = useState("");
  const [judges, setJudges] = useState<JudgeIdentity[]>([]);
  const [pasted, setPasted] = useState("");
  const [lineProblems, setLineProblems] = useState<JudgeLineProblem[]>([]);
  const [added, setAdded] = useState<string | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [daysText, setDaysText] = useState(String(DEFAULT_DAYS));
  const [showAll, setShowAll] = useState(false);
  const [working, setWorking] = useState(false);
  const [signed, setSigned] = useState(false);
  // A lock the wallet signed and nobody has said how it ended. It may still go through.
  const [unknown, setUnknown] = useState(false);
  // The transaction of a lock that went through without saying its number.
  const [maybeLocked, setMaybeLocked] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ message: string; topUp?: boolean } | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);

  const nameProblem = eventNameProblem(name);
  const amount = parseUsdToCents(usd);
  const days = parseDays(daysText);
  const entries = parseEntryList(entriesText);
  const prizes = parsePrizes(prizesText, entries.ok ? entries.entries.length : null);
  const checks = useAddressChecks(secret && entries.ok ? entries.entries.map((e) => ({ ...e, usdCents: 1n })) : [], again);
  const results = entries.ok ? entries.entries.map((e) => checks[destinationKey({ ...e, usdCents: 1n })]) : [];
  const addresses = results.some((r) => !r || r.status === "checking") ? "checking" : results.every((r) => r?.status === "ready") ? "ready" : "blocked";
  const needed = secret ? fewestSheets(sheetChoice, judges.length) : neededSignatures(choice, judges.length);
  const median = rate.load.state === "ready" && rate.load.data.status === "fresh" ? rate.load.data.proof.medianPrice : null;
  const cents = secret ? (prizes.ok ? prizes.total : null) : amount.ok ? amount.cents : null;
  const stroops = cents !== null && median !== null ? lockStroops(cents, median) : null;
  const spendable = funds?.state === "ready" ? funds.spendable : funds?.state === "missing" ? 0n : null;
  const facts = { working, unknown, maybeLocked: maybeLocked !== null, nameProblem, daysOk: days.ok, hasPrice: median !== null, hasWallet: wallet.address !== null, spendable, stroops };
  const reason = secret ? sealedBlocker({ ...facts, entries, prizes, judges, addresses }) : lockBlocker({ ...facts, cents, judges: judges.length });
  const usdProblem = usd.trim() === "" ? "Enter the prizes in total, in dollars" : amount.ok ? null : amount.error;

  function addJudges() {
    setAdded(null);
    const { added: good, problems } = readJudgeLines(pasted, judges);
    if (pasted.trim() === "") return setLineProblems([{ line: 1, text: "", message: "Paste a judge code first" }]);
    setJudges([...judges, ...good]);
    // What stays in the box is what still needs fixing, so the line numbers shown are the box's own.
    setPasted(problems.map((p) => p.text).join("\n"));
    setLineProblems(problems.map((p, i) => ({ ...p, line: i + 1 })));
    if (good.length > 0) setAdded(`${pluralize(good.length, "judge")} added.`);
  }

  function removeJudge(keyHex: string) {
    setJudges((js) => js.filter((j) => j.keyHex !== keyHex));
    setAdded(null);
  }

  /** Waits until it is certain how a signed lock ended. */
  async function follow(tx: SignedTx) {
    setUnknown(true);
    const end = await settle(tx, { stop: () => gone.current });
    if (end.status === "stopped") return;
    const outcome = lockEnd(end);
    // Kept in storage, so that a reload doesn't offer to lock again either.
    if (outcome.kind === "maybe") return setMaybeLocked(tx.hash);
    forgetLock(tx.hash);
    if (outcome.kind === "open") {
      rememberMyLock(outcome.id, "sponsor");
      return navigate(`/lock/${outcome.id}`);
    }
    const next = pendingLock();
    if (next) return follow(next);
    setUnknown(false);
    setProblem({ message: outcome.message });
  }

  // A lock signed before a reload, or in another tab, is waited for first.
  useEffect(() => {
    const earlier = pendingLock();
    if (earlier) void follow(earlier);
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function lock() {
    setProblem(null);
    setShowAll(true);
    if (reason !== null) return;
    if (nameProblem || cents === null || judges.length === 0 || !days.ok || stroops === null) return;
    setWorking(true);
    const sent: { tx: SignedTx | null } = { tx: null };
    try {
      const sponsor = wallet.address ?? (await wallet.connect());
      if (!sponsor) return setProblem({ message: "Connect a wallet to lock the prizes. It signs and pays the network fee." });
      await sendUnlessPending(follow, async () => {
        const signer = await createWalletSigner(sponsor, (tx) => {
          sent.tx = tx;
          rememberLock(tx);
          setSigned(true);
        });
        const client = new ClaspClient({ signTransaction: signer, publicKey: sponsor });
        const common = { sponsor, name: name.trim(), needed, decideBy: decideByFor(days.days, Math.floor(Date.now() / 1000)), stroops };
        const { id } = secret && entries.ok && prizes.ok
          ? await client.lockSealed({ ...common, judges: judges.map((j) => ({ name: j.name, keyHex: j.keyHex, ...j.ballot! })), entries: entries.entries, prizes: prizes.prizes, top: TOP_SCORE })
          : await client.lock({ ...common, promisedCents: cents, judges: judges.map((j) => ({ name: j.name, keyHex: j.keyHex })) });
        forgetLock(sent.tx?.hash ?? "");
        rememberMyLock(id, "sponsor");
        navigate(`/lock/${id}`);
      });
    } catch (e) {
      const end = lockProblem(e, sent.tx !== null);
      if (end.kind === "unknown" && sent.tx) {
        await follow(sent.tx);
      } else {
        if (sent.tx) forgetLock(sent.tx.hash);
        setProblem(secret ? sealedLockProblem(end) : end);
      }
    } finally {
      setWorking(false);
      setSigned(false);
    }
  }

  if (!isDeploymentReady()) {
    return <div className="stack"><PageHead title="Lock prizes for your event" line="Lock the money before the judging." /><NotLive /></div>;
  }

  const neededLabel = secret ? "Sheets needed" : "Signatures needed";
  const enoughJudges = judges.length >= (secret ? 2 : 1);
  const xlmText = cents === null ? "enter the prizes first" : stroops !== null ? `about ${formatXlmRounded(stroops)} XLM` : rate.load.state === "loading" ? "reading…" : "unavailable";
  const lockLabel = working ? "Locking…" : cents === null ? "Lock prizes" : `Lock ${formatUsdCents(cents)}`;
  const deadline = days.ok ? formatUtcDeadline(decideByFor(days.days, Math.floor(Date.now() / 1000))) : null;

  return (
    <div className="stack-lg pay-page">
      <PageHead title="Lock prizes for your event" line={secret ? "The judges score every entry in secret, and the highest totals are paid." : "Only winners that enough judges sign for can be paid."} how={HOW_IT_WORKS} />

      <div className="pay-grid">
        <fieldset className="plain stack-lg pay-main" disabled={working || unknown}>
          <section className="panel" aria-label="The lock">
            <div className="panel-body">
              <fieldset className="plain stack">
                <legend>How do the judges decide?</legend>
                <div className="radios">
                {([["secret", "They score in secret"], ["list", "They sign a list of winners"]] as const).map(([value, label]) => (
                  <label key={value}>
                    <input type="radio" name="lock-mode" value={value} checked={mode === value} onChange={() => { setMode(value); setShowAll(false); setProblem(null); }} />
                    {label}
                  </label>
                ))}
                </div>
              </fieldset>
              {secret ? <p className="muted">Everyone will see each entry's name, address and total, and the prizes. How each judge scored stays secret. Entries can't be added after the money is locked.</p> : null}
            </div>
            <div className="panel-body rule field">
              <label htmlFor="lock-name">Name of the event</label>
              <input id="lock-name" type="text" value={name} placeholder="Spring Hackathon" aria-invalid={showAll && nameProblem ? true : undefined} aria-describedby="lock-name-help" onChange={(e) => setName(e.target.value)} />
              <span id="lock-name-help" className={showAll && nameProblem ? "err" : "hint"}>{showAll && nameProblem ? nameProblem : `Everyone who opens the lock sees it. Up to ${MAX_EVENT_NAME_BYTES} bytes.`}</span>
            </div>
            {secret ? (
              <div className="panel-body rule stack">
                <h2>Entries and prizes</h2>
                <EntryListField text={entriesText} list={entries} checks={checks} onChange={setEntriesText} onRetry={() => setAgain((n) => n + 1)} />
                <div className="field">
                  <label htmlFor="lock-prizes">Prizes, first place first, in US dollars</label>
                  <textarea id="lock-prizes" rows={3} inputMode="decimal" value={prizesText} placeholder={"500.00\n250.00"} aria-invalid={(showAll || prizesText.trim() !== "") && !prizes.ok ? true : undefined} aria-describedby="lock-prizes-help" onChange={(e) => setPrizesText(e.target.value)} />
                  <span id="lock-prizes-help" className={(showAll || prizesText.trim() !== "") && !prizes.ok ? "err" : "hint"}>{(showAll || prizesText.trim() !== "") && !prizes.ok ? prizes.error : "One amount on each line, at least $0.16 each. They add up to what is locked."}</span>
                </div>
              </div>
            ) : (
              <div className="panel-body rule field">
                <label htmlFor="lock-usd">Prizes in total, in US dollars</label>
                <input id="lock-usd" type="text" inputMode="decimal" value={usd} placeholder="e.g. 5,000.00" aria-invalid={showAll && usdProblem ? true : undefined} aria-describedby="lock-usd-help" onChange={(e) => setUsd(e.target.value)} />
                <span id="lock-usd-help" className={showAll && usdProblem ? "err" : "hint"}>{showAll && usdProblem ? usdProblem : "The winners' prizes must add up to exactly this when the judges decide."}</span>
              </div>
            )}
            <div className="panel-body rule stack">
              <h2>Judges</h2>
              <p className="muted">Each judge makes a code on the <Link to="/judge">Judge</Link> page and sends it to you. Paste the codes here, one on each line.</p>
              <div><CopyButton text={absoluteAppUrl("/judge")} label="Copy the link for the judges" /></div>
              <p>Check each mark with the judge in a call or in person. The judges can check each other's too, before they score.</p>
              {judges.length > 0 ? (
                <ul className="plain stack" aria-label="Judges">
                  {judges.map((j) => (
                    <li key={j.keyHex} className="row between">
                      <span><strong>{j.name}</strong> <span className="muted small">mark <span className="mono">{keyMark({ keyHex: j.keyHex, keysHex: j.ballot?.keysHex })}</span></span>{secret && !j.ballot ? <span className="err block">Old code. Remove it and ask for a new one.</span> : null}</span>
                      <button type="button" className="btn" aria-label={`Remove ${j.name}`} onClick={() => removeJudge(j.keyHex)}>Remove</button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="field">
                <label htmlFor="lock-codes">Judge codes</label>
                <textarea id="lock-codes" rows={4} value={pasted} spellCheck={false} placeholder="purse-judge.2.…" aria-invalid={lineProblems.length > 0 ? true : undefined} aria-describedby={lineProblems.length > 0 ? "lock-codes-problems" : undefined} onChange={(e) => { setPasted(e.target.value); setLineProblems([]); }} />
                {lineProblems.length > 0 ? (
                  <ul id="lock-codes-problems" className="plain err" role="alert">
                    {lineProblems.map((p) => <li key={p.line}>{p.text === "" ? p.message : `Line ${p.line}: ${p.message}`}</li>)}
                  </ul>
                ) : null}
              </div>
              <div className="row">
                <button type="button" className="btn" onClick={addJudges} disabled={judges.length >= MAX_JUDGES}>Add these judges</button>
                {judges.length >= MAX_JUDGES ? <span className="hint">A lock has at most {MAX_JUDGES} judges.</span> : null}
                {added ? <span role="status" className="hint">{added}</span> : null}
              </div>
            </div>
            <div className="panel-body rule stack">
              <div className="field">
                <label htmlFor="lock-needed">{secret ? "Fewest sheets that may count" : "How many judges must sign"}</label>
                <select id="lock-needed" className="auto" value={needed} disabled={!enoughJudges} aria-describedby="lock-needed-help" onChange={(e) => (secret ? setSheetChoice : setChoice)(Number(e.target.value))}>
                  {!enoughJudges ? <option value={needed}>Add judges first</option> : Array.from({ length: judges.length - (secret ? 1 : 0) }, (_, i) => i + (secret ? 2 : 1)).map((n) => <option key={n} value={n}>{n} of {judges.length}</option>)}
                </select>
                <span id="lock-needed-help" className="hint">{!enoughJudges ? "You can choose once there are judges." : secret ? "If fewer judges hand in scores, nobody is paid. With only 2 sheets, each of those two judges can work out the other's scores." : "The money can only be paid to a list this many judges signed. A majority is the usual choice."}</span>
              </div>
              <div className="field">
                <label htmlFor="lock-days">Days to decide</label>
                <input id="lock-days" type="text" inputMode="numeric" value={daysText} aria-invalid={!days.ok ? true : undefined} aria-describedby="lock-days-help" onChange={(e) => setDaysText(e.target.value)} />
                <span id="lock-days-help" className={days.ok ? "hint" : "err"}>{days.ok ? `From 1 to ${LONGEST_DAYS}. If the judges haven't decided by then, you can take the money back.` : days.error}</span>
              </div>
            </div>
          </section>
          <p>A lock is public and can't be deleted. Use nicknames, not real names.</p>
        </fieldset>

        <aside className="pay-aside" aria-labelledby="lock-h">
          <div className="panel pay-summary">
            <div className="panel-body stack">
              <h2 id="lock-h" className="sr-only">Summary</h2>
              <div>
                <p className="small muted" id="promised-h">Dollars promised</p>
                <p className="pay-total num" aria-labelledby="promised-h">{cents === null ? <span className="muted">none yet</span> : formatUsdCents(cents)}</p>
              </div>
              <dl className="summary-list" aria-label="Summary">
                <div><dt>XLM to lock</dt><dd>{cents === null || stroops === null ? <span className="muted">{xlmText}</span> : <Settle value={xlmText}>{xlmText}</Settle>}<span className="meta block">live rate plus a 20% cushion</span></dd></div>
                <div><dt>Judges</dt><dd>{judges.length === 0 ? <span className="muted">none yet</span> : judges.length}</dd></div>
                <div><dt>{neededLabel}</dt><dd>{judges.length === 0 ? <span className="muted">none yet</span> : `${needed} of ${judges.length}`}</dd></div>
                <div><dt>Decide by</dt><dd>{deadline ?? <span className="muted">choose the days</span>}</dd></div>
                {wallet.address === null ? null : <div><dt>Your wallet can spend</dt><dd>{funds?.state === "missing" ? "0 XLM" : funds?.state === "ready" ? `${formatXlmRounded(funds.spendable)} XLM` : <span className="muted">{funds?.state === "loading" ? "reading…" : "unavailable"}</span>}</dd></div>}
                <div><dt>Wallet</dt><dd>{wallet.address === null ? <span className="muted">not connected</span> : <span className="mono" title={wallet.address}>{shortAddress(wallet.address)}</span>}</dd></div>
              </dl>
              <p>What isn't needed comes back to your wallet.</p>

              {funds?.state === "missing" && wallet.address !== null ? (
                <Notice tone="warn" title="This wallet isn't on testnet yet" action={<GetTestXlm address={wallet.address} onFunded={refreshFunds} />}>
                  It needs test XLM to lock the prizes. It's free, and it isn't real money.
                </Notice>
              ) : null}
              {wallet.error ? <p className="err" role="alert">{wallet.error}</p> : null}

              {maybeLocked !== null ? (
                <Notice tone="warn" title="Your money may be locked">
                  The network says your transaction went through, but no lock number came back. Don't lock again. <TxLink hash={maybeLocked} label="See the transaction ↗" />
                </Notice>
              ) : unknown ? (
                <Notice tone="warn" title="Not confirmed yet">
                  Your wallet signed the lock, but the network hasn't said yet whether it went through. It may still go through, so don't lock again. This page keeps checking, and takes you to the lock when it is confirmed.
                </Notice>
              ) : signed ? (
                <Notice tone="warn" title="Waiting for the network">
                  Your wallet signed the lock. Keep this page open: you are taken to the lock as soon as it is confirmed.
                </Notice>
              ) : null}
              {problem && !unknown ? (
                <Notice tone="bad" title="Prizes not locked" action={problem.topUp && wallet.address ? <GetTestXlm address={wallet.address} onFunded={() => { setProblem(null); refreshFunds(); }} /> : undefined}>
                  {problem.message}
                </Notice>
              ) : null}

              <div className="pay-actions">
                {wallet.address === null ? (
                  <button type="button" className="btn primary" onClick={() => void wallet.connect()} disabled={wallet.busy}>{wallet.busy ? "Connecting…" : "Connect wallet"}</button>
                ) : null}
                <button type="button" className={wallet.address === null ? "btn" : "btn primary"} onClick={() => void lock()} disabled={reason !== null} aria-describedby="lock-reason">{lockLabel}</button>
              </div>
              <div className="pay-reason">
                <p id="lock-reason" role="status" className="hint">{reason}</p>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
