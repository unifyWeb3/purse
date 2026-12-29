import type { CheckResult } from "../lib/readiness";
import { shortAddress } from "../lib/format";
import { downloadText } from "../lib/download";
import { MAX_ENTRIES, type EntryList } from "../lib/sealedForm";
import { destinationKey } from "./WriteWinners";
import { Chip } from "./ui";

const TEMPLATE = "name,address\nTeam Baobab,G...\nTeam Harmattan,M...\n";

/** The entries of a secret judging: the box they are pasted in, and every one as it was read, with its address checked. */
export function EntryListField({ text, list, checks, onChange, onRetry }: { text: string; list: EntryList; checks: Record<string, CheckResult>; onChange: (text: string) => void; onRetry: () => void }) {
  const checked = list.ok ? list.entries.map((e) => ({ ...e, result: checks[destinationKey({ ...e, usdCents: 1n })] })) : [];
  return (
    <>
      <div className="field">
        <label htmlFor="lock-entries">Entries, one on each line</label>
        <textarea id="lock-entries" rows={6} value={text} spellCheck={false} placeholder={"name,address\nTeam Baobab,G…\nTeam Harmattan,M…"} aria-invalid={text.trim() !== "" && !list.ok ? true : undefined} aria-describedby="lock-entries-help" onChange={(e) => onChange(e.target.value)} />
        <span id="lock-entries-help" className="hint">The first line must be the heading: <strong>name,address</strong>. Every address starts with G or M. At most {MAX_ENTRIES} entries. <button type="button" className="btn link" onClick={() => downloadText("purse-entries.csv", TEMPLATE, "text/csv")}>Download a template</button></span>
        {text.trim() !== "" && !list.ok ? <ul className="plain err" role="alert">{list.errors.map((e) => <li key={e}>{e}</li>)}</ul> : null}
      </div>
      {checked.length > 0 ? (
        <div className="table-wrap">
          <table aria-label="Entries read from your list" className="cards-narrow">
            <thead><tr><th scope="col">Entry</th><th scope="col">Address</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {checked.map((e) => {
                const r = e.result;
                const address = e.destination.kind === "claim" ? "" : e.destination.address;
                return (
                  <tr key={e.label}>
                    <td data-label="Entry" className="lead-cell">{e.label}</td>
                    <td data-label="Address"><span className="mono nowrap" title={address}>{shortAddress(address)}</span></td>
                    <td data-label="Status">
                      <span>
                        {!r || r.status === "checking" ? <Chip tone="muted" busy>Checking</Chip> : r.status === "ready" ? <Chip tone="ok">Ready</Chip> : <Chip tone="bad">{r.headline}</Chip>}
                        {r && (r.status === "blocked" || r.status === "error") ? <span className="err block">{r.detail}</span> : null}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {checked.some((e) => e.result?.status === "error") ? <div className="row"><button type="button" className="btn small" onClick={onRetry}>Check the addresses again</button></div> : null}
    </>
  );
}
