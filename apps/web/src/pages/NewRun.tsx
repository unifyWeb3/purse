import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Keypair } from "@stellar/stellar-sdk";
import type { NewEntry } from "@purse/client";
import { claimPubkeyHexForSecret } from "../lib/claim";
import { buildClaimLink, rememberClaimLink } from "../lib/claimLinks";
import { BackLink, Notice, RunSteps, Settle, useTitle } from "../components/ui";
import { YourRuns } from "../components/YourRuns";
import { primaryAction, saveDisabledReason } from "../lib/saveState";
import { NotLive } from "../components/Layout";
import { useWallet } from "../hooks/useWallet";
import { isDeploymentReady } from "../deployment";
import { parseAddressInput } from "../lib/address";
import { createSignedPurseClient, getPurseClient } from "../lib/client";
import { formatUsdCents, formatXlmRounded, parseUsdToCents, pluralize, quoteStroops } from "../lib/format";
import { MAX_WINNERS, hasIssues, saveBlocker, winnerErrors, winnerWarnings, type WinnerInput, type WinnerIssues } from "../lib/winnerList";
import { ImportWinners } from "../components/ImportWinners";
import { WinnerRow, type WinnerRowValue } from "../components/WinnerRow";
import { useRate } from "../hooks/data";
import { useWalletFunds } from "../hooks/useWalletFunds";
import { createWalletSigner } from "../lib/wallet";
import { followSave, saveRun, type SaveSteps } from "../lib/deliver";
import { readDraft, writeDraft } from "../lib/draft";
import { parsePrefill } from "../lib/prefill";
import { parseRequest } from "../lib/request";
import { settle } from "../lib/settle";
import { addPending, pendingSave, removePending, type SignedTx } from "../lib/pending";
import { GetTestXlm } from "../components/GetTestXlm";
import { recordRunTx } from "../lib/txstore";

