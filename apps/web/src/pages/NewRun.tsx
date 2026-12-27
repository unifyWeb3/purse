import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Keypair } from "@stellar/stellar-sdk";
import type { NewEntry } from "@purse/client";
import { claimPubkeyHexForSecret } from "../lib/claim";
import { buildClaimLink, rememberClaimLink } from "../lib/claimLinks";
import { BackLink, Notice } from "../components/ui";
import { NotLive } from "../components/Layout";
import { useWallet } from "../hooks/useWallet";
import { isDeploymentReady } from "../deployment";
import { parseAddressInput } from "../lib/address";
import { createSignedPurseClient, getPurseClient } from "../lib/client";
import { formatUsdCents, formatXlm, parseUsdToCents, pluralize, quoteStroops } from "../lib/format";
import { MAX_WINNERS, hasIssues, winnerErrors, winnerWarnings, type WinnerInput, type WinnerIssues } from "../lib/winnerList";
import { ImportWinners } from "../components/ImportWinners";
import { FieldMessage } from "../components/FieldMessage";
import { useRate } from "../hooks/data";
import { useWalletFunds } from "../hooks/useWalletFunds";
import { createWalletSigner, describeSendProblem, type SendProblem, type WalletSigner } from "../lib/wallet";
import { findCreatedRun, waitForEffect } from "../lib/settle";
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

// What was typed survives a reload of this tab. No keys or claim links are in it.
const DRAFT_KEY = "purse.new-run-draft.v1";

function readDraft(): { name: string; rows: Row[] } | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "null") as { name?: unknown; rows?: unknown } | null;
    if (!d || typeof d.name !== "string" || !Array.isArray(d.rows) || d.rows.length === 0 || d.rows.length > MAX_WINNERS) return null;
    const text = (v: unknown) => (typeof v === "string" ? v : "");
    const rows = (d.rows as Partial<Row>[]).map((r): Row => ({ ...blank(), label: text(r.label), usd: text(r.usd), address: text(r.address), mode: r.mode === "claim" ? "claim" : "address", days: CLAIM_DAYS.includes(Number(r.days)) ? Number(r.days) : 7 }));
    return { name: d.name, rows };
  } catch {
    return null;
  }
}

function writeDraft(draft: { name: string; rows: Row[] } | null): void {
  try {
    if (draft) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Storage is off or full: the form still works, it just doesn't survive a reload.
  }
}

const CLAIM_DAYS = [1, 3, 7, 14, 30];

