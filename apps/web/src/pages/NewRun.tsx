import { useState } from "react";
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
import { createSignedPurseClient } from "../lib/client";
import { formatUsdCents, parseUsdToCents, pluralize } from "../lib/format";
import { createWalletSigner, describeWalletError } from "../lib/wallet";
import { recordRunTx } from "../lib/txstore";

interface Row {
  key: number;
  label: string;
  usd: string;
  mode: "address" | "claim";
  address: string;
  days: number;
}

interface RowErrors { label?: string; usd?: string; address?: string }

let nextKey = 1;
const blank = (): Row => ({ key: nextKey++, label: "", usd: "", mode: "address", address: "", days: 7 });

export function validateRows(rows: Row[]): { errors: Record<number, RowErrors>; entries: NewEntry[]; secrets: Map<number, string>; totalCents: bigint } {
  const errors: Record<number, RowErrors> = {};
  const entries: NewEntry[] = [];
  const secrets = new Map<number, string>();
  let total = 0n;
  const now = Math.floor(Date.now() / 1000);
  rows.forEach((row, index) => {
    const err: RowErrors = {};
    const label = row.label.trim();
    if (!label) err.label = "Add a label";
    const usd = parseUsdToCents(row.usd);
    if (!usd.ok) err.usd = usd.error;
    let destination: NewEntry["destination"] | null = null;
    if (row.mode === "claim") {
      const secret = Keypair.random().secret();
      secrets.set(index, secret);
      destination = { kind: "claim", pubkeyHex: claimPubkeyHexForSecret(secret) };
    } else {
      const parsed = parseAddressInput(row.address);
      if (parsed.ok) destination = parsed.destination;
      else err.address = parsed.error;
    }
    if (err.label || err.usd || err.address) {
      errors[row.key] = err;
      return;
    }
    if (usd.ok && destination) {
      total += usd.cents;
      entries.push({
        label,
        usdCents: usd.cents,
        destination,
        ...(destination.kind === "claim" ? { deadline: now + row.days * 86400 } : {}),
      });
    }
  });
  return { errors, entries, secrets, totalCents: total };
}