type Row = WinnerRowValue;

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
  useTitle("Pay winners");
  const navigate = useNavigate();
  const wallet = useWallet();
  const [draft] = useState(readDraft);
  // Someone's request link: one more winner, after whatever was typed here before.
  const [asked, setAsked] = useState(() => parseRequest(window.location.hash));
  // A whole list prepared by a tool. It opens as a preview, and what was typed here before stays.
  const [prepared] = useState(() => parsePrefill(window.location.hash));
  const [name, setName] = useState(draft?.name || prepared?.name || "");
  const [rows, setRows] = useState<Row[]>(() => {
    const typed = draft?.rows.map((r) => ({ ...blank(), ...r })) ?? [];
    if (!asked || typed.length >= MAX_WINNERS) return typed.length > 0 ? typed : [blank()];
    const { label, usd, address } = asked.request;
    return [...typed.filter((r) => !untouched(r)), { ...blank(), label, usd, address }];
  });
  // Once the rows hold what the link brought, a reload must not add it again.
  const [importing, setImporting] = useState(prepared !== null);
  useEffect(() => {
    if (window.location.hash && !importing) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, [importing]);
  // A field shows its problem once it has been left, or after Save was pressed.
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [imported, setImported] = useState<string | null>(null);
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
  const shown = (row: Row, i: number): WinnerIssues => (showAll ? errors[i] : Object.fromEntries(Object.entries(errors[i]).filter(([field]) => left.has(`${row.key}.${field}`))));

  const amounts = rows.map((r) => parseUsdToCents(r.usd));
  const total = amounts.reduce((sum, p) => (p.ok ? sum + p.cents : sum), 0n);
  const uncounted = amounts.filter((p) => !p.ok).length;
  const claims = rows.filter((r) => r.mode === "claim").length;
  const median = rate.load.state === "ready" && rate.load.data.status === "fresh" ? rate.load.data.proof.medianPrice : null;
  const estimate = median === null ? null : amounts.reduce((sum, p) => (p.ok ? sum + quoteStroops(p.cents, median) : sum), 0n);
  const spendable = funds?.state === "ready" ? funds.spendable : null;

  // While the first list is being checked there is nothing else to edit or add up.
  const onlyImporting = importing && rows.every(untouched);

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

  const walletReady = wallet.address !== null;
  const reason = saveDisabledReason({ saving, hasWallet: walletReady, hasAmount: total > 0n, importing });
  const action = primaryAction({ hasWallet: walletReady, importing });
  const winnerCount = rows.filter((r) => !untouched(r)).length;
  const xlmText = total === 0n ? "no amounts yet" : estimate !== null ? `about ${formatXlmRounded(estimate)} XLM` : rate.load.state === "loading" ? "reading…" : "unavailable";

  // On a narrow screen the summary is far below the list. A bar keeps the total and the button in
  // reach, and goes away when the summary itself (or the footer, which it would cover) is in view.
  const summary = useRef<HTMLElement>(null);
  const [bar, setBar] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const watched = [summary.current, document.querySelector(".footer")].filter((el): el is Element => el !== null);
    const inView = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) inView.add(e.target);
        else inView.delete(e.target);
      }
      setBar(inView.size === 0);
    });
    watched.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  /** The button that moves the run forward. Without a wallet that is connecting; Save waits beside it. */
  function buttons(where: "summary" | "bar"): ReactNode {
    const connect = (
      <button type="button" className="btn primary" onClick={() => void wallet.connect()} disabled={wallet.busy}>{wallet.busy ? "Connecting…" : "Connect wallet"}</button>
    );
    const saveButton = (
      <button type="button" className={action === "save" ? "btn primary" : "btn"} onClick={() => void save()} disabled={reason !== null} aria-describedby="save-reason">{saving ? "Saving…" : "Save run"}</button>
    );
    // The bar has room for one button: the one to press next.
    if (where === "bar") return walletReady || importing ? saveButton : connect;
    return <>{walletReady ? null : connect}{saveButton}</>;
  }

  if (!isDeploymentReady()) {
    return <div className="stack"><BackLink to="/">Front page</BackLink><h1 className="big">Pay winners</h1><NotLive /></div>;
  }

  return (
    <div className="stack-lg pay-page">
      <BackLink to="/">Front page</BackLink>
      <div className="stack">
        <RunSteps current={1} />
        <div>
          <h1 className="big">Pay winners</h1>
          <p className="muted">List the winners and their prizes in dollars. They are paid in XLM at the price when you pay. Saving pays nobody.</p>
        </div>
      </div>

      {savedEarlier !== null ? (
        <Notice tone="accent" title={`Run #${savedEarlier} was saved`} action={<Link to={`/run/${savedEarlier}/check`} className="btn">Open run #{savedEarlier.toString()}</Link>}>
          You signed it before this page was reloaded, or in another tab. If it has claim links you didn't copy, make new ones there before you pay.
        </Notice>
      ) : null}

      {asked ? (
        <Notice tone="accent" title={asked.request.label ? `${asked.request.label} asks to be paid` : "Someone asks to be paid"} action={<button type="button" className="btn" onClick={() => setAsked(null)}>Got it</button>}>
          {asked.request.note ? <p>Their note: “{asked.request.note}”</p> : null}
          <p>Their winner row is filled in below{draft ? ", after the list you had started" : ""}. Anyone can make such a link, so check that you owe this prize and that the address is theirs.</p>
          {asked.left.length > 0 ? <p className="caution">The link had something wrong with {asked.left.join(" and ")}, so that was left empty. Ask them for it.</p> : null}
        </Notice>
      ) : null}

      <div className="pay-grid">
        {/* Locked while saving: a change made now would not be in the run that was signed. */}
        <fieldset className="plain stack-lg pay-main" disabled={saving}>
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
              {prepared && importing ? <p>This list came with the link you opened. Check it like any other: nothing is added until you say so, and nothing is paid here.</p> : null}
              <ImportWinners open={importing} given={prepared?.list} onOpen={openImport} onAdd={addList} />
              {imported ? <p role="status" tabIndex={-1} ref={importNote}>{imported}</p> : null}
              {onlyImporting ? null : (
                <>
                  <div>
                    {rows.map((row, i) => (
                      <WinnerRow
                        key={row.key}
                        number={i + 1}
                        row={row}
                        errors={shown(row, i)}
                        warnings={warnings[i]}
                        onChange={(patch) => update(row.key, patch)}
                        onLeave={(field) => leave(row.key, field)}
                        onRemove={rows.length > 1 ? () => setRows((rs) => rs.filter((r) => r.key !== row.key)) : null}
                      />
                    ))}
                  </div>
                  <div className="row">
                    <button type="button" className="btn" onClick={() => setRows((rs) => [...rs, blank()])} disabled={rows.length >= MAX_WINNERS}>Add a winner</button>
                    {rows.length >= MAX_WINNERS ? <span className="muted small">A run holds at most {MAX_WINNERS} winners.</span> : null}
                  </div>
                </>
              )}
            </div>
          </section>

          <p>Everything in a run is public and can't be deleted: its name, labels, amounts, addresses, your wallet's address, and when each prize was paid or claimed. Use nicknames, not real names.</p>
        </fieldset>

        <aside className="pay-aside" ref={summary} aria-labelledby="save-h">
          <div className="panel pay-summary">
            <div className="panel-body stack">
              <h2 id="save-h" className="sr-only">Summary</h2>
              {onlyImporting ? <p className="muted">Add the list to see the total.</p> : (
                <>
                  <div>
                    <p className="small muted" id="total-h">Prizes in total</p>
                    <p className="pay-total num" aria-labelledby="total-h"><Settle value={formatUsdCents(total)}>{formatUsdCents(total)}</Settle></p>
                    {uncounted > 0 && total > 0n ? <p className="hint">{uncounted} more without a valid amount</p> : null}
                  </div>
                  <dl className="summary-list" aria-label="Summary">
                    <div><dt>Winners</dt><dd>{winnerCount}{claims > 0 ? <span className="meta block">{claims} by claim link</span> : null}</dd></div>
                    <div><dt>At the price right now</dt><dd>{total === 0n || estimate === null ? <span className="muted">{xlmText}</span> : <Settle value={xlmText}>{xlmText}</Settle>}</dd></div>
                    <div><dt>Your wallet can spend</dt><dd>{funds?.state === "missing" ? "0 XLM" : spendable !== null ? `${formatXlmRounded(spendable)} XLM` : <span className="muted">{wallet.address === null ? "no wallet connected" : funds?.state === "loading" ? "reading…" : "unavailable"}</span>}</dd></div>
                    <div><dt>Wallet</dt><dd>{wallet.address === null ? <span className="muted">not connected</span> : <span className="mono">{wallet.address}</span>}</dd></div>
                  </dl>
                </>
              )}

              {wallet.address === null ? (
                <p className="hint">Your wallet signs the run. Varial (formerly Freighter), Albedo, Hana and Rabet work; set the wallet to Testnet first. No extension? Albedo runs in the browser.</p>
              ) : funds?.state === "missing" ? (
                <Notice tone="warn" title="This wallet isn't on testnet yet" action={<GetTestXlm address={wallet.address} onFunded={refreshFunds} />}>
                  It needs test XLM to save and pay a run. It's free, and it isn't real money.
                </Notice>
              ) : spendable !== null && estimate !== null && spendable < estimate ? (
                <Notice tone="warn" title="Not enough XLM to pay everyone yet" action={<GetTestXlm address={wallet.address} onFunded={refreshFunds} />}>
                  You can save the run now and top up before you pay. The testnet faucet adds 10,000 test XLM at a time.
                </Notice>
              ) : null}
              {wallet.error ? <p className="err" role="alert">{wallet.error}</p> : null}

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

              <div className="pay-actions">{buttons("summary")}</div>
              <div className="pay-reason">
                <p id="save-reason" role="status" className="hint">{reason}</p>
                {showAll && toFix > 0 ? <p className="err" role="alert">{pluralize(toFix, "thing")} to fix before saving.</p> : null}
                {claims > 0 ? <p className="hint">Claim links are shown once, on the next page. Copy them there.</p> : null}
              </div>
            </div>
          </div>
        </aside>
      </div>

      <YourRuns />

      {/* Below 1000 px: the total and the next button stay in reach until the summary itself is on screen. */}
      <div className={bar ? "paybar" : "paybar away"}>
        <div className="paybar-total">
          <span className="small muted">Prizes in total</span>
          <span className="pay-total num"><Settle value={formatUsdCents(total)}>{formatUsdCents(total)}</Settle></span>
          <span className="small muted paybar-reason" aria-hidden="true">{reason}</span>
        </div>
        {buttons("bar")}
      </div>
    </div>
  );
}
