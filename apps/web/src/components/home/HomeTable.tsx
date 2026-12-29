import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Tone } from "../../lib/entryView";
import { formatUtcDate } from "../../lib/format";
import { Chip, Skeleton } from "../ui";

const SHOWN = 5;

export interface HomeRow {
  id: string;
  to: string;
  name: string;
  /** Undefined while it is being read. */
  total?: string;
  status?: { tone: Tone; label: string };
  /** Seconds. Left out when the record holds none. */
  at?: number;
}

/** A card with one line for each thing made here: the first five, then all of them. */
export function HomeTable({ title, note, what, dated, rows }: { title: string; note?: ReactNode; what: string; dated: string; rows: HomeRow[] }) {
  const [all, setAll] = useState(false);
  const id = `home-${what.toLowerCase()}`;
  return (
    <section className="panel home-list" aria-labelledby={id}>
      <div className="panel-head">
        <h2 id={id}>{title}</h2>
        {note ? <p className="muted small">{note}</p> : null}
      </div>
      <table className="home-table" aria-labelledby={id}>
        <thead>
          <tr>
            <th scope="col">{what}</th>
            <th scope="col" className="num">Total</th>
            <th scope="col">Status</th>
            <th scope="col" className="num">{dated}</th>
          </tr>
        </thead>
        <tbody>
          {(all ? rows : rows.slice(0, SHOWN)).map((row) => (
            <tr key={row.id}>
              <td className="home-name"><Link to={row.to}>{row.name}</Link></td>
              <td className="num home-total">{row.total ?? <Skeleton width={72} />}</td>
              <td className="home-status">{row.status ? <Chip tone={row.status.tone}>{row.status.label}</Chip> : <Skeleton width={120} />}</td>
              <td className="num home-date">{row.at ? formatUtcDate(row.at) : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > SHOWN ? (
        <p className="home-more rule">
          <button type="button" className="btn link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>
        </p>
      ) : null}
    </section>
  );
}
