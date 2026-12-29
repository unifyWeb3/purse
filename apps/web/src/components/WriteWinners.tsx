import { useEffect, useMemo, useRef, useState } from "react";
import type { NewEntry } from "@purse/client";
import type { Lock } from "@purse/client/clasp";
import { formatUsdCents, pluralize, shortAddress } from "../lib/format";
import { checkDestination, type CheckResult } from "../lib/readiness";
import { MAX_LOCK_WINNERS, readLockList, totalProblem } from "../lib/lockWinners";
import { downloadText } from "../lib/download";
import { Chip } from "./ui";

/** Checks each distinct address once, as the run pages do. A list that changes keeps the answers it already has. */
export function useAddressChecks(entries: NewEntry[], again = 0): Record<string, CheckResult> {
  const [results, setResults] = useState<Record<string, CheckResult>>({});
  const asked = useRef(new Set<string>());
  const key = JSON.stringify(entries.map((e) => (e.destination.kind === "claim" ? "" : `${e.destination.address}:${e.destination.kind === "muxed" ? e.destination.id : ""}`)));
  useEffect(() => {
    for (const entry of entries) {
      const d = entry.destination;
      if (d.kind === "claim") continue;
      const id = destinationKey(entry);
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      setResults((r) => ({ ...r, [id]: { status: "checking" } }));
      checkDestination({ destination: d, label: entry.label, deadline: 0 }).then(
        (result) => setResults((r) => ({ ...r, [id]: result })),
        // A check that failed isn't kept, so editing the list or pressing the button asks again.
        () => { asked.current.delete(id); setResults((r) => ({ ...r, [id]: { status: "error", code: "network", headline: "Could not check", detail: "The testnet account service didn't answer, so this winner was not marked ready." } })); },
      );
    }
    // The key says when the addresses changed, `again` that somebody asked to retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, again]);
  return results;
}

/** Every row has an address: a lock has no claim links yet. */
const TEMPLATE = "label,usd,address\nTeam Baobab,400.00,G...\nTeam Harmattan,250.00,M...\n";

export const destinationKey = (e: NewEntry): string => (e.destination.kind === "claim" ? "" : e.destination.kind === "muxed" ? `${e.destination.address}:${e.destination.id}` : e.destination.address);

/**
 * The list a lock will pay, written as a spreadsheet. Nothing is sent from here: the list becomes
 * its hash, and the judges sign that. So it is checked completely first: every address, and the
 * total, which must be exactly what was locked for.
 */
export function WriteWinners({ lock, onList }: { lock: Lock; onList: (winners: NewEntry[]) => void }) {
  const [text, setText] = useState("");
  const read = useMemo(() => (text.trim() === "" ? null : readLockList(text, lock.promisedCents)), [text, lock.promisedCents]);
  const usable = useMemo(() => (read?.ok ? read.rows.flatMap((r) => (r.entry ? [r.entry] : [])) : []), [read]);
  const checks = useAddressChecks(usable);
  const checked = (row: { entry: NewEntry | null }): CheckResult | undefined => (row.entry ? checks[destinationKey(row.entry)] : undefined);

  const tooMany = read?.ok === true && read.rows.length > MAX_LOCK_WINNERS;
  const rowsOk = read?.ok === true && read.rows.every((r) => r.problem === null);
  const waiting = read?.ok === true && read.rows.some((r) => checked(r)?.status === "checking" || (r.entry && !checked(r)));
  const blocked = read?.ok === true && read.rows.some((r) => checked(r) && checked(r)!.status !== "ready" && checked(r)!.status !== "checking");
  const sum = read?.ok === true ? totalProblem(read.difference) : null;
  const reason =
    read === null ? "Paste your list first"
    : !read.ok ? "Fix the list above first"
    : tooMany ? `A lock pays at most ${MAX_LOCK_WINNERS} winners. This list has ${read.rows.length}`
    : !rowsOk ? "Fix the winners marked above first"
    : sum ? sum
    : waiting ? "Checking the addresses…"
    : blocked ? "Some addresses can't be paid. Fix them above first"
    : read.entries === null ? "Fix the list above first"
    : null;

  return (
    <section className="panel" aria-labelledby="write-h">
      <div className="panel-body stack">
        <div>
          <h2 id="write-h">Write the winners</h2>
          <p className="muted">The judges sign this exact list. Once it is signed it can't be changed, and the money can only go to these addresses. Their prizes must add up to {formatUsdCents(lock.promisedCents)}, the total that is locked.</p>
        </div>
        <div className="field">
          <label htmlFor="winners-list">Winners as a spreadsheet</label>
          <textarea id="winners-list" rows={7} value={text} spellCheck={false} placeholder={"label,usd,address\nTeam Baobab,400.00,G…\nTeam Harmattan,250.00,M…"} aria-describedby="winners-help" onChange={(e) => setText(e.target.value)} />
          <span id="winners-help" className="hint">The first line must be the heading: <strong>label, usd, address</strong>, with the amounts in US dollars. Every winner needs a Stellar address that starts with G or M. A lock can't make claim links yet, so a winner without an address can't be added. At most {MAX_LOCK_WINNERS} winners. <button type="button" className="btn link" onClick={() => downloadText("purse-lock-winners.csv", TEMPLATE, "text/csv")}>Download a template</button></span>
          {read && !read.ok ? <span className="err" role="alert">{read.error}</span> : null}
        </div>

        {read?.ok ? (
          <>
            <div className="table-wrap">
              <table aria-label="Winners read from your list" className="cards-narrow">
                <thead>
                  <tr><th scope="col">Winner</th><th scope="col" className="num">USD</th><th scope="col">Address</th><th scope="col">Status</th></tr>
                </thead>
                <tbody>
                  {read.rows.map((row) => {
                    const result = checked(row);
                    return (
                      <tr key={row.number}>
                        <td data-label="Winner" className="lead-cell">{row.input.label || <span className="muted">no label</span>}</td>
                        <td className="num usd" data-label="USD">{row.cents !== null ? formatUsdCents(row.cents) : <span>&ldquo;{row.input.usd}&rdquo;</span>}</td>
                        <td data-label="Address">{row.input.address ? <span className="mono nowrap" title={row.input.address}>{shortAddress(row.input.address)}</span> : <span className="muted">none</span>}</td>
                        <td data-label="Status">
                          <span>
                            {row.problem ? <Chip tone="bad">To fix</Chip>
                              : !result || result.status === "checking" ? <Chip tone="muted" busy>Checking</Chip>
                              : result.status === "ready" ? (row.warning ? <Chip tone="warn">Look again</Chip> : <Chip tone="ok">Ready</Chip>)
                              : <Chip tone="bad">{result.headline}</Chip>}
                            {row.problem ? <span className="err block">{row.problem}</span>
                              : result && result.status !== "ready" && result.status !== "checking" ? <span className="err block">{result.detail}</span>
                              : row.warning ? <span className="caution block">{row.warning}</span> : null}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p role="status" className={sum || tooMany ? "err" : "muted"}>
              {pluralize(read.rows.length, "winner")} · <strong className="num">{formatUsdCents(read.total)}</strong> of {formatUsdCents(lock.promisedCents)}
              {sum ? `. ${sum}.` : ". The total is right."}
              {tooMany ? ` A lock pays at most ${MAX_LOCK_WINNERS} winners.` : ""}
            </p>
          </>
        ) : null}

        <div className="row">
          <button type="button" className="btn primary" disabled={reason !== null} aria-describedby="winners-reason" onClick={() => read?.ok && read.entries && onList(read.entries)}>Use this list</button>
          <span id="winners-reason" className="hint" role="status">{reason}</span>
        </div>
      </div>
    </section>
  );
}
