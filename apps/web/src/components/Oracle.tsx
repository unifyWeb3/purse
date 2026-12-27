import type { Refusal, RateProof, RateQuote } from "@purse/client";
import type { Load } from "../hooks/data";
import { describeRefusal, REFUSAL_HEADLINE, refusalPriceText, refusalTimeText } from "../lib/refusal";
import { formatAge, formatBps, formatDuration, formatRate, formatUtcTime, formatXlmPerUsd } from "../lib/format";
import { limitDuration, limitPercent, limitsText } from "../lib/limits";
import { ContractLink, Notice, Skeleton } from "./ui";

/** Live XLM/USD strip: both sources, median, limits. Missing data reads "unavailable". */
export function OracleStrip({ load, reading, onRefresh }: { load: Load<RateQuote>; reading: boolean; onRefresh: () => void }) {
  if (load.state === "loading") {
    return (
      <div className="strip" role="status" aria-label="Reading live prices">
        {["Reflector", "RedStone", "Midpoint"].map((l) => (
          <div key={l}>
            <div className="label">{l}</div>
            <Skeleton height={24} width={120} />
            <div className="meta">reading…</div>
          </div>
        ))}
      </div>
    );
  }
  if (load.state !== "ready") {
    const undeployed = load.state === "undeployed";
    return (
      <div className="strip">
        {["Reflector", "RedStone", "Midpoint"].map((l) => (
          <div key={l}>
            <div className="label">{l}</div>
            <div className="value muted">unavailable</div>
            <div className="meta">{undeployed ? "Purse isn't live on testnet yet" : "could not read prices"}</div>
          </div>
        ))}
        {!undeployed ? (
          <div>
            <div className="label">Live prices</div>
            <button type="button" className="btn small" onClick={onRefresh} disabled={reading}>
              {reading ? "Reading…" : "Retry"}
            </button>
          </div>
        ) : null}
      </div>
    );
  }
  const quote = load.data;
  if (quote.status === "fresh") {
    const p = quote.proof;
    return (
      <div className="strip" aria-label="Live XLM per USD prices">
        <div>
          <div className="label">Reflector · XLM/USD</div>
          <div className="value num">{formatRate(p.reflectorPrice)}</div>
          <div className="meta">updated {formatAge(p.observedAt, p.reflectorTs)}</div>
        </div>
        <div>
          <div className="label">RedStone · XLM/USD</div>
          <div className="value num">{formatRate(p.redstonePrice)}</div>
          <div className="meta">updated {formatAge(p.observedAt, p.redstoneTs)}</div>
        </div>
        <div>
          <div className="label">Midpoint · XLM/USD</div>
          <div className="value num">{formatRate(p.medianPrice)}</div>
          <div className="meta">$1 = {formatXlmPerUsd(p.medianPrice)} XLM</div>
        </div>
        <div>
          <div className="label">Payment stops if prices are</div>
          <div className="value" style={{ fontSize: 14 }}>{limitDuration(p.reflectorMaxAge)} / {limitDuration(p.redstoneMaxAge)} old, or {limitPercent(p.maxDivergenceBps)} apart</div>
          <div className="meta">
            gap now {formatBps(p.divergenceBps)} ·{" "}
            <button type="button" className="btn link" onClick={onRefresh} disabled={reading}>
              {reading ? "reading…" : "refresh"}
            </button>
          </div>
        </div>
      </div>
    );
  }
  const r = quote.refusal;
  const copy = describeRefusal(r);
  return (
    <div className="stack">
      <div className="strip">
        <div>
          <div className="label">Reflector · XLM/USD</div>
          <div className={`value num${r.reflectorPrice > 0n ? "" : " muted"}`}>{refusalPriceText(r.reflectorPrice)}</div>
          <div className="meta">{r.reflectorTs > 0 ? `updated ${formatAge(r.observedAt, r.reflectorTs)}` : "unavailable"}</div>
        </div>
        <div>
          <div className="label">RedStone · XLM/USD</div>
          <div className={`value num${r.redstonePrice > 0n ? "" : " muted"}`}>{refusalPriceText(r.redstonePrice)}</div>
          <div className="meta">{r.redstoneTs > 0 ? `updated ${formatAge(r.observedAt, r.redstoneTs)}` : "unavailable"}</div>
        </div>
        <div>
          <div className="label">Midpoint · XLM/USD</div>
          <div className="value muted">unavailable</div>
          <div className="meta">not used while prices are refused</div>
        </div>
        <div>
          <div className="label">Limits (age / age / gap)</div>
          <div className="value" style={{ fontSize: 16 }}>{limitsText(r)}</div>
          <div className="meta">
            <button type="button" className="btn link" onClick={onRefresh} disabled={reading}>
              {reading ? "reading…" : "check again"}
            </button>
          </div>
        </div>
      </div>
      <Notice tone="bad" title={`Prices would be refused right now — ${copy.title}`}>
        {copy.summary} Payments are paused until both prices are inside the limits.
      </Notice>
    </div>
  );
}

