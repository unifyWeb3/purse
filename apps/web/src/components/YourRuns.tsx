import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Run } from "@purse/client";
import { getPurseClient } from "../lib/client";
import { runName, runStatus } from "../lib/entryView";
import { formatUsdCents, pluralize } from "../lib/format";
import { paymentState } from "../lib/rounds";
import { localRunIds } from "../lib/txstore";
import { Chip } from "./ui";

const SHOWN = 5;

/** An organizer who comes back finds what they made, and whether something is still open. */
export function YourRuns() {
  const [ids] = useState(localRunIds);
  const [runs, setRuns] = useState<Record<string, Run | "unread">>({});

  useEffect(() => {
    let live = true;
    for (const id of ids.slice(0, SHOWN)) {
      getPurseClient().getRun(BigInt(id)).then(
        (run) => live && run && setRuns((r) => ({ ...r, [id]: run })),
        () => live && setRuns((r) => ({ ...r, [id]: "unread" })),
      );
    }
    return () => {
      live = false;
    };
  }, [ids]);

  if (ids.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="mine-h">
      <div className="panel-head">
        <h2 id="mine-h">Your runs</h2>
        <p className="muted small">Made in this browser, which is the only place that remembers them. Anyone can open a run by its number.</p>
      </div>
      <ul className="plain-list">
        {ids.slice(0, SHOWN).map((id) => {
          const run = runs[id];
          const open = run && run !== "unread" ? paymentState(run) !== "full" : false;
          const status = run && run !== "unread" ? runStatus(run) : null;
          return (
            <li key={id} className="panel-body rule row between">
              <span>
                <Link to={open ? `/run/${id}/check` : `/r/${id}`}><strong>{run && run !== "unread" ? runName(run) : `Run ${id}`}</strong></Link>
                <span className="block small muted">
                  {run && run !== "unread" ? `Run ${id}, ${pluralize(run.entries.length, "winner")}, ${formatUsdCents(run.totalUsdCents)}` : run === "unread" ? "Couldn't be read just now" : "Reading…"}
                </span>
              </span>
              {status ? <Chip tone={status.tone}>{status.label}</Chip> : null}
            </li>
          );
        })}
      </ul>
      {ids.length > SHOWN ? (
        <p className="panel-body rule small row">Older: {ids.slice(SHOWN, SHOWN + 20).map((id) => <Link key={id} to={`/r/${id}`}>{id}</Link>)}</p>
      ) : null}
    </section>
  );
}
