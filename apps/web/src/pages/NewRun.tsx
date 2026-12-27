import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Keypair } from "@stellar/stellar-sdk";
import type { NewEntry } from "@purse/client";
import { claimPubkeyHexForSecret } from "../lib/claim";
import { buildClaimLink, rememberClaimLink } from "../lib/claimLinks";
import { BackLink, Notice, RunSteps, useTitle } from "../components/ui";
import { NotLive } from "../components/Layout";
import { useWallet } from "../hooks/useWallet";
import { isDeploymentReady } from "../deployment";
import { parseAddressInput } from "../lib/address";
import { createSignedPurseClient, getPurseClient } from "../lib/client";
import { formatUsdCents, formatXlmRounded, parseUsdToCents, pluralize, quoteStroops } from "../lib/format";
import { MAX_WINNERS, hasIssues, saveBlocker, winnerErrors, winnerWarnings, type WinnerInput, type WinnerIssues } from "../lib/winnerList";
import { ImportWinners } from "../components/ImportWinners";
import { FieldMessage } from "../components/FieldMessage";
import { useRate } from "../hooks/data";
import { useWalletFunds } from "../hooks/useWalletFunds";
import { createWalletSigner } from "../lib/wallet";
import { followSave, saveRun, type SaveSteps } from "../lib/deliver";
import { CLAIM_DAYS, readDraft, writeDraft } from "../lib/draft";
import { settle } from "../lib/settle";
import { addPending, pendingSave, removePending, type SignedTx } from "../lib/pending";
import { GetTestXlm } from "../components/GetTestXlm";
import { recordRunTx } from "../lib/txstore";

interface Row extends WinnerInput {
  key: number;
  days: number;
}

let nextKey = 1;
const blank = (): Row => ({ key: nextKey++, label: "", usd: "", mode: "address", address: "", days: 7 });
const untouched = (r: Row) => !r.label && !r.usd && !r.address && r.mode === "address";

/** The entries to save, with a fresh one-time key for each claim. Call only on rows without errors. */
function buildEntries(rows: Row[]): { entries: NewEntry[]; secrets: Map<number, string> } {
  const secrets = new Map<number, string>();
  const now = Math.floor(Date.now() / 1000);
  const entries = rows.map((row, index): NewEntry => {
    const usd = parseUsdToCents(row.usd);
    if (!usd.ok) throw new Error("row not checked");
    const base = { label: row.label.trim(), usdCents: usd.cents };
    if (row.mode === "claim") {
      const secret = Keypair.random().secret();
      secrets.set(index, secret);
      return { ...base, destination: { kind: "claim", pubkeyHex: claimPubkeyHexForSecret(secret) }, deadline: now + row.days * 86400 };
    }
    const parsed = parseAddressInput(row.address);
    if (!parsed.ok) throw new Error("row not checked");
    return { ...base, destination: parsed.destination };
  });
  return { entries, secrets };
}

