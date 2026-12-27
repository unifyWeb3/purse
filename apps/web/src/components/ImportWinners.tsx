import { useRef, useState } from "react";
import { downloadText } from "../lib/download";
import { LIST_TEMPLATE, MAX_LIST_BYTES, MAX_WINNERS, parseWinnerList, type ParsedList } from "../lib/winnerList";

/**
 * Winners from a spreadsheet, pasted or as a CSV file. They are added to the same rows as
 * typed ones, where every problem is shown. The file is read here and sent nowhere.
 */
export function ImportWinners({ onAdd }: { onAdd: (list: Extract<ParsedList, { ok: true }>) => string | null }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  function add(list: string) {
    const parsed = parseWinnerList(list);
    const problem = parsed.ok ? onAdd(parsed) : parsed.error;
    setError(problem);
    if (problem === null) {
      setText("");
      setOpen(false);
    }
  }

  async function read(f: File | undefined) {
    if (!f) return;
    if (f.size > MAX_LIST_BYTES) return setError(`That file is too large. A list holds at most ${MAX_WINNERS} winners.`);
    const content = await f.text().catch(() => null);
    if (content === null) return setError("That file couldn't be read. Paste the list instead.");
    setText(content);
    add(content);
  }

  if (!open) return <button type="button" className="btn" onClick={() => setOpen(true)}>Add winners from a spreadsheet</button>;
  return (
    <div className="stack import" role="group" aria-label="Add winners from a spreadsheet">
      <div className="field">
        <label htmlFor="list">Paste your list: label, amount in US dollars, address</label>
        <textarea id="list" rows={6} autoFocus value={text} spellCheck={false} placeholder={"Team Baobab, 400.00, G…\nTeam Harmattan, 250.00"} aria-invalid={error ? true : undefined} aria-describedby="list-help" onChange={(e) => { setText(e.target.value); setError(null); }} />
        {error ? <span className="err" role="alert">{error}</span> : null}
        <span id="list-help" className="hint">One winner per line, at most {MAX_WINNERS}. Only these three columns: delete the others and any total line first. Leave the address empty for a winner without a wallet: they get a claim link. A heading line (label, usd, address) is optional.</span>
      </div>
      <div className="row">
        <button type="button" className="btn" onClick={() => add(text)}>Add these winners</button>
        <button type="button" className="btn" onClick={() => file.current?.click()}>Choose a CSV file</button>
        <input ref={file} type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" tabIndex={-1} aria-label="CSV file" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
        <button type="button" className="btn link" onClick={() => downloadText("purse-winners.csv", LIST_TEMPLATE, "text/csv")}>Download a template</button>
        <button type="button" className="btn link" onClick={() => { setOpen(false); setError(null); }}>Cancel</button>
      </div>
    </div>
  );
}
