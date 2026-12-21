import type { Run } from "@purse/client";
import { destinationKindShort, destinationText, entryStatus } from "../lib/entryView";
import { formatCentsPlain } from "../lib/format";
import { Chip } from "./ui";
import type { CheckResult } from "../lib/readiness";

export function checkChip(result: CheckResult | undefined, paidOrNot: boolean) {
  if (paidOrNot) return <span className="muted">—</span>;
  if (!result) return <span className="muted">not checked</span>;
  switch (result.status) {
    case "checking":
      return <Chip tone="muted" busy>Checking…</Chip>;
    case "ready":
      return <Chip tone={result.code === "claim_link" ? "accent" : "ok"}>{result.code === "claim_link" ? "Claim link" : "Ready"}</Chip>;
    case "blocked":
      return <Chip tone="bad">Blocked</Chip>;
    case "error":
      return <Chip tone="warn">Could not check</Chip>;
  }
}

/** Summary table of a run's winners (landing). */
export function RunTable({
  run,
  selected,
  onSelect,
  checks,
}: {
  run: Run;
  selected: number | null;
  onSelect?: (index: number) => void;
  checks?: Record<number, CheckResult>;
}) {
  const paid = run.receipts.length > 0;
  return (
    <div className="table-wrap">
      <table aria-label={`Winners in ${run.name}`}>
        <thead>
          <tr>
            <th>Winner</th>
            <th className="num">USD</th>
            <th>Destination</th>
            <th>Check</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {run.entries.map((e) => {
            const st = entryStatus(e, paid);
            return (
              <tr
                key={e.index}
                className={`${onSelect ? "clickable" : ""}${selected === e.index ? " sel" : ""}`}
                onClick={onSelect ? () => onSelect(e.index) : undefined}
                aria-selected={selected === e.index}
              >
                <td>
                  {onSelect ? (
                    <button type="button" className="btn link" onClick={() => onSelect(e.index)} style={{ color: "var(--text)" }}>
                      {e.label}
                    </button>
                  ) : (
                    e.label
                  )}
                </td>
                <td className="num">{formatCentsPlain(e.usdCents)}</td>
                <td>
                  <span className="mono">{destinationText(e)}</span> <span className="muted small">{destinationKindShort(e)}</span>
                </td>
                <td>{checkChip(checks?.[e.index], e.status !== "pending")}</td>
                <td><Chip tone={st.tone}>{st.label}</Chip></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
