import type { Run } from "@purse/client";
import { computeConservation, conservationText } from "../lib/conservation";
import { formatXlm } from "../lib/format";

/**
 * "Funded X XLM = paid Y + held for claims Z + returned W", read from the
 * run's on-chain state. The check mark only appears when the sums are equal;
 * a difference is shown as an error, never smoothed over.
 */
export function ConservationLine({ run }: { run: Pick<Run, "receipts" | "entries"> }) {
  const c = computeConservation(run);

  if (c.state === "empty") {
    return (
      <p className="conservation muted" data-state="empty">
        Nothing funded yet — no XLM has moved into this run.
      </p>
    );
  }

  if (c.state === "mismatch") {
    const over = c.differenceStroops > 0n;
    return (
      <div className="notice bad" role="alert" data-state="mismatch">
        <strong>Does not add up</strong>
        <div>
          {conservationText(c)}. The two sides differ by {formatXlm(over ? c.differenceStroops : -c.differenceStroops)} XLM
          ({over ? "funded is higher" : "payouts are higher"}). Do not rely on this receipt until the difference is explained.
        </div>
      </div>
    );
  }

  return (
    <p className="conservation" data-state="balanced">
      <span aria-hidden="true" style={{ color: "var(--ok)", fontWeight: 700 }}>✓</span>{" "}
      <span>{conservationText(c)}</span>
      <span className="sr-only"> — adds up</span>
    </p>
  );
}
