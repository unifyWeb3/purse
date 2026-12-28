import { useState } from "react";
import type { Entry, Run } from "@purse/client";
import { deployment } from "../deployment";
import { parseAddressInput } from "../lib/address";
import { buildReplyLink } from "../lib/addressReply";
import { shortAddress } from "../lib/format";
import { checkDestination } from "../lib/readiness";
import { CopyButton, Notice } from "./ui";

/**
 * Before a prize is paid, its winner can ask for it to go straight to a wallet. This page can't change
 * anything itself: it makes a signed reply that the organizer opens and approves.
 */
export function ChooseAddress({ run, entry, secret }: { run: Run; entry: Entry; secret: string }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState<{ address: string; link: string } | null>(null);

  async function check() {
    setError(null);
    const parsed = parseAddressInput(value);
    if (!parsed.ok) return setError("Enter a Stellar address that starts with G or M.");
    setBusy(true);
    try {
      const result = await checkDestination({ destination: parsed.destination, label: entry.label, deadline: 0 }, { horizonUrl: deployment.horizonUrl });
      if (result.status === "blocked") return setError(result.detail);
      if (result.status !== "ready") return setError("Could not check that address. Try again.");
      const address = value.trim();
      setReply({ address, link: buildReplyLink(run.id, entry.index, address, secret) });
    } finally {
      setBusy(false);
    }
  }

  if (reply) {
    return (
      <Notice tone="ok" title="Now send this reply to the organizer">
        <div className="stack">
          <p>It asks them to pay your prize straight to <span className="mono">{shortAddress(reply.address)}</span>. Send it the way they sent you your claim link. It holds the address and proof that it came from you, not your claim link.</p>
          <textarea readOnly rows={4} value={reply.link} aria-label="Reply link" onFocus={(e) => e.target.select()} />
          <div className="row">
            <CopyButton text={reply.link} label="Copy reply link" small={false} />
            <button type="button" className="btn link" onClick={() => setReply(null)}>Use another address</button>
          </div>
          <p>Nothing changes until they approve it. After that this claim link stops working, and the prize is paid to your address. If they pay you before that, come back here and claim it.</p>
        </div>
      </Notice>
    );
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void check();
      }}
    >
      <label className="field" htmlFor="choose-address">
        <span className="lbl">Your Stellar address</span>
        <input id="choose-address" type="text" className="mono" placeholder="G… or M…" autoComplete="off" spellCheck={false} value={value} disabled={busy} aria-invalid={error ? true : undefined} aria-describedby="choose-help" onChange={(e) => { setValue(e.target.value); setError(null); }} />
        <span id="choose-help" className={error ? "err" : "hint"} role={error ? "alert" : undefined}>{error ?? "Not an exchange's deposit address: those need a memo, and the money could be lost."}</span>
      </label>
      <div className="row">
        <button type="submit" className="btn primary" disabled={busy || value.trim() === ""}>{busy ? "Checking…" : "Check it and make my reply"}</button>
        {value.trim() === "" ? <span className="muted small">Enter an address first.</span> : null}
      </div>
    </form>
  );
}
