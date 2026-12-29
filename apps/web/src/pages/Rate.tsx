import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Chip, CopyButton, Empty, Notice, Skeleton, useTitle } from "../components/ui";
import { PageHead, type How } from "../components/PageHead";
import { FieldMessage } from "../components/FieldMessage";
import { RateScale } from "../components/RateScale";
import { deployment } from "../deployment";
import { absoluteAppUrl } from "../lib/claimLinks";
import { receiptPath } from "../lib/explorer";
import { formatBps, formatRate, formatUsdCents, formatUtcDateTime, formatUtcTime, formatXlm, formatXlmRounded, groupDigits, parseUsdToCents, shortAddress } from "../lib/format";
import { marketAt, type MarketPrice } from "../lib/market";
import { getPurseClient } from "../lib/client";
import { compare, findPayment, purseRecord, rateHash, readPaymentInput, readRateHash, worthCents, type FoundPayment, type PurseRecord } from "../lib/paymentRate";

/** On the main network: Kraken moving 1.1 million of its own XLM into storage, by the names in StellarExpert's directory. */
const KRAKEN = "1c8eaef4e54f3d34e0507032f7c96ba75beff7ebd3eb09fd1ad1f972960ae8f1";

const HOW: How = {
  steps: [
    { title: "Paste a transaction", text: "A link or a hash, on the main network or testnet, whoever sent it. Nothing is signed or sent." },
    { title: "Add the dollars you were promised", text: "Leave them out to see only what the payment was worth." },
    { title: "Compare", text: "The market price is the average of real trades of XLM for USDC on Stellar's own exchange around that minute." },
  ],
  note: "A difference isn't proof of a mistake.",
};

type State =
  | { kind: "empty" }
  | { kind: "looking" }
  | { kind: "problem"; title: string; text: string; retry: boolean }
  | { kind: "answer"; payment: FoundPayment; record: PurseRecord | null; market: MarketPrice | null; cents: bigint | null };