function limitCell(ok: boolean) {
  return <span className={ok ? "chip ok" : "chip bad"}>{ok ? "within limit" : "over limit"}</span>;
}

/** Rate proof table: both sources with contract IDs, prices, timestamps, ages and limits. */
export function RateProofTable({ proof, caption }: { proof: RateProof; caption?: string }) {
  const rAge = proof.observedAt - proof.reflectorTs;
  const sAge = proof.observedAt - proof.redstoneTs;
  return (
    <div className="stack">
      <div className="table-wrap">
        <table aria-label={caption ?? "Rate proof"} className="cards-narrow">
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col">Contract</th>
              <th scope="col" className="num">XLM/USD</th>
              <th scope="col">Updated (UTC)</th>
              <th scope="col" className="num">Age</th>
              <th scope="col">Limit</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td data-label="Source">Reflector (SEP-40)</td>
              <td data-label="Contract"><ContractLink id={proof.reflector} /></td>
              <td className="num" data-label="XLM/USD">{formatRate(proof.reflectorPrice)}</td>
              <td data-label="Updated (UTC)">{formatUtcTime(proof.reflectorTs)}</td>
              <td className="num" data-label="Age">{formatDuration(rAge)}</td>
              <td data-label="Limit"><span>{limitCell(rAge <= proof.reflectorMaxAge)} <span className="muted small">{limitDuration(proof.reflectorMaxAge)}</span></span></td>
            </tr>
            <tr>
              <td data-label="Source">RedStone adapter</td>
              <td data-label="Contract"><ContractLink id={proof.redstone} /></td>
              <td className="num" data-label="XLM/USD">{formatRate(proof.redstonePrice)}</td>
              <td data-label="Updated (UTC)">{formatUtcTime(proof.redstoneTs)}</td>
              <td className="num" data-label="Age">{formatDuration(sAge)}</td>
              <td data-label="Limit"><span>{limitCell(sAge <= proof.redstoneMaxAge)} <span className="muted small">{limitDuration(proof.redstoneMaxAge)}</span></span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        Midpoint <strong className="num">{formatRate(proof.medianPrice)}</strong> XLM/USD · limits: age {limitDuration(proof.reflectorMaxAge)} / {limitDuration(proof.redstoneMaxAge)}, gap {limitPercent(proof.maxDivergenceBps)} · observed gap {formatBps(proof.divergenceBps)}
      </p>
    </div>
  );
}

/** A refused payment as recorded on-chain or, with `live`, prices that would be refused if someone paid now. */
export function RefusalPanel({ refusal, live = false, onRetry, retrying }: { refusal: Refusal; live?: boolean; onRetry?: () => void; retrying?: boolean }) {
  const copy = describeRefusal(refusal);
  return (
    <Notice
      tone="bad"
      title={`${live ? "The contract would refuse a payment now." : REFUSAL_HEADLINE} ${copy.title}.`}
      action={onRetry ? <button type="button" className="btn" onClick={onRetry} disabled={retrying}>{retrying ? "Reading…" : "Check prices again"}</button> : undefined}
    >
      <div className="stack" style={{ marginTop: 4 }}>
        <p>{copy.summary}</p>
        <p className="small">
          Reflector {refusalPriceText(refusal.reflectorPrice)} at {refusalTimeText(refusal.reflectorTs)} · RedStone {refusalPriceText(refusal.redstonePrice)} at {refusalTimeText(refusal.redstoneTs)}
        </p>
        <p className="small">Limits in force: {limitsText(refusal)}. {copy.rule}</p>
        <p>{live ? "You can pay once both prices are inside the limits." : "No money moved. Refusal recorded on-chain."}</p>
      </div>
    </Notice>
  );
}
