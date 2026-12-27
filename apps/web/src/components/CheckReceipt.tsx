import { useState } from "react";
import type { Run } from "@purse/client";
import { deployment } from "../deployment";
import { useRunBytes } from "../hooks/useRunBytes";
import { tamperedCopy, verifyReceipt } from "../lib/verifyReceipt";

const ONE_XLM = 10_000_000n;

/** Recomputes the receipt in the visitor's browser, and can show an altered copy failing. */
export function CheckReceipt({ run }: { run: Run }) {
  const [altered, setAltered] = useState(false);
  const bytes = useRunBytes(run);
  if (run.receipts.length === 0) return null;

  const checks = verifyReceipt(altered ? tamperedCopy(run, ONE_XLM) : run, deployment, bytes);
  const failed = checks.filter((c) => !c.ok).length;
  const firstWinner = run.entries.find((e) => e.index === run.receipts[0].payouts[0]?.entryIndex)?.label ?? "the first winner";

  return (
    <section className="panel" aria-labelledby="verify-h">
      <div className="panel-head row between">
        <h2 id="verify-h">Check this receipt</h2>
        <button type="button" className="btn small" onClick={() => setAltered((a) => !a)} aria-pressed={altered}>
          {altered ? "Back to the real receipt" : "Try an altered copy"}
        </button>
      </div>
      <div className="panel-body stack">
        <p role="status">
          <strong className={failed === 0 ? undefined : "err-text"}>
            {failed === 0 ? `All ${checks.length} checks pass.` : `${failed} of ${checks.length} checks fail.`}
          </strong>{" "}
          {altered
            ? `This copy gives ${firstWinner} 1 XLM too much. Only this page changed it; the contract's record is untouched.`
            : "Your browser just recomputed every number from what the contract stored."}
        </p>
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