export default function NewRunPage() {
  useTitle("New run");
  const navigate = useNavigate();
  const wallet = useWallet();
  const [draft] = useState(readDraft);
  const [name, setName] = useState(draft?.name ?? "");
  const [rows, setRows] = useState<Row[]>(() => draft?.rows.map((r) => ({ ...blank(), ...r })) ?? [blank()]);
  // A field shows its problem once it has been left, or after Save was pressed.
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [imported, setImported] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const importNote = useRef<HTMLParagraphElement>(null);
  // The import box closes, so the keyboard goes to what it did.
  useEffect(() => importNote.current?.focus(), [imported]);
  const rate = useRate();
  const { funds, refresh: refreshFunds } = useWalletFunds(wallet.address);
  useEffect(() => {
    writeDraft(name || rows.length > 1 || !untouched(rows[0]) ? { name, rows } : null);
  }, [name, rows]);
  const [saving, setSaving] = useState(false);
  // Which signed run the page is waiting for: the list on it, or one from before.
  const [waiting, setWaiting] = useState<"this" | "earlier" | null>(null);
  const [savedEarlier, setSavedEarlier] = useState<bigint | null>(null);
  const [saveError, setSaveError] = useState<{ message: string; topUp?: boolean } | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);

  const errors = rows.map(winnerErrors);
  const warnings = winnerWarnings(rows);
  const nameProblem = !name.trim() ? "Give the run a name" : name.trim().length > 100 ? "Use at most 100 characters" : null;
  const toFix = errors.filter(hasIssues).length + (nameProblem ? 1 : 0);
  const shown = (row: Row, i: number, field: keyof WinnerIssues) => (showAll || left.has(`${row.key}.${field}`) ? errors[i][field] : undefined);

  const amounts = rows.map((r) => parseUsdToCents(r.usd));
  const total = amounts.reduce((sum, p) => (p.ok ? sum + p.cents : sum), 0n);
  const uncounted = amounts.filter((p) => !p.ok).length;
  const claims = rows.filter((r) => r.mode === "claim").length;
  const median = rate.load.state === "ready" && rate.load.data.status === "fresh" ? rate.load.data.proof.medianPrice : null;
  const estimate = median === null ? null : amounts.reduce((sum, p) => (p.ok ? sum + quoteStroops(p.cents, median) : sum), 0n);
  const spendable = funds?.state === "ready" ? funds.spendable : null;

  function update(key: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }
  function leave(key: number, field: keyof WinnerIssues) {
    setLeft((s) => (s.has(`${key}.${field}`) ? s : new Set(s).add(`${key}.${field}`)));
  }

  function openImport(open: boolean) {
    setImporting(open);
    setSaveError(null); // "not added yet" stops being true once it is added or cancelled
  }

  function addList({ winners }: { winners: WinnerInput[] }): string | null {
    const kept = rows.filter((r) => !untouched(r));
    if (kept.length + winners.length > MAX_WINNERS) return `That would make ${kept.length + winners.length} winners. A run holds at most ${MAX_WINNERS}.`;
    const added = winners.map((w): Row => ({ ...blank(), ...w }));
    setRows([...kept, ...added]);
    setLeft((s) => new Set([...s, ...added.flatMap((r) => [`${r.key}.label`, `${r.key}.usd`, `${r.key}.address`])]));
    // Only what stays true while the rows are edited; the rows and the summary say the rest.
    setImported(`${pluralize(added.length, "winner")} added.`);
    return null;
  }

  async function save() {
    setSaveError(null);
    // A list that was only previewed isn't in the run yet, and that is easy to miss.
    const blocker = saveBlocker(importing, toFix);
    if (blocker === "importing") return setSaveError({ message: "The list above hasn't been added yet. Add it, or cancel it, and then save." });
    setShowAll(true);
    if (blocker === "to-fix") {
      // Wait for the messages to appear, then go to the first one.
      requestAnimationFrame(() => document.querySelector<HTMLElement>('main [aria-invalid="true"]')?.focus());
      return;
    }
    const trimmed = name.trim();
    const v = buildEntries(rows);
    setSaving(true);
    try {
      const address = wallet.address ?? (await wallet.connect());
      if (!address) return setSaveError({ message: "Connect a wallet to save the run. It signs and pays the network fee." });
      // Another tab may have signed a run since this page opened. Wait for that one first.
      const earlier = pendingSave();
      if (earlier) return await followEarlier(earlier);
      const end = await saveRun({
        ...steps,
        remember: (tx) => {
          addPending({ ...tx, kind: "save" });
          setWaiting("this");
        },
        send: async (onSigned) => createSignedPurseClient(await createWalletSigner(address, onSigned)).createRun({ organizer: address, name: trimmed, entries: v.entries }),
      });
      if (end.kind === "problem") return setSaveError(end);
      if (end.kind === "left") return;
      recordRunTx(end.runId, end.txHash);
      v.secrets.forEach((secret, index) => rememberClaimLink(end.runId, index, buildClaimLink(end.runId, index, secret)));
      writeDraft(null);
      navigate(`/run/${end.runId.toString()}/check`);
    } finally {
      setSaving(false);
      setWaiting(null);
    }
  }

  const steps: SaveSteps = { settle: (tx) => settle(tx, { stop: () => gone.current }), forget: removePending };

  /** A run signed before a reload or in another tab. Its claim links went with that page. */
  async function followEarlier(tx: SignedTx) {
    setWaiting("earlier");
    const end = await followSave(tx, steps);
    if (end.kind === "left" || gone.current) return;
    if (end.kind === "problem") return setSaveError(end);
    recordRunTx(end.runId, end.txHash);
    const run = await getPurseClient().getRun(end.runId).catch(() => null);
    // The list still on this page is that run, so take it away before it is saved twice.
    const same =
      run !== null &&
      run.name === name.trim() &&
      run.entries.length === rows.length &&
      run.entries.every((e, i) => {
        const usd = parseUsdToCents(rows[i].usd);
        return e.label === rows[i].label.trim() && usd.ok && usd.cents === e.usdCents;
      });
    if (same) {
      setName("");
      setRows([blank()]);
      setShowAll(false);
    }
    setSavedEarlier(end.runId);
  }

  useEffect(() => {
    const earlier = pendingSave();
    if (!earlier) return;
    setSaving(true);
    void followEarlier(earlier).finally(() => {
      if (gone.current) return;
      setSaving(false);
      setWaiting(null);
    });
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!isDeploymentReady()) {
    return <div className="stack"><BackLink to="/">Front page</BackLink><h1 className="big">New payout run</h1><NotLive /></div>;
  }

  return (
    <div className="stack-lg">
      <BackLink to="/">Front page</BackLink>
      <div className="stack">
        <RunSteps current={1} />
        <div>
          <h1 className="big">New payout run</h1>
          <p className="muted">List the winners and their prizes in dollars. They are paid in XLM at the price when you pay. Saving pays nobody.</p>
        </div>
      </div>

      {savedEarlier !== null ? (
        <Notice tone="accent" title={`Run #${savedEarlier} was saved`} action={<Link to={`/run/${savedEarlier}/check`} className="btn">Open run #{savedEarlier.toString()}</Link>}>
          You signed it before this page was reloaded, or in another tab. If it has claim links you didn't copy, make new ones there before you pay.
        </Notice>
      ) : null}

      {/* Locked while saving: a change made now would not be in the run that was signed. */}
      <fieldset className="plain stack-lg" disabled={saving}>
        <section className="panel" aria-labelledby="name-h">
          <div className="panel-head"><h2 id="name-h">What are the prizes for?</h2></div>
          <div className="panel-body field">
            <label htmlFor="run-name">Run name</label>
            <input id="run-name" type="text" value={name} maxLength={100} placeholder="Spring Hackathon prizes" aria-invalid={showAll && nameProblem ? true : undefined} aria-describedby="run-name-help" onChange={(e) => setName(e.target.value)} />
            <span id="run-name-help" className={showAll && nameProblem ? "err" : "hint"}>{showAll && nameProblem ? nameProblem : "Winners see this name when they claim, and it is on the public receipt."}</span>
          </div>
        </section>

        <section className="panel" aria-labelledby="list-h">
          <div className="panel-head"><h2 id="list-h">Winners</h2></div>
          <div className="panel-body stack">
          <ImportWinners open={importing} onOpen={openImport} onAdd={addList} />
          {imported ? <p role="status" tabIndex={-1} ref={importNote}>{imported}</p> : null}

          {importing && rows.every(untouched) ? null : <div>
            {rows.map((row, i) => (
              <div className="builder-row" key={row.key} role="group" aria-label={`Winner ${i + 1}`}>
                <div className="field">
                  <label className="top-label" htmlFor={`l${row.key}`}>Winner</label>
                  <input id={`l${row.key}`} type="text" value={row.label} maxLength={200} placeholder="1st place, Team Baobab" aria-invalid={shown(row, i, "label") ? true : undefined} aria-describedby={`l${row.key}-m`} onBlur={() => leave(row.key, "label")} onChange={(e) => update(row.key, { label: e.target.value })} />
                  <FieldMessage id={`l${row.key}-m`} error={shown(row, i, "label")} warning={warnings[i].label} />
                </div>
                <div className="field">
                  <label className="top-label" htmlFor={`u${row.key}`}>Prize in US dollars</label>
                  <input id={`u${row.key}`} type="text" inputMode="decimal" value={row.usd} placeholder="e.g. 400.00" aria-invalid={shown(row, i, "usd") ? true : undefined} aria-describedby={`u${row.key}-m`} onBlur={() => leave(row.key, "usd")} onChange={(e) => update(row.key, { usd: e.target.value })} />
                  <FieldMessage id={`u${row.key}-m`} error={shown(row, i, "usd")} warning={warnings[i].usd} />
                </div>
                <fieldset className="field plain">
                  <legend className="lbl top-label">Where it goes</legend>
                  <div className="radios">
                    <label><input type="radio" name={`m${row.key}`} checked={row.mode === "address"} onChange={() => update(row.key, { mode: "address" })} /> A Stellar address</label>
                    <label><input type="radio" name={`m${row.key}`} checked={row.mode === "claim"} onChange={() => update(row.key, { mode: "claim" })} /> No wallet: a claim link</label>
                  </div>
                  {row.mode === "address" ? (
                    <>
                      <input type="text" aria-label={`Address for winner ${i + 1}`} value={row.address} placeholder="G… or M…" className="mono" autoComplete="off" spellCheck={false} aria-invalid={shown(row, i, "address") ? true : undefined} aria-describedby={`a${row.key}-m`} onBlur={() => leave(row.key, "address")} onChange={(e) => update(row.key, { address: e.target.value })} />
                      <FieldMessage id={`a${row.key}-m`} error={shown(row, i, "address")} warning={warnings[i].address} />
                    </>
                  ) : (
                    <div className="row">
                      <label htmlFor={`d${row.key}`} style={{ fontWeight: 400 }}>They can claim it for</label>
                      <select id={`d${row.key}`} style={{ width: "auto" }} value={row.days} onChange={(e) => update(row.key, { days: Number(e.target.value) })}>
                        {CLAIM_DAYS.map((d) => <option key={d} value={d}>{d} {d === 1 ? "day" : "days"}</option>)}
                      </select>
                    </div>
                  )}
                </fieldset>
                {rows.length > 1 ? (
                  <button type="button" className="btn small remove" aria-label={`Remove winner ${i + 1}`} onClick={() => setRows((rs) => rs.filter((r) => r.key !== row.key))}>Remove</button>
                ) : null}
              </div>
            ))}
            <div className="row" style={{ marginTop: 16 }}>
              <button type="button" className="btn" onClick={() => setRows((rs) => [...rs, blank()])} disabled={rows.length >= MAX_WINNERS}>Add a winner</button>
              {rows.length >= MAX_WINNERS ? <span className="muted small">A run holds at most {MAX_WINNERS} winners.</span> : null}
            </div>
          </div>}

          </div>
        </section>

        <section className="panel" aria-labelledby="save-h">
          <div className="panel-head"><h2 id="save-h">Save the run</h2></div>
          <div className="panel-body stack">
          {importing && rows.every(untouched) ? null : <dl className="figures summary" aria-label="Summary">
            <div><dt>Winners</dt><dd>{rows.length}{claims > 0 ? <span className="meta block">{claims} by claim link</span> : null}</dd></div>
            <div><dt>Prizes</dt><dd>{formatUsdCents(total)}{uncounted > 0 && total > 0n ? <span className="meta block">{uncounted} more without a valid amount</span> : null}</dd></div>
            <div><dt>At the price right now</dt><dd>{total === 0n ? <span className="muted">no amounts yet</span> : estimate !== null ? `about ${formatXlmRounded(estimate)} XLM` : <span className="muted">{rate.load.state === "loading" ? "reading…" : "unavailable"}</span>}</dd></div>
            <div><dt>Your wallet can spend</dt><dd>{funds?.state === "missing" ? "0 XLM" : spendable !== null ? `${formatXlmRounded(spendable)} XLM` : <span className="muted">{wallet.address === null ? "no wallet connected" : funds?.state === "loading" ? "reading…" : "unavailable"}</span>}</dd></div>
          </dl>}
          {wallet.address === null ? (
            <Notice tone="accent" title="Connect a wallet to save" action={<button type="button" className="btn" onClick={() => void wallet.connect()} disabled={wallet.busy}>{wallet.busy ? "Connecting…" : "Connect wallet"}</button>}>
              Your wallet signs the run. Varial (formerly Freighter), Albedo, Hana and Rabet work; set the wallet to Testnet first. No extension? Albedo runs in the browser.
            </Notice>
          ) : funds?.state === "missing" ? (
            <Notice tone="warn" title="This wallet isn't on testnet yet" action={<GetTestXlm address={wallet.address} onFunded={refreshFunds} />}>
              It needs test XLM to save and pay a run. It's free, and it isn't real money.
            </Notice>
          ) : spendable !== null && estimate !== null && spendable < estimate ? (
            <Notice tone="warn" title="Not enough XLM to pay everyone yet" action={<GetTestXlm address={wallet.address} onFunded={refreshFunds} />}>You can save the run now and top up before you pay. The testnet faucet adds 10,000 test XLM at a time.</Notice>
          ) : (
            <p className="muted small">Organizer wallet: <span className="mono">{wallet.address}</span></p>
          )}
          {wallet.error ? <p className="err" role="alert">{wallet.error}</p> : null}
          <p>Everything in a run is public and can't be deleted: its name, labels, amounts, addresses, your wallet's address, and when each prize was paid or claimed. Use nicknames, not real names.</p>
          {waiting === "this" ? (
            <Notice tone="warn" title="Waiting for the network">
              Your wallet signed this run. Keep this page open until it's saved, usually a few seconds{claims > 0 ? ": the claim links exist only here" : ""}.
            </Notice>
          ) : waiting === "earlier" ? (
            <Notice tone="warn" title="Checking a run you already signed">
              You signed a run before this page was reloaded, or in another tab. The form is locked until it's certain whether that run was saved, so it can't be saved twice.
            </Notice>
          ) : null}
          {saveError ? (
            <Notice tone="bad" title="Run not saved" action={saveError.topUp && wallet.address ? <GetTestXlm address={wallet.address} onFunded={() => { setSaveError(null); refreshFunds(); }} /> : undefined}>
              {saveError.message}
            </Notice>
          ) : null}
          <div className="row">
            <button type="button" className={importing ? "btn" : "btn primary"} onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : "Save run"}</button>
            {showAll && toFix > 0 ? (
              <span className="err" role="alert">{pluralize(toFix, "thing")} to fix above before saving.</span>
            ) : claims > 0 ? (
              <span className="muted small">Claim links are shown once on the next page. Copy them there.</span>
            ) : null}
          </div>
          </div>
        </section>
      </fieldset>
    </div>
  );
}
