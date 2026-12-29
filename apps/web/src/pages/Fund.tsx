import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { Run } from "@purse/client";
import { GetTestXlm } from "../components/GetTestXlm";
import { QrCode } from "../components/QrCode";
import { RunGate } from "../components/RunGate";
import { AccountLink, BackLink, Chip, CopyButton, Empty, Notice, Settle, Skeleton, useTitle } from "../components/ui";
import { PageHead, type How } from "../components/PageHead";
import { PageSkeleton } from "../components/Skeletons";
import { useRate } from "../hooks/data";
import { useWalletFunds } from "../hooks/useWalletFunds";
import { runName } from "../lib/entryView";
import { receiptPath } from "../lib/explorer";
import { formatRate, formatUsdCents, formatXlmRounded, pluralize } from "../lib/format";
import { canPay, fundingNeed, NOTHING_SEEN, payLink, PRICE_ROOM_PERCENT, shortfall, watchBalance, type Seen } from "../lib/funding";

const WATCH_MS = 5_000;

const HOW: How = {
  steps: [
    { title: "See what is needed", text: "The prizes at the live price, room in case it moves, and network fees." },
    { title: "Send it", text: "Anyone can: with the pay link, the QR code or the address." },
    { title: "Pay the winners", text: "This page sees the money land." },
  ],
};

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

  const waiting = run.entries.filter((e) => e.status === "pending").length;
  if (unpaidCents === 0n) {
    return (
      <div className="stack-lg">
        <PageHead title="Add funds" line={`${runName(run)}. Nothing is left to fund.`} how={HOW} />
        <Empty>
          <p>Every winner in this run is paid.</p>
          <div><Link to={receiptPath(run.id)} className="btn primary">Open the receipt</Link></div>
        </Empty>
      </div>
    );
  }
  const amount = missing !== null && missing > 0n ? missing : null;
  const link = amount === null ? null : payLink(run.organizer, amount, `Prizes for ${runName(run)}, Purse run ${run.id}`);

  return (
    <div className="stack-lg">
      <PageHead title="Add funds" line={`${runName(run)}. ${pluralize(waiting, "winner")} still to be paid, ${formatUsdCents(unpaidCents)}.`} how={HOW} />
      {/* The summary comes first for a phone and a screen reader; on a wide screen it stands on the right. */}
      <div className="pay-grid sum-first">
        <aside className="pay-aside" aria-label="What the wallet needs">
          <div className="panel pay-summary">
            <div className="panel-body stack">
              <div>
                <p className="small muted">{missing === 0n ? "The wallet has enough" : "Still needed"}</p>
                <div className="pay-total num" role="status">
                  {missing !== null ? <Settle value={xlm(missing)}>{missing === 0n ? <Chip tone="ok">Ready to pay</Chip> : xlm(missing)}</Settle> : rate.load.state === "loading" || funds?.state === "loading" ? <Skeleton width={220} height={44} /> : <span className="muted">unavailable</span>}
                </div>
              </div>
              <dl className="summary-list">
                <div><dt>Prizes</dt><dd className="num">{need ? xlm(need.prizes) : rate.load.state === "loading" ? reading : unavailable}</dd></div>
                <div><dt>Room</dt><dd className="num">{need ? xlm(need.room) : "…"}</dd></div>
                <div><dt>Needed in all</dt><dd className="num">{need ? xlm(need.total) : "…"}</dd></div>
                <div><dt>Wallet has</dt><dd className="num">{has !== null ? <Settle value={xlm(has)}>{xlm(has)}</Settle> : funds?.state === "unavailable" ? unavailable : reading}</dd></div>
                {amount !== null && has !== null ? <div><dt>After this</dt><dd className="num">{xlm(has + amount)}</dd></div> : null}
              </dl>
              <p className="hint">{need ? `Priced at $${formatRate(median!)} per XLM, live. ` : ""}Room is {PRICE_ROOM_PERCENT.toString()}% in case the price moves, and 5 XLM for network fees. What isn't used stays in the wallet.</p>
              {rate.load.state === "ready" && rate.load.data.status === "refused" ? <Notice tone="warn" title="The prices are outside the limits right now">Nobody can be paid until both are fresh again, so the amount can't be worked out.</Notice> : null}
              {arrived > 0n ? <Notice tone="ok" title={`${xlm(arrived)} arrived`}>This page saw it land. It keeps watching.</Notice> : null}
              <div className="pay-actions">
                {missing === 0n ? (
                  <Link to={`/run/${run.id}/pay`} className="btn primary">Go on to pay</Link>
                ) : link ? (
                  <a className="btn primary" href={link}>Send {xlm(amount!)} from a wallet app</a>
                ) : (
                  <button type="button" className="btn primary" disabled aria-describedby="fund-reason">Go on to pay</button>
                )}
              </div>
              <p id="fund-reason" className="hint">
                {missing === 0n ? "Nothing is paid until you sign on the next page." : link ? "For a wallet that opens Stellar pay links (SEP-7). If nothing happens, copy the address instead." : funds?.state === "unavailable" || rate.load.state === "error" || (rate.load.state === "ready" && median === null) ? "The amount can't be worked out just now." : "Reading the balance and the price…"}{missing !== 0n ? " This page looks at the wallet every few seconds." : ""}
              </p>
            </div>
          </div>
        </aside>

        <section className="panel pay-main" aria-labelledby="send-h">
          <div className="panel-body stack">
            <h2 id="send-h">Send XLM to the organizer</h2>
            <p>The money goes to the organizer's own wallet, <AccountLink address={run.organizer} />. Purse doesn't hold it and can't return it, so send it only to someone you trust to pay these prizes.</p>
            {link ? <QrCode text={link} label={`QR code: pay ${xlm(amount!)} to the organizer`} size={176} /> : null}
            <div className="field">
              <span className="lbl">Organizer's address, on Stellar testnet</span>
              <span className="mono">{run.organizer}</span>
            </div>
            <div className="row">
              <CopyButton text={run.organizer} label="Copy address" />
              {link ? <CopyButton text={link} label="Copy pay link" /> : null}
            </div>
            <div className="rule choose stack">
              <p>On testnet the money is free. Each press adds about 10,000 test XLM to the organizer's wallet.</p>
              <GetTestXlm address={run.organizer} onFunded={refresh} />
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
      <BackLink to={`/run/${runId}/check`}>Check addresses</BackLink>
      <RunGate param={runId} skeleton={<PageSkeleton title="Add funds" />}>{(run) => <Fund run={run} />}</RunGate>
    </div>
  );
}