export default function RatePage() {
  useTitle("Check a rate");
  const [tx, setTx] = useState("");
  const [usd, setUsd] = useState("");
  const [to, setTo] = useState("");
  const [txError, setTxError] = useState<string | null>(null);
  const [usdError, setUsdError] = useState<string | null>(null);
  const [state, setState] = useState<State>({ kind: "empty" });
  const latest = useRef(0);
  const txField = useRef<HTMLInputElement>(null);
  const usdField = useRef<HTMLInputElement>(null);

  const check = useCallback(async (raw: string, dollars: string, chosen: string) => {
    const turn = ++latest.current;
    const input = readPaymentInput(raw);
    if (input.kind === "secret") setTx("");
    const amount = dollars.trim() === "" ? null : parseUsdToCents(dollars);
    setTxError(input.kind === "hash" ? null : input.kind === "secret" ? "That was a secret key, so we removed it. Never paste one anywhere. Paste the transaction instead." : raw.trim() === "" ? "Paste the transaction" : "There is no transaction in this. It has 64 letters and digits, 0 to 9 and a to f");
    setUsdError(amount && !amount.ok ? amount.error : null);
    if (input.kind !== "hash" || (amount && !amount.ok)) {
      setState({ kind: "empty" });
      (input.kind !== "hash" ? txField : usdField).current?.focus();
      return;
    }
    setTo(chosen);
    setState({ kind: "looking" });
    window.history.replaceState(null, "", rateHash({ hash: input.hash, usd: dollars.trim(), to: chosen }));
    try {
      const payment = await findPayment(input.hash);
      // A payment Purse made says its own dollars and rate, so ask the contract instead of the visitor.
      const run = payment?.purse ? await getPurseClient().getRun(payment.purse.runId) : null;
      const record = payment && run ? purseRecord(run, payment) : null;
      const market = payment && (record || payment.received.length > 0) ? await marketAt(record?.at ?? payment.at) : null;
      if (turn !== latest.current) return; // something newer was asked meanwhile
      setState(
        payment === null
          ? { kind: "problem", title: "No such transaction", text: "Neither Stellar's main network nor testnet has it. Check the link. The public service keeps main network payments for about a year.", retry: false }
          : { kind: "answer", payment, record, market, cents: amount?.ok ? amount.cents : null },
      );
    } catch {
      if (turn === latest.current) setState({ kind: "problem", title: "The network didn't answer", text: "So we can't say anything about this payment yet.", retry: true });
    }
  }, []);

  // A link may carry a whole check. This runs when the page opens and when only the fragment changes.
  useEffect(() => {
    function fromLink() {
      const q = readRateHash(window.location.hash);
      if (!q) return;
      setTx(q.tx);
      setUsd(q.usd);
      void check(q.tx, q.usd, q.to);
    }
    fromLink();
    window.addEventListener("hashchange", fromLink);
    return () => window.removeEventListener("hashchange", fromLink);
  }, [check]);

  function edit(set: (v: string) => void, value: string) {
    latest.current++; // an answer for the old text is no longer an answer
    set(value);
    setState((s) => (s.kind === "empty" ? s : { kind: "empty" }));
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void check(tx, usd, "");
  }
  function tryOne(hash: string, dollars: string) {
    setTx(hash);
    setUsd(dollars);
    void check(hash, dollars, "");
  }

  const example = deployment.rateExample;
  const busy = state.kind === "looking";
  return (
    <div className="stack-lg">
      <PageHead title="Check a rate" line="See the rate behind any XLM payment, next to the market at that minute." how={HOW} />
      <div className="stack-lg narrow">

      <form className="panel" onSubmit={submit} noValidate>
        <div className="panel-body stack">
          <div className="field">
            <label htmlFor="rate-tx">Transaction</label>
            <input id="rate-tx" ref={txField} type="text" className="mono" value={tx} placeholder="https://stellar.expert/explorer/public/tx/…" autoComplete="off" autoCapitalize="off" spellCheck={false} aria-invalid={txError ? true : undefined} aria-describedby="rate-tx-help" onChange={(e) => { setTxError(null); edit(setTx, e.target.value); }} />
            {txError ? <FieldMessage id="rate-tx-help" error={txError} /> : <span id="rate-tx-help" className="hint">A link from your wallet or an explorer, or the hash. Nothing is signed or sent.</span>}
          </div>
          <div className="field">
            <label htmlFor="rate-usd">Dollars you were promised</label>
            <input id="rate-usd" ref={usdField} type="text" inputMode="decimal" className="num short-input" value={usd} placeholder="30.00" autoComplete="off" aria-invalid={usdError ? true : undefined} aria-describedby="rate-usd-help" onChange={(e) => { setUsdError(null); edit(setUsd, e.target.value); }} />
            {usdError ? <FieldMessage id="rate-usd-help" error={usdError} /> : <span id="rate-usd-help" className="hint">Leave it empty to see only what the payment was worth.</span>}
          </div>
          <div className="row">
            <button type="submit" className="btn primary" disabled={busy}>{busy ? "Checking…" : "Check the rate"}</button>
            {example ? (
              <p className="small">
                Or try <button type="button" className="btn link" onClick={() => tryOne(example.tx, example.usd)}>a $30 prize we sent at an old rate, on purpose</button> or <button type="button" className="btn link" onClick={() => tryOne(KRAKEN, "")}>Kraken moving real XLM</button>.
              </p>
            ) : null}
          </div>
        </div>
      </form>

      <section aria-label="Answer" role="status">
        {state.kind === "empty" ? (
          <Empty><p>The rate you got and the market's rate show here. Paste a transaction above.</p></Empty>
        ) : state.kind === "looking" ? (
          <div className="stack">
            <p>Looking up the payment, then every trade around that minute…</p>
            <Skeleton height={20} width="70%" />
          </div>
        ) : state.kind === "problem" ? (
          <Notice tone="warn" title={state.title} action={state.retry ? <button type="button" className="btn" onClick={() => void check(tx, usd, to)}>Try again</button> : undefined}>{state.text}</Notice>
        ) : (
          <div className="stack">
          {state.payment.hash === example?.tx ? <p><strong>This is our example, not your payment.</strong> We sent it at a two-day-old rate on purpose.</p> : state.payment.hash === KRAKEN ? <p><strong>This is our example, not your payment.</strong> It isn't a prize, so it has no promised dollars.</p> : null}
          <RateAnswer
            payment={state.payment}
            record={state.record}
            market={state.market}
            cents={state.cents}
            to={to}
            onChoose={(address) => {
              setTo(address);
              window.history.replaceState(null, "", rateHash({ hash: state.payment.hash, usd: usd.trim(), to: address }));
            }}
          />
          </div>
        )}
      </section>
      </div>
    </div>
  );
}

/** The answer for one payment, drawn from what was found. Nothing is fetched here. */
export function RateAnswer({ payment, record, market, cents: typed, to, onChoose }: { payment: FoundPayment; record: PurseRecord | null; market: MarketPrice | null; cents: bigint | null; to: string; onChoose: (address: string) => void }) {
  const { purse, received } = payment;
  const receipt = purse ? <Link to={receiptPath(purse.runId)}>receipt {purse.runId.toString()}</Link> : null;
  const claimed = purse !== null && purse.claimed !== null;
  const when = `${formatUtcDateTime(record?.at ?? payment.at)}, on ${payment.network === "public" ? "the main network" : "testnet"}`;
  if (!payment.successful) return <Notice tone="warn" title="This transaction failed">The network turned it down, so nobody received anything.</Notice>;
  if (purse && !record && received.length === 0) return <Notice tone="warn" title="Nobody was paid in this transaction">Purse was asked to pay and didn't. The reason is on {receipt}.</Notice>;
  if (payment.unreadable && received.length === 0 && !record) return <Notice tone="warn" title="Purse can't read this kind of payment">The transaction claims a claimable balance, and Horizon doesn't say how much XLM that was.</Notice>;
  if (received.length === 0 && !record) return <Notice tone="warn" title="Nobody received XLM in this transaction">Purse can only check payments made in XLM.</Notice>;

  // A claimed prize, or a payment that went only into claim links: the record names the amount.
  const whole = record && (claimed || received.length === 0) ? { to: "", stroops: record.whole.stroops } : null;
  const mine = whole ?? (received.length === 1 ? received[0] : received.find((r) => r.to === to));
  const cents = record ? (whole ? record.whole.cents : mine ? (record.accounts.get(mine.to) ?? null) : null) : typed;
  const choice =
    received.length > 1 && !whole ? (
      <div className="field">
        <label htmlFor="rate-to">This transaction paid {received.length} accounts. Which one is yours?</label>
        <select id="rate-to" value={mine?.to ?? ""} onChange={(e) => onChoose(e.target.value)}>
          <option value="" disabled>Choose an account</option>
          {received.map((r) => <option key={r.to} value={r.to}>{shortAddress(r.to)}, {formatXlm(r.stroops)} XLM</option>)}
        </select>
      </div>
    ) : null;
  if (!mine) return <div className="panel"><div className="panel-body">{choice}</div></div>;
  if (!market)
    return (
      <div className="stack">
        {choice}
        <Notice tone="warn" title={`${formatXlm(mine.stroops)} XLM, but no market price for that time`}>Too little XLM changed hands on Stellar's own exchange around {when} to say what it was worth.</Notice>
      </div>
    );

  const c = cents === null ? null : compare(cents, mine.stroops, market.price);
  const used = record?.price ?? c?.used;
  const size = c && (c.bps < 0n ? -c.bps : c.bps);
  const close = size !== null && size <= 200n;
  const gap = c && (mine.stroops > c.fair ? mine.stroops - c.fair : c.fair - mine.stroops);
  return (
    <div className={`panel answer-panel ${c && !close && c.bps < 0n ? "warn" : "ok"}`}>
      <div className="panel-body stack">
        {choice}
        {c && size !== null ? (
          <>
            <Chip tone={close || c.bps > 0n ? "ok" : "warn"}><strong>{close ? "In line with the market" : `You got ${formatBps(size)} ${c.bps < 0n ? "less" : "more"} XLM than at the market rate`}</strong></Chip>
            <p className="lead">{formatXlm(mine.stroops)} XLM for {formatUsdCents(cents)} means a rate of ${formatRate(used)} per XLM.</p>
            <RateScale used={c.used} market={market.price} />
            <dl className="figures">
              <div><dt>Rate you got</dt><dd>${formatRate(used)}{record ? <span className="meta block">recorded by the contract</span> : null}</dd></div>
              <div><dt>Market at that minute</dt><dd>${formatRate(market.price)} <span className="meta block">the shaded part is within 2% of it</span></dd></div>
              <div><dt>{formatUsdCents(cents)} at the market rate</dt><dd>{formatXlmRounded(c.fair)} XLM <span className="meta block">{formatXlmRounded(gap!)} {mine.stroops >= c.fair ? "less" : "more"} than arrived, {formatBps(size)}</span></dd></div>
            </dl>
          </>
        ) : (
          <>
            <p className="lead">{formatXlm(mine.stroops)} XLM, worth {formatUsdCents(worthCents(mine.stroops, market.price))} at that minute.</p>
            <p>XLM traded at ${formatRate(market.price)}. Add the dollars you were promised to see which rate was used.</p>
          </>
        )}
        <p>
          {record && receipt ? <><strong>This payment says its own dollars and rate</strong>, because Purse made it{claimed ? ". Both were fixed when the organizer paid, before the claim" : whole ? ". It went to claim links, so this is all of them together" : ""}. {typed !== null && typed !== cents ? `You typed ${formatUsdCents(typed)}, but the contract has ${formatUsdCents(cents)}. ` : ""}Both prices and their ages are on {receipt}.</> : <><strong>The payment itself doesn't say which rate was used.</strong> {c ? "We worked it out from the dollars you typed." : null} <Link to="/">With Purse it would</Link>.</>}
        </p>
        <p className="small muted">
          Paid {when}{payment.network === "testnet" ? ", with test money" : ""}. The market price is real: it is the average of {groupDigits(String(market.trades))} trades of XLM for USDC on Stellar's own exchange, {formatUtcTime(market.from).replace(/:\d\d UTC$/, "")} to {formatUtcTime(market.to).replace(/:\d\d UTC$/, " UTC")}, taking one USDC as one dollar.{" "}
        </p>
        <details>
          <summary>Add it up yourself</summary>
          <div className="table-wrap gap-top">
            <table aria-label="Trades around that minute" className="tight">
              <thead><tr><th scope="col">From, UTC</th><th scope="col" className="num">Trades</th><th scope="col" className="num">XLM</th><th scope="col" className="num">USDC</th></tr></thead>
              <tbody>{market.steps.map((s) => <tr key={s.at}><td>{formatUtcTime(s.at).slice(0, 5)}</td><td className="num">{groupDigits(String(s.trades))}</td><td className="num">{formatXlmRounded(s.xlm)}</td><td className="num">{formatXlmRounded(s.usd)}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="small gap-top">All the USDC divided by all the XLM is the market price above. <a href={market.url} target="_blank" rel="noreferrer noopener">The same numbers from Stellar's public service ↗</a></p>
        </details>
        {c && !close ? <p className="small">A difference isn't proof of a mistake. The rules may name another day or another price source, so ask before you call it wrong.</p> : null}
        <div><CopyButton text={() => absoluteAppUrl(`/rate${rateHash({ hash: payment.hash, usd: cents === null ? "" : formatUsdCents(cents).slice(1), to: received.length > 1 && !whole ? mine.to : "" })}`)} label="Copy link to this check" /></div>
      </div>
    </div>
  );
}