export default function NewRunPage() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const [name, setName] = useState("");
  const [rows, setRows] = useState<Row[]>(() => [blank()]);
  const [errors, setErrors] = useState<Record<number, RowErrors>>({});
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const liveTotal = rows.reduce((sum, r) => {
    const p = parseUsdToCents(r.usd);
    return p.ok ? sum + p.cents : sum;
  }, 0n);

  function update(key: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setErrors((e) => (e[key] ? { ...e, [key]: {} } : e));
  }

  async function save() {
    setSaveError(null);
    const trimmed = name.trim();
    const nameProblem = !trimmed ? "Give the run a name" : trimmed.length > 100 ? "Use at most 100 characters" : null;
    setNameError(nameProblem);
    const v = validateRows(rows);
    setErrors(v.errors);
    if (nameProblem || Object.keys(v.errors).length > 0 || v.entries.length === 0) return;

    setSaving(true);
    try {
      const address = wallet.address ?? (await wallet.connect());
      if (!address) {
        setSaveError("Connect a wallet to save the run — it signs and pays the network fee.");
        return;
      }
      const client = createSignedPurseClient(await createWalletSigner(address));
      const { runId, txHash } = await client.createRun({ organizer: address, name: trimmed, entries: v.entries });
      recordRunTx(runId, txHash);
      v.secrets.forEach((secret, index) => rememberClaimLink(runId, index, buildClaimLink(runId, index, secret)));
      navigate(`/run/${runId.toString()}/check`);
    } catch (e) {
      setSaveError(describeWalletError(e, "sign").replace("paid", "saved"));
    } finally {
      setSaving(false);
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
            <input id="run-name" type="text" value={name} maxLength={100} aria-invalid={nameError ? true : undefined} onChange={(e) => { setName(e.target.value); setNameError(null); }} />
            <span className="hint">{name.length}/100</span>
            {nameError ? <span className="err">{nameError}</span> : null}
          </div>
          <fieldset style={{ border: "none", padding: 0, margin: 0 }}>
            <legend className="lbl muted small">Pay in</legend>
            <div className="radios">
              <label><input type="radio" name="asset" checked readOnly /> XLM</label>
              <label className="muted"><input type="radio" name="asset" disabled /> USDC — not yet available</label>
            </div>
          </fieldset>

          <div>
            {rows.map((row, i) => (
              <div className="builder-row" key={row.key}>
                <div className="field">
                  <label htmlFor={`l${row.key}`}>Winner label</label>
                  <input id={`l${row.key}`} type="text" value={row.label} placeholder={`Winner ${i + 1}`} aria-invalid={errors[row.key]?.label ? true : undefined} onChange={(e) => update(row.key, { label: e.target.value })} />
                  {errors[row.key]?.label ? <span className="err">{errors[row.key]?.label}</span> : null}
                </div>
                <div className="field">
                  <label htmlFor={`u${row.key}`}>USD amount</label>
                  <input id={`u${row.key}`} type="text" inputMode="decimal" value={row.usd} placeholder="400.00" aria-invalid={errors[row.key]?.usd ? true : undefined} onChange={(e) => update(row.key, { usd: e.target.value })} />
                  {errors[row.key]?.usd ? <span className="err">{errors[row.key]?.usd}</span> : null}
                </div>
                <div className="field">
                  <span className="lbl">Destination</span>
                  <div className="radios">
                    <label><input type="radio" name={`m${row.key}`} checked={row.mode === "address"} onChange={() => update(row.key, { mode: "address" })} /> address G… / M…</label>
                    <label><input type="radio" name={`m${row.key}`} checked={row.mode === "claim"} onChange={() => update(row.key, { mode: "claim" })} /> no wallet yet → claim link</label>
                  </div>
                  {row.mode === "address" ? (
                    <>
                      <input type="text" aria-label={`Address for winner ${i + 1}`} value={row.address} spellCheck={false} aria-invalid={errors[row.key]?.address ? true : undefined} onChange={(e) => update(row.key, { address: e.target.value })} />
                      {errors[row.key]?.address ? <span className="err">{errors[row.key]?.address}</span> : null}
                    </>
                  ) : (
                    <div className="row">
                      <label className="muted small" htmlFor={`d${row.key}`}>Claim within</label>
                      <select id={`d${row.key}`} style={{ width: "auto" }} value={row.days} onChange={(e) => update(row.key, { days: Number(e.target.value) })}>
                        {[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} {d === 1 ? "day" : "days"}</option>)}
                      </select>
                    </div>
                  )}
                </div>
                <div className="field">
                  <span className="lbl">&nbsp;</span>
                  <button type="button" className="btn small" aria-label={`Remove winner ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((r) => r.key !== row.key))}>×</button>
                </div>
              </div>
            ))}
            <button type="button" className="btn" onClick={() => setRows((rs) => [...rs, blank()])} disabled={rows.length >= 50}>+ Add winner</button>
          </div>

          <p className="muted small">The run name, winner labels and amounts are public and can't be deleted. Use nicknames, not real names.</p>

          <p aria-live="polite">{pluralize(rows.length, "winner")} · total <strong className="num">{formatUsdCents(liveTotal)}</strong></p>

          {wallet.address === null ? (
            <Notice tone="accent" title="Wallet needed to save">
              Saving writes the run to testnet and is signed by your wallet. Works with Varial (formerly Freighter), Albedo, Hana and Rabet.
            </Notice>
          ) : (
            <p className="muted small">Organizer wallet: <span className="mono">{wallet.address}</span></p>
          )}
          {wallet.error ? <p className="err" role="alert">{wallet.error}</p> : null}
          {saveError ? <Notice tone="bad" title="Run not saved">{saveError}</Notice> : null}
          <div className="row">
            <button type="button" className="btn primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save run"}</button>
            <span className="muted small">Claim links are shown once on the next page — copy them there.</span>
          </div>
        </div>
      </section>
    </div>
  );
}
