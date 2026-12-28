import { useEffect, useRef, useState } from "react";
import { downloadText } from "../lib/download";
import { formatUsdCents, parseUsdToCents, pluralize, shortAddress } from "../lib/format";
import { LIST_TEMPLATE, MAX_LIST_BYTES, MAX_WINNERS, hasIssues, parseWinnerList, winnerErrors, winnerWarnings, type ParsedList } from "../lib/winnerList";
import { Chip } from "./ui";

type WinnerList = Extract<ParsedList, { ok: true }>;

/**
 * Winners from a spreadsheet, pasted or as a CSV file. Purse shows who it read and how much
 * each gets before anything is added. Then they join the same rows as typed winners, where
 * every problem is shown. The file is read here and sent nowhere.
 */
export function ImportWinners({ open, given = "", onOpen, onAdd }: { open: boolean; /** A list that came with the link. It is previewed like any other. */ given?: string; onOpen: (open: boolean) => void; onAdd: (list: WinnerList) => string | null }) {
  const [text, setText] = useState(given);
  const [first] = useState(() => (given ? parseWinnerList(given) : null));
  const [error, setError] = useState<string | null>(first && !first.ok ? first.error : null);
  const [preview, setPreview] = useState<WinnerList | null>(first?.ok ? first : null);
  const file = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  // Closing the box takes the focused button away, so go back to the one that opened it.
  useEffect(() => {
    if (wasOpen.current && !open) opener.current?.focus();
    wasOpen.current = open;
  }, [open]);

  function check(list: string) {
    const parsed = parseWinnerList(list);
    setError(parsed.ok ? null : parsed.error);
    setPreview(parsed.ok ? parsed : null);
  }

  function close() {
    onOpen(false);
    setPreview(null);
    setError(null);
  }

  async function read(f: File | undefined) {
    if (!f) return;
    if (f.size > MAX_LIST_BYTES) return setError(`That file is too large. A list holds at most ${MAX_WINNERS} winners.`);
    const content = await f.text().catch(() => null);
    if (content === null) return setError("That file couldn't be read. Paste the list instead.");
    setText(content);
    check(content);
  }

  if (!open) return <button ref={opener} type="button" className="btn link" onClick={() => onOpen(true)}>Add winners from a spreadsheet</button>;
  if (preview) {
    return (
      <Preview
        list={preview}
        error={error}
        onBack={() => { setPreview(null); setError(null); }}
        onCancel={close}
        onConfirm={() => {
          const problem = onAdd(preview);
          setError(problem);
          if (problem === null) {
            setText("");
            close();
          }
        }}
      />
    );
  }
  return (
    <div className="stack import" role="group" aria-label="Add winners from a spreadsheet">
      <div className="field">
        <label htmlFor="list">Paste your list</label>
        <textarea id="list" rows={6} autoFocus value={text} spellCheck={false} placeholder={"label,usd,address\nTeam Baobab,400.00,G…\nTeam Harmattan,250.00,"} aria-invalid={error ? true : undefined} aria-describedby={error ? "list-error list-help" : "list-help"} onChange={(e) => { setText(e.target.value); setError(null); }} />
        {error ? <span id="list-error" className="err" role="alert">{error}</span> : null}
        <span id="list-help" className="hint">The first line must be the heading: <strong>label, usd, address</strong>. Rename a Prize or Amount column to usd, with the amounts in US dollars. Delete other columns, titles and totals. Leave the address empty for a winner without a wallet: they get a claim link. At most {MAX_WINNERS} winners.</span>
      </div>
      <div className="row">
        <button type="button" className="btn primary" onClick={() => check(text)}>Check this list</button>
        <button type="button" className="btn" onClick={() => file.current?.click()}>Choose a CSV file</button>
        <input ref={file} type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" tabIndex={-1} aria-label="CSV file" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
        <button type="button" className="btn link" onClick={() => downloadText("purse-winners.csv", LIST_TEMPLATE, "text/csv")}>Download a template</button>
        <button type="button" className="btn link" onClick={close}>Cancel</button>
      </div>
    </div>
  );
}

/** Every winner as Purse read them, with the amount it would pay. Nothing is added yet. */
export function Preview({ list, error, onBack, onCancel, onConfirm }: { list: WinnerList; error: string | null; onBack: () => void; onCancel: () => void; onConfirm: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const { winners, claims } = list;
  const amounts = winners.map((w) => parseUsdToCents(w.usd));
  const total = amounts.reduce((sum, a) => (a.ok ? sum + a.cents : sum), 0n);
  const unread = amounts.filter((a) => !a.ok).length;
  const issues = winners.map(winnerErrors);
  const warnings = winnerWarnings(winners);
  const wrong = issues.filter(hasIssues).length;
  return (
    <div className="stack import" role="group" aria-labelledby="preview-h">
      <div>
        <h2 id="preview-h" tabIndex={-1} ref={title}>Is this your list?</h2>
        <p className="muted">
          {pluralize(winners.length, "winner")} · <strong className="num">{formatUsdCents(total)}</strong>{unread > 0 ? ` plus ${pluralize(unread, "amount")} that can't be read` : " in US dollars"}{claims > 0 ? ` · ${pluralize(claims, "claim link")}` : ""}
          {wrong > 0 ? <span className="err-text"> · {wrong} to fix after adding</span> : null}
        </p>
      </div>
      <div className="table-wrap">
        <table aria-label="Winners read from your list" className="cards-narrow">
          <thead>
            <tr><th scope="col">Winner</th><th scope="col" className="num">USD</th><th scope="col">Where it goes</th><th scope="col">Status</th></tr>
          </thead>
          <tbody>
            {winners.map((w, i) => {
              const cents = amounts[i];
              const problem = [issues[i].label, issues[i].usd, issues[i].address].filter(Boolean).join(". ");
              const warning = [warnings[i].label, warnings[i].usd, warnings[i].address].filter(Boolean).join(". ");
              return (
                <tr key={i}>
                  <td data-label="Winner" className="lead-cell">{w.label || <span className="muted">no label</span>}</td>
                  <td className="num usd" data-label="USD">{cents.ok ? formatUsdCents(cents.cents) : <span>&ldquo;{w.usd}&rdquo;</span>}</td>
                  <td data-label="Where it goes">{w.mode === "claim" ? "claim link" : <span className="mono nowrap" title={w.address}>{shortAddress(w.address)}</span>}</td>
                  <td data-label="Status">
                    <span>
                      {problem ? <Chip tone="bad">To fix</Chip> : warning ? <Chip tone="warn">Look again</Chip> : w.mode === "claim" ? <Chip tone="accent">Claim link</Chip> : <Chip tone="ok">Complete</Chip>}
                      {problem ? <span className="err block">{problem}</span> : warning ? <span className="caution block">{warning}</span> : null}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {error ? <span className="err" role="alert">{error}</span> : null}
      <div className="row">
        <button type="button" className="btn primary" onClick={onConfirm}>Add {winners.length === 1 ? "this winner" : `these ${winners.length} winners`}</button>
        <button type="button" className="btn" onClick={onBack}>Change the list</button>
        <button type="button" className="btn link" onClick={onCancel}>Cancel</button>
        <span className="muted small">Nothing is saved yet. You can still edit every row.</span>
      </div>
    </div>
  );
}
