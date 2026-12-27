import type { ReactNode } from "react";
import type { Refusal, RateProof, RateQuote } from "@purse/client";
import type { Load } from "../hooks/data";
import { describeRefusal, REFUSAL_HEADLINE, refusalPriceText, refusalTimeText } from "../lib/refusal";
import { formatAge, formatBps, formatDuration, formatRate, formatXlmPerUsd } from "../lib/format";
import { limitDuration, limitPercent, limitsText } from "../lib/limits";
import { ContractLink, Notice, Skeleton } from "./ui";

/** The two live prices and what the contract would do with them. Missing data reads "unavailable". */
export function LivePrices({ load, reading, onRefresh }: { load: Load<RateQuote>; reading: boolean; onRefresh: () => void }) {
  const quote = load.state === "ready" ? load.data : null;
  const waiting = load.state === "loading";
  const q = quote?.status === "fresh" ? quote.proof : quote?.refusal;
  const unavailable = <span className="muted">unavailable</span>;
  const price = (value: bigint | undefined, ts: number | undefined) =>
    waiting ? (
      <dd><Skeleton height={26} width={120} /></dd>
    ) : !q || !value || !ts ? (
      <dd>{unavailable}</dd>
    ) : (
      <dd>${formatRate(value)} <span className="meta block">updated {formatAge(q.observedAt, ts)}</span></dd>
    );
  return (
    <div className="stack">
      <dl className="figures" aria-label="Live XLM prices">
        <div><dt>Reflector</dt>{price(q?.reflectorPrice, q?.reflectorTs)}</div>
        <div><dt>RedStone</dt>{price(q?.redstonePrice, q?.redstoneTs)}</div>
        <div>
          <dt>Used for a payment now</dt>
          {waiting ? <dd><Skeleton height={26} width={120} /></dd> : quote?.status === "fresh" ? (
            <dd>${formatRate(quote.proof.medianPrice)} <span className="meta block">the midpoint, so $1 = {formatXlmPerUsd(quote.proof.medianPrice)} XLM</span></dd>
          ) : (
            <dd>{unavailable} <span className="meta block">{quote ? "these prices would be refused" : "the prices could not be read"}</span></dd>
          )}
        </div>
      </dl>
      {quote?.status === "refused" ? (
        <Notice tone="bad" title={`Payments are paused right now: ${describeRefusal(quote.refusal).title}`}>{describeRefusal(quote.refusal).summary}</Notice>
      ) : null}
      <p className="small muted">
        Prices per XLM in US dollars, live from testnet.{quote?.status === "fresh" ? ` They are ${formatBps(quote.proof.divergenceBps)} apart.` : ""}{" "}
        <button type="button" className="btn link small" onClick={onRefresh} disabled={reading}>{reading ? "Reading…" : "Read again"}</button>
      </p>
    </div>
  );
}

export interface RateRow {
  proof: RateProof;
  /** "Round 1" when there are several; a single payment needs no name. */
  name?: string;
  detail?: ReactNode;
}

/** Both prices, their ages and limits, and the midpoint: one line per payment, or one for the live rate. */
export function RateTable({ rows, label }: { rows: RateRow[]; label: string }) {
  const source = rows[0].proof;
  const named = rows.some((r) => r.name);
  const price = (value: bigint, ts: number, p: RateProof, maxAge: number) => (
    <span>
      ${formatRate(value)}
      <span className="block small muted">{formatDuration(p.observedAt - ts)} old, limit {formatDuration(maxAge)}</span>
    </span>
  );
  return (
    <div className="stack">
      <div className="table-wrap">
        <table aria-label={label} className="cards-narrow">
          <thead>
            <tr>
              {named ? <th scope="col">Payment</th> : null}
              <th scope="col" className="num">Reflector</th>
              <th scope="col" className="num">RedStone</th>
              <th scope="col" className="num">Apart</th>
              <th scope="col" className="num">Midpoint, per XLM</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {named ? <td data-label="Payment" className="lead-cell alone">{r.name}{r.detail ? <span className="block small muted">{r.detail}</span> : null}</td> : null}
                <td className="num" data-label="Reflector">{price(r.proof.reflectorPrice, r.proof.reflectorTs, r.proof, r.proof.reflectorMaxAge)}</td>
                <td className="num" data-label="RedStone">{price(r.proof.redstonePrice, r.proof.redstoneTs, r.proof, r.proof.redstoneMaxAge)}</td>
                <td className="num" data-label="Apart"><span>{formatBps(r.proof.divergenceBps)}<span className="block small muted">limit {limitPercent(r.proof.maxDivergenceBps)}</span></span></td>
                <td className="num" data-label="Midpoint"><strong>${formatRate(r.proof.medianPrice)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">
        Read by the contract from Reflector <ContractLink id={source.reflector} /> and RedStone <ContractLink id={source.redstone} />. Over any limit, it pays nobody.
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
      <p>{copy.summary} {live ? "You can pay once both prices are inside the limits." : "No money moved. The refusal is recorded on-chain."}</p>
      <p className="small gap-top">
        Reflector {refusalPriceText(refusal.reflectorPrice)} at {refusalTimeText(refusal.reflectorTs)}. RedStone {refusalPriceText(refusal.redstonePrice)} at {refusalTimeText(refusal.redstoneTs)}.
        Limits in force: {limitsText(refusal)}. {copy.rule}
      </p>
    </Notice>
  );
}

/** The limits in words, for places without a price at hand. */
export function limitsSentence(limits: { reflectorMaxAgeSec: number; redstoneMaxAgeSec: number; maxDivergenceBps: number }): string {
  return `If Reflector is older than ${limitDuration(limits.reflectorMaxAgeSec)}, RedStone is older than ${limitDuration(limits.redstoneMaxAgeSec)}, or they are more than ${limitPercent(limits.maxDivergenceBps)} apart, nobody is paid.`;
}
