import type { Run } from "@purse/client";
import { destinationKindShort, destinationText, entryStatus } from "../lib/entryView";
import { formatCentsPlain } from "../lib/format";
import { Chip } from "./ui";

/** Summary table of a run's winners (landing). */
export function RunTable({
  run,
  selected,
  onSelect,
}: {
  run: Run;
  selected: number | null;
  onSelect?: (index: number) => void;
}) {
  const paid = run.receipts.length > 0;
  return (
    <div className="table-wrap">
      <table aria-label={`Winners in ${run.name}`} className="cards-narrow">
        <thead>
          <tr>
            <th scope="col">Winner</th>
            <th scope="col" className="num">USD</th>
            <th scope="col">Where it goes</th>
            <th scope="col">Status</th>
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
              >
                <td data-label="Winner">
                  {onSelect ? (
                    <button type="button" className="btn link" aria-pressed={selected === e.index} onClick={() => onSelect(e.index)} style={{ color: "var(--text)" }}>
                      {e.label}
                    </button>
                  ) : (
                    e.label
                  )}
                </td>
                <td className="num" data-label="USD">{formatCentsPlain(e.usdCents)}</td>
                <td data-label="Where it goes">
                  <span><span className="mono">{destinationText(e)}</span> <span className="muted small">{destinationKindShort(e)}</span></span>
                </td>
                <td data-label="Status"><Chip tone={st.tone}>{st.label}</Chip></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
