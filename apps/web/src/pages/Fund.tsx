import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { Run } from "@purse/client";
import { GetTestXlm } from "../components/GetTestXlm";
import { QrCode } from "../components/QrCode";
import { RunGate } from "../components/RunGate";
import { AccountLink, BackLink, Chip, CopyButton, Notice, Settle, Skeleton, useTitle } from "../components/ui";
import { useRate } from "../hooks/data";
import { useWalletFunds } from "../hooks/useWalletFunds";
import { runName } from "../lib/entryView";
import { receiptPath } from "../lib/explorer";
import { formatRate, formatUsdCents, formatXlmRounded, pluralize } from "../lib/format";
import { canPay, fundingNeed, NOTHING_SEEN, payLink, PRICE_ROOM_PERCENT, shortfall, watchBalance, type Seen } from "../lib/funding";

const WATCH_MS = 5_000;

/** What the organizer's wallet needs before a run can be paid, and how someone else can send it. */
export function Fund({ run }: { run: Run }) {
  useTitle(`Add funds, run ${run.id}`);
  const rate = useRate(60_000);
  const { funds, refresh } = useWalletFunds(run.organizer);
  useEffect(() => {
    const timer = window.setInterval(() => !document.hidden && refresh(), WATCH_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const has = funds?.state === "ready" ? funds.spendable : funds?.state === "missing" ? 0n : null;
  // Money that lands while the page is open.
  const [seen, setSeen] = useState<Seen>(NOTHING_SEEN);
  const now = watchBalance(seen, has);
  if (now !== seen) setSeen(now);
  const { arrived } = now;

  const median = rate.load.state === "ready" && rate.load.data.status === "fresh" ? rate.load.data.proof.medianPrice : null;
  const need = median === null ? null : fundingNeed(run, median);
  const missing = need === null || has === null ? null : canPay(need, has) ? 0n : shortfall(need.total, has);
  const unpaidCents = run.entries.filter((e) => e.status === "pending").reduce((sum, e) => sum + e.usdCents, 0n);
  const xlm = (stroops: bigint) => `${formatXlmRounded(stroops)} XLM`;
  const reading = <span className="muted">reading…</span>;
  const unavailable = <span className="muted">unavailable</span>;

  if (unpaidCents === 0n) {
    return (
      <div className="stack">
        <h1 className="big">Nothing left to fund</h1>
        <p>Every winner in this run is paid. <Link to={receiptPath(run.id)}>Open the receipt</Link>.</p>
      </div>
    );
  }
  const amount = missing !== null && missing > 0n ? missing : null;
  const link = amount === null ? null : payLink(run.organizer, amount, `Prizes for ${runName(run)}, Purse run ${run.id}`);

  return (
    <div className="stack-lg">
      <div>
        <h1 className="big">Add funds</h1>
        <p className="muted">{runName(run)}. {pluralize(run.entries.filter((e) => e.status === "pending").length, "winner")} still to be paid, {formatUsdCents(unpaidCents)}.</p>
      </div>
      <div className="receive-grid">
        <section className="panel" aria-labelledby="need-h">
          <div className="panel-body stack">
            <div>
              <h2 id="need-h" className="muted small">{missing === 0n ? "The wallet has enough" : "Still needed"}</h2>
              <div className="figure num" role="status">
                {missing !== null ? <Settle value={xlm(missing)}>{missing === 0n ? <Chip tone="ok">Ready to pay</Chip> : xlm(missing)}</Settle> : rate.load.state === "loading" || funds?.state === "loading" ? <Skeleton width={220} height={44} /> : unavailable}
              </div>
            </div>
            <dl className="facts">
              <div><dt>Prizes</dt><dd className="num">{need ? <>{xlm(need.prizes)}<span className="block small muted">at ${formatRate(median!)} per XLM, live</span></> : rate.load.state === "loading" ? reading : unavailable}</dd></div>
              <div><dt>Room</dt><dd className="num">{need ? xlm(need.room) : "…"}<span className="block small muted">{PRICE_ROOM_PERCENT.toString()}% in case the price moves, and 5 XLM for network fees. What isn't used stays in the wallet</span></dd></div>
              <div><dt>Needed in all</dt><dd className="num">{need ? <strong>{xlm(need.total)}</strong> : "…"}</dd></div>
              <div><dt>Wallet has</dt><dd className="num">{has !== null ? <Settle value={xlm(has)}>{xlm(has)}</Settle> : funds?.state === "unavailable" ? unavailable : reading}</dd></div>
              {amount !== null && has !== null ? <div><dt>After this</dt><dd className="num">{xlm(has + amount)}</dd></div> : null}
            </dl>
            {rate.load.state === "ready" && rate.load.data.status === "refused" ? <Notice tone="warn" title="The prices are outside the limits right now">Nobody can be paid until both are fresh again, so the amount can't be worked out.</Notice> : null}
            {arrived > 0n ? <Notice tone="ok" title={`${xlm(arrived)} arrived`}>This page saw it land. It keeps watching.</Notice> : null}
            {missing === 0n ? <Link to={`/run/${run.id}/pay`} className="btn primary">Go on to pay</Link> : <p className="small muted">This page looks at the wallet every few seconds.</p>}
          </div>
        </section>

        <section className="panel" aria-labelledby="send-h">
          <div className="panel-body stack">
            <h2 id="send-h" className="h2">Send XLM to the organizer</h2>
            <p>The money goes to the organizer's own wallet, <AccountLink address={run.organizer} />. Purse doesn't hold it and can't return it, so send it only to someone you trust to pay these prizes.</p>
            {link ? (
              <div className="row start">
                <QrCode text={link} label={`QR code: pay ${xlm(amount!)} to the organizer`} size={176} />
                <div className="stack grow">
                  <a className="btn primary" href={link}>Open in a wallet app</a>
                  <p className="small muted">It asks you to send {xlm(amount!)}. For a wallet that opens Stellar pay links (SEP-7). Nothing happens if you don't have one: copy the address instead.</p>
                </div>
              </div>
            ) : null}
            <div className="field">
              <span className="lbl">Organizer's address, on Stellar testnet</span>
              <span className="mono">{run.organizer}</span>
            </div>
            <div className="row">
              <CopyButton text={run.organizer} label="Copy address" small={false} />
              {link ? <CopyButton text={link} label="Copy pay link" small={false} /> : null}
            </div>
            <div className="rule choose stack">
              <p>On testnet the money is free:</p>
              <GetTestXlm address={run.organizer} onFunded={refresh} />
              <p className="small muted">Each press adds about 10,000 test XLM to the organizer's wallet.</p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export default function FundPage() {
  const { runId } = useParams();
  return (
    <div className="stack">
      <BackLink to={`/run/${runId}/check`}>Address check</BackLink>
      <RunGate param={runId}>{(run) => <Fund run={run} />}</RunGate>
    </div>
  );
}
