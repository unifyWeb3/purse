import { useMemo, useState } from "react";
import type { Run } from "@purse/client";
import { deployment } from "../deployment";
import { useRunBytes } from "../hooks/useRunBytes";
import { formatXlm } from "../lib/format";
import { tamperedCopy, verifyReceipt } from "../lib/verifyReceipt";
import { Seal } from "./Seal";
import { SecurityPaper } from "./SecurityPaper";

const ONE_XLM = 10_000_000n;

/** Recomputes the receipt in the visitor's browser, and can show an altered copy failing. */
export function CheckReceipt({ run, title = "Check this receipt" }: { run: Run; title?: string }) {
  const [altered, setAltered] = useState(false);
  const bytes = useRunBytes(run);
  const shown = useMemo(() => (altered ? tamperedCopy(run, ONE_XLM) : run), [run, altered]);
  const first = run.receipts[0]?.payouts[0];
  if (!first) return null;

  const checks = verifyReceipt(shown, deployment, bytes);
  checks.sort((a, b) => Number(a.ok) - Number(b.ok)); // what failed comes first
  const failed = checks.filter((c) => !c.ok).length;
  const firstWinner = run.entries.find((e) => e.index === first.entryIndex)?.label ?? "the first winner";

  return (
    <section className="proof panel" aria-labelledby="verify-h">
      <div className="proof-paper" aria-hidden="true">
        <SecurityPaper altered={altered} />
        <Seal key={String(altered)} run={shown} size={256} altered={altered} draw />
        <p className="proof-row num">
          <span>{firstWinner}</span>
          <span>
            <strong>{formatXlm(shown.receipts[0].payouts[0].stroops)} XLM</strong>
            {altered ? <span className="was">recorded: {formatXlm(first.stroops)}</span> : null}
          </span>
        </p>
      </div>
      <div className="proof-text stack">
        <h2 id="verify-h" className="h2">{title}</h2>
        <p>The seal is drawn from what was paid: the winners, the amounts and the prices. Anyone can draw one, so compare a copy you were sent with the receipt's own page.</p>
        <p role="status">
          <strong className={failed === 0 ? undefined : "err-text"}>
            {failed === 0 ? `All ${checks.length} checks pass.` : `${failed} of ${checks.length} checks fail.`}
          </strong>{" "}
          {altered
            ? `This copy gives ${firstWinner} 1 XLM too much. Only this page changed it; the contract's record is untouched.`
            : "Your browser just recomputed every number from what the contract stored."}
        </p>
        <button type="button" className="btn no-print" onClick={() => setAltered((a) => !a)} aria-pressed={altered}>
          {altered ? "Back to the real receipt" : "Try an altered copy"}
        </button>
        {/* Opened by hand, or by itself when something is wrong. */}
        <details key={String(altered)} open={failed > 0}>
          <summary>What was checked</summary>
          <ul className="checks">
            {checks.map((c) => (
              <li key={c.label} className={c.ok ? undefined : "err-text"}>
                <span aria-hidden="true">{c.ok ? "✓" : "✗"}</span>
                <span><span className="sr-only">{c.ok ? "Pass: " : "Fail: "}</span>{c.label}</span>
              </li>
            ))}
          </ul>
        </details>
        <p className="muted small">This proves the arithmetic and the limits. It can't tell you whether the price sources themselves were right.</p>
      </div>
    </section>
  );
}
