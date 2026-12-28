import { useEffect, useState } from "react";
import type { Receipt } from "@purse/client";
import { apartBps, marketAt, type MarketPrice } from "../lib/market";
import { formatBps, formatRate, groupDigits } from "../lib/format";

type Look = "looking" | "unanswered" | MarketPrice | null;

/** What XLM traded for on the main network when this receipt was paid. The contract never saw this price. */
export function MarketCheck({ receipts }: { receipts: Receipt[] }) {
  // Every round has its own rate; the last one is enough to compare, and it is the one people ask about.
  const last = receipts[receipts.length - 1].rate;
  const [look, setLook] = useState<Look>("looking");
  useEffect(() => {
    let current = true;
    marketAt(last.observedAt).then((m) => current && setLook(m), () => current && setLook("unanswered"));
    return () => {
      current = false;
    };
  }, [last.observedAt]);
  return <MarketLine look={look} paid={last.medianPrice} rounds={receipts.length} />;
}

export function MarketLine({ look, paid, rounds }: { look: Look; paid: bigint; rounds: number }) {
  if (look === "looking") return <p className="small muted">Looking up what XLM really traded for at that minute…</p>;
  if (look === "unanswered" || look === null)
    return <p className="small muted">{look === null ? "Too little XLM changed hands on the main network then to compare with." : "The main network's trades couldn't be read just now."} The receipt doesn't depend on it.</p>;
  const apart = apartBps(paid, look.price);
  const size = apart < 0n ? -apart : apart;
  return (
    <p>
      <strong>A price the contract never saw {size <= 200n ? "agrees within" : "is further off:"} {formatBps(size)}.</strong> XLM traded at ${formatRate(look.price)} on Stellar's main network {rounds > 1 ? "when the last round was paid" : "in the same minutes"}, the average of {groupDigits(String(look.trades))} real trades. <a href={look.url} target="_blank" rel="noreferrer noopener" className="nowrap">See them ↗</a>
    </p>
  );
}
