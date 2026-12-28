import { useState } from "react";
import { buildRequestLink, forgetRequest, MAX_LABEL, MAX_NOTE, rememberRequest, requestProblems, type PrizeRequest } from "../lib/request";
import { parseUsdToCents } from "../lib/format";
import { CopyButton, Notice } from "./ui";
import { QrCode } from "./QrCode";

type Problems = ReturnType<typeof requestProblems>;

/** Make a link that opens the organizer's list with this prize filled in. Nothing is sent and nothing is public yet. */
export function AskForPrize({ address, onMade }: { address: string; onMade: (address: string) => void }) {
  const [form, setForm] = useState<PrizeRequest>({ label: "", usd: "", address: "", note: "" });
  const [left, setLeft] = useState<ReadonlySet<keyof PrizeRequest>>(new Set());
  const [made, setMade] = useState<{ link: string; at: number; label: string } | null>(null);
  const request = { ...form, address: form.address || address };
  const problems = requestProblems(request);
  const shown: Problems = Object.fromEntries(Object.entries(problems).filter(([field]) => left.has(field as keyof PrizeRequest)));
  const change = (field: keyof PrizeRequest) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const leave = (field: keyof PrizeRequest) => () => setLeft((s) => new Set(s).add(field));

  function make() {
    setLeft(new Set(["label", "usd", "address", "note"]));
    const first = Object.keys(problems)[0];
    if (first) return requestAnimationFrame(() => document.getElementById(`ask-${first}`)?.focus());
    const usd = parseUsdToCents(request.usd);
    if (!usd.ok) return;
    const at = Math.floor(Date.now() / 1000);
    rememberRequest({ label: request.label.trim(), cents: Number(usd.cents), address: request.address.trim(), note: request.note.trim(), at });
    setMade({ link: buildRequestLink(request), at, label: request.label.trim() });
    onMade(request.address.trim());
  }

  if (made) {
    return (
      <Notice tone="ok" title="Send this link to the organizer">
        <div className="stack">
          <p>It opens Purse with {made.label}, the amount and the address filled in. They check it and pay from their own wallet. This page shows the prize when it arrives.</p>
          <div className="row start">
            <QrCode text={made.link} label="QR code of the request link" size={152} />
            <div className="stack grow">
              <textarea readOnly rows={4} value={made.link} aria-label="Request link" onFocus={(e) => e.target.select()} />
              <div className="row">
                <CopyButton text={made.link} label="Copy request link" small={false} />
                <button type="button" className="btn link" onClick={() => { setMade(null); setLeft(new Set()); }}>Make another</button>
                <button type="button" className="btn link" onClick={() => { forgetRequest(made.at); setMade(null); onMade(request.address.trim()); }}>Delete it</button>
              </div>
            </div>
          </div>
        </div>
      </Notice>
    );
  }

  const field = (name: keyof PrizeRequest, label: string, hint: string, input: Partial<React.InputHTMLAttributes<HTMLInputElement>>) => (
    <div className="field">
      <label htmlFor={`ask-${name}`}>{label}</label>
      <input id={`ask-${name}`} type="text" autoComplete="off" value={form[name]} onChange={change(name)} onBlur={leave(name)} aria-invalid={shown[name] ? true : undefined} aria-describedby={`ask-${name}-help`} {...input} />
      <span id={`ask-${name}-help`} className={shown[name] ? "err" : "hint"}>{shown[name] ?? hint}</span>
    </div>
  );
  return (
    <form
      className="stack"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        make();
      }}
    >
      <div className="two">
        {field("label", "Prize for", "A nickname. It will be public once the prize is paid.", { placeholder: "2nd place, Team Baobab", maxLength: MAX_LABEL })}
        {field("usd", "Amount in US dollars", "Paid in XLM at the price of that moment.", { placeholder: "e.g. 50.00", inputMode: "decimal" })}
      </div>
      {address ? null : field("address", "Your Stellar address", "Where the prize should arrive.", { placeholder: "G… or M…", className: "mono", spellCheck: false })}
      {field("note", "Note to the organizer (optional)", "Only in the link. It isn't put on the network.", { placeholder: "Best use of Stellar, Lagos demo day", maxLength: MAX_NOTE })}
      <button type="submit" className="btn">Make a request link</button>
    </form>
  );
}