export default function NewRunPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const [draft] = useState(readDraft);
  const [name, setName] = useState(draft?.name ?? "");
  const [rows, setRows] = useState<Row[]>(() => draft?.rows ?? [blank()]);
  // A field shows its problem once it has been left, or after Save was pressed.
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [imported, setImported] = useState<string | null>(null);
  const rate = useRate();
  const { funds, refresh: refreshFunds } = useWalletFunds(wallet.address);
  useEffect(() => {
    writeDraft(name || rows.length > 1 || !untouched(rows[0]) ? { name, rows } : null);
  }, [name, rows]);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saveError, setSaveError] = useState<Pick<SendProblem, "message"> & { kind?: SendProblem["kind"] } | null>(null);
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

  function addList(winners: WinnerInput[], claimCount: number): string | null {
    const kept = rows.filter((r) => !untouched(r));
    if (kept.length + winners.length > MAX_WINNERS) return `That would make ${kept.length + winners.length} winners. A run holds at most ${MAX_WINNERS}.`;
    const added = winners.map((w): Row => ({ ...blank(), ...w }));
    const wrong = added.filter((r) => hasIssues(winnerErrors(r))).length;
    setRows([...kept, ...added]);
    setLeft((s) => new Set([...s, ...added.flatMap((r) => [`${r.key}.label`, `${r.key}.usd`, `${r.key}.address`])]));
    setImported(
      `${pluralize(added.length, "winner")} added.${claimCount > 0 ? ` ${claimCount} ${claimCount === 1 ? "has" : "have"} no address and will get a claim link.` : ""}${wrong > 0 ? ` ${wrong} ${wrong === 1 ? "needs" : "need"} fixing below.` : ""}`,
    );
    return null;
  }

  async function save() {
    setSaveError(null);
    setShowAll(true);
    if (toFix > 0) {
      // Wait for the messages to appear, then go to the first one.
      requestAnimationFrame(() => document.querySelector<HTMLElement>('main [aria-invalid="true"]')?.focus());
      return;
    }
    const trimmed = name.trim();
    const v = buildEntries(rows);

    setSaving(true);
    let signer: WalletSigner | null = null;
    const open = (runId: bigint) => {
      v.secrets.forEach((secret, index) => rememberClaimLink(runId, index, buildClaimLink(runId, index, secret)));
      writeDraft(null);
      navigate(`/run/${runId.toString()}/check`);
    };
    try {
      const address = wallet.address ?? (await wallet.connect());
      if (!address) {
        setSaveError({ message: "Connect a wallet to save the run. It signs and pays the network fee." });
        return;
      }
      const reader = getPurseClient();
      let from: bigint;
      try {
        from = (await reader.getConfig()).nextRunId;
      } catch {
        setSaveError({ message: "Can't reach Stellar testnet right now, so nothing was saved. Try again in a moment." });
        return;
      }
      try {
        signer = await createWalletSigner(address);
        const { runId, txHash } = await createSignedPurseClient(signer).createRun({ organizer: address, name: trimmed, entries: v.entries });
        recordRunTx(runId, txHash);
        open(runId);
      } catch (e) {
        const problem = describeSendProblem(e, signer?.signed ?? false, "saved");
        if (problem.kind !== "unknown") return setSaveError(problem);
        // It may still go through. Saving again could make the same run twice, so find out first.
        setConfirming(true);
        const runId = await waitForEffect(() => findCreatedRun(reader, from, address, trimmed, v.entries), { stop: () => gone.current });
        if (gone.current) return;
        if (runId !== null) open(runId);
        else setSaveError({ message: "The network never accepted this run, so nothing was saved. You can save it again." });
      }
    } finally {
      setSaving(false);
      setConfirming(false);
    }
  }

  if (!isDeploymentReady()) {
    return <div className="stack"><BackLink to="/">Runs</BackLink><h1 className="big">New payout run</h1><NotLive /></div>;
  }

  return (
    <div className="stack-lg">
      <div className="row between"><BackLink to="/">Runs</BackLink><span className="tag">testnet · your own run</span></div>
      <h1 className="big">New payout run</h1>

      <section className="panel">
        <div className="panel-body stack">
          <div className="field">
            <label htmlFor="run-name">Run name</label>
            <input id="run-name" type="text" value={name} maxLength={100} placeholder="Spring Hackathon prizes" aria-invalid={showAll && nameProblem ? true : undefined} aria-describedby="run-name-help" onChange={(e) => setName(e.target.value)} />
            <span id="run-name-help" className={showAll && nameProblem ? "err" : "hint"}>{showAll && nameProblem ? nameProblem : `${name.length}/100`}</span>
          </div>
          <fieldset style={{ border: "none", padding: 0, margin: 0 }}>
            <legend className="lbl muted small">Pay in</legend>
            <div className="radios">
              <label><input type="radio" name="asset" checked readOnly /> XLM</label>
              <label className="muted"><input type="radio" name="asset" disabled /> USDC — not yet available</label>
            </div>
          </fieldset>

          <ImportWinners onAdd={addList} />
          {imported ? <p role="status">{imported}</p> : null}

          <div>
            {rows.map((row, i) => (
              <div className="builder-row" key={row.key} role="group" aria-label={`Winner ${i + 1}`}>
                <div className="field">
                  <label htmlFor={`l${row.key}`}>Winner label</label>
                  <input id={`l${row.key}`} type="text" value={row.label} maxLength={200} placeholder={`Winner ${i + 1}`} aria-invalid={shown(row, i, "label") ? true : undefined} aria-describedby={`l${row.key}-m`} onBlur={() => leave(row.key, "label")} onChange={(e) => update(row.key, { label: e.target.value })} />
                  <FieldMessage id={`l${row.key}-m`} error={shown(row, i, "label")} warning={warnings[i].label} />
                </div>
                <div className="field">
                  <label htmlFor={`u${row.key}`}>USD amount</label>
                  <input id={`u${row.key}`} type="text" inputMode="decimal" value={row.usd} placeholder="400.00" aria-invalid={shown(row, i, "usd") ? true : undefined} aria-describedby={`u${row.key}-m`} onBlur={() => leave(row.key, "usd")} onChange={(e) => update(row.key, { usd: e.target.value })} />
                  <FieldMessage id={`u${row.key}-m`} error={shown(row, i, "usd")} />
                </div>
                <fieldset className="field plain">
                  <legend className="lbl">Destination</legend>
                  <div className="radios">
                    <label><input type="radio" name={`m${row.key}`} checked={row.mode === "address"} onChange={() => update(row.key, { mode: "address" })} /> address G… / M…</label>
                    <label><input type="radio" name={`m${row.key}`} checked={row.mode === "claim"} onChange={() => update(row.key, { mode: "claim" })} /> no wallet yet → claim link</label>
                  </div>
                  {row.mode === "address" ? (
                    <>
                      <input type="text" aria-label={`Address for winner ${i + 1}`} value={row.address} placeholder="G…" autoComplete="off" spellCheck={false} aria-invalid={shown(row, i, "address") ? true : undefined} aria-describedby={`a${row.key}-m`} onBlur={() => leave(row.key, "address")} onChange={(e) => update(row.key, { address: e.target.value })} />
                      <FieldMessage id={`a${row.key}-m`} error={shown(row, i, "address")} warning={warnings[i].address} />
                    </>
                  ) : (
                    <div className="row">
                      <label className="muted small" htmlFor={`d${row.key}`}>Claim within</label>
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
            <div className="row">
              <button type="button" className="btn" onClick={() => setRows((rs) => [...rs, blank()])} disabled={rows.length >= MAX_WINNERS}>+ Add winner</button>
              {rows.length >= MAX_WINNERS ? <span className="muted small">A run holds at most {MAX_WINNERS} winners.</span> : null}
            </div>
          </div>

          <dl className="summary" aria-label="Summary">
            <div><dt>Winners</dt><dd>{rows.length}{claims > 0 ? <span className="muted"> · {pluralize(claims, "claim link")}</span> : null}</dd></div>
            <div><dt>Prizes</dt><dd className="num">{formatUsdCents(total)}{uncounted > 0 && total > 0n ? <span className="muted"> · {uncounted} without a valid amount</span> : null}</dd></div>
            <div><dt>At today's price</dt><dd className="num">{estimate !== null ? `about ${formatXlm(estimate, 2)} XLM` : rate.load.state === "loading" ? "reading…" : "unavailable"}</dd></div>
            <div><dt>Your wallet can spend</dt><dd className="num">{wallet.address === null ? "not connected" : funds?.state === "loading" ? "reading…" : funds?.state === "missing" ? "0 XLM" : spendable !== null ? `${formatXlm(spendable, 2)} XLM` : "unavailable"}</dd></div>
          </dl>
          <p className="muted small">Saving pays nobody. You check the addresses next, and the price is read again when you pay.</p>

          {wallet.address === null ? (
            <Notice tone="accent" title="Connect a wallet to save" action={<button type="button" className="btn" onClick={() => void wallet.connect()} disabled={wallet.busy}>{wallet.busy ? "Connecting…" : "Connect wallet"}</button>}>
              Saving writes the run to testnet and is signed by your wallet. Works with Varial (formerly Freighter), Albedo, Hana and Rabet. Set the wallet to Testnet first. No extension? Choose Albedo, it runs in the browser.
            </Notice>
          ) : funds?.state === "missing" ? (
            <Notice tone="warn" title="This wallet isn't on testnet yet" action={<GetTestXlm address={wallet.address} onFunded={refreshFunds} />}>
              It needs test XLM to save and pay a run. It's free, and it isn't real money.
            </Notice>
          ) : spendable !== null && estimate !== null && spendable < estimate ? (
            <Notice tone="warn" title="Not enough XLM to pay everyone yet">You can save the run now and top up before you pay.</Notice>
          ) : (
            <p className="muted small">Organizer wallet: <span className="mono">{wallet.address}</span></p>
          )}
          {wallet.error ? <p className="err" role="alert">{wallet.error}</p> : null}
          <p className="muted small">Everything in a run is public and can't be deleted: its name, labels, amounts, addresses, your wallet's address, and when each prize was paid or claimed. Use nicknames, not real names.</p>
          {confirming ? (
            <Notice tone="warn" title="Checking whether the run was saved">
              The network was slow to answer. Keep this page open: it opens the run as soon as it appears, or tells you it's safe to save again. This takes at most 6 minutes.
            </Notice>
          ) : null}
          {saveError ? (
            <Notice tone="bad" title="Run not saved" action={saveError.kind === "no-account" && wallet.address ? <GetTestXlm address={wallet.address} onFunded={() => { setSaveError(null); refreshFunds(); }} /> : undefined}>
              {saveError.message}
            </Notice>
          ) : null}
          <div className="row">
            <button type="button" className="btn primary" onClick={() => void save()} disabled={saving}>{confirming ? "Checking…" : saving ? "Saving…" : "Save run"}</button>
            {showAll && toFix > 0 ? (
              <span className="err" role="alert">{pluralize(toFix, "thing")} to fix above before saving.</span>
            ) : claims > 0 ? (
              <span className="muted small">Claim links are shown once on the next page. Copy them there.</span>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
