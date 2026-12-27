import { useState } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import type { Entry, Run } from "@purse/client";
import { useWallet } from "../hooks/useWallet";
import { buildClaimLink, claimLinkFor, rememberClaimLink, restoreClaimLink } from "../lib/claimLinks";
import { claimPubkeyHexForSecret } from "../lib/claim";
import { createSignedPurseClient } from "../lib/client";
import { isDemoRun } from "../lib/demoRuns";
import { formatUsdCents, formatUtcDeadline } from "../lib/format";
import { createWalletSigner, describeSendProblem, problemText, type WalletSigner } from "../lib/wallet";
import { settle } from "../lib/settle";
import { CopyButton } from "./ui";

const DAY = 86_400;
/** With less time than this left, a new link also gets a new deadline. */
const SHORT_CLAIM_SECONDS = 2 * DAY;

/**
 * One unpaid claim prize and its link. The link lives only in this tab, so after a reload
 * the organizer can swap in a new one (the contract allows it until the prize is paid).
 */
export function ClaimLinkRow({ run, entry, onReplaced }: { run: Run; entry: Entry; onReplaced: () => void }) {
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const link = claimLinkFor(run.id, entry);
  const demo = isDemoRun(run);
  // The deadline was set when the run was saved, so a run paid late can leave a winner hours, or nothing.
  const secondsLeft = entry.deadline - Math.floor(Date.now() / 1000);
  const short = !demo && secondsLeft < SHORT_CLAIM_SECONDS;

  function restore(value: string) {
    setPasted(value);
    setError(null);
    if (!value.includes("#")) return;
    if (!restoreClaimLink(run.id, entry, value)) return setError("This isn't the current link for this prize, so it claims nothing. Paste the newest one, or make a new link.");
    setPasted("");
    onReplaced();
  }

  async function replace() {
    setBusy(true);
    setError(null);
    let signer: WalletSigner | null = null;
    let fresh: string | null = null;
    try {
      const address = wallet.address ?? (await wallet.connect());
      if (address !== run.organizer) return setError("Connect the wallet that created this run.");
      const secret = Keypair.random().secret();
      const now = Math.floor(Date.now() / 1000);
      signer = await createWalletSigner(address);
      const client = createSignedPurseClient(signer);
      fresh = buildClaimLink(run.id, entry.index, secret);
      await client.setDestination({
        organizer: address,
        runId: run.id,
        entryIndex: entry.index,
        destination: { kind: "claim", pubkeyHex: claimPubkeyHexForSecret(secret) },
        deadline: entry.deadline > now + SHORT_CLAIM_SECONDS ? entry.deadline : now + 7 * DAY,
      });
      rememberClaimLink(run.id, entry.index, fresh);
      onReplaced();
    } catch (e) {
      const problem = describeSendProblem(e, Boolean(signer?.tx), "change");
      if (problem.kind === "unknown" && signer?.tx && fresh) {
        // Wait here: a reload would lose the new link, which may already be the only good one.
        rememberClaimLink(run.id, entry.index, fresh);
        setError("The network hasn't confirmed the new link yet. Keep this page open.");
        const end = await settle(signer.tx);
        setError(end.status === "success" ? null : "The new link wasn't accepted. Paste the one you saved, or make another.");
        return onReplaced();
      }
      setError(problemText(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack gap-top">
      <div className="row between">
        <span>{entry.label}, {formatUsdCents(entry.usdCents)}</span>
        <span className="row">
          {link ? <CopyButton text={link} label="Copy claim link" /> : demo ? <span className="muted small">The link was shown in the tab that made this run.</span> : null}
          {!demo && (!link || short) ? (
            <button type="button" className="btn small" onClick={() => void replace()} disabled={busy}>{busy ? "Waiting for your wallet…" : "Make a new link"}</button>
          ) : null}
        </span>
      </div>
      {short ? <p className="small">{secondsLeft > 0 ? `This link works only until ${formatUtcDeadline(entry.deadline)}.` : "This link has expired."} A new one gives them 7 days, and the old one stops working.</p> : null}
      {link || demo ? null : (
        <label className="stack small">
          <span className="muted">This tab no longer has the link. Paste the one you saved to check it still works, or make a new one; the old one then stops working.</span>
          <input type="text" value={pasted} onChange={(e) => restore(e.target.value)} placeholder="Paste the claim link" autoComplete="off" spellCheck={false} aria-label={`Saved claim link for ${entry.label}`} />
        </label>
      )}
      {error ? <span className="err" role="alert">{error}</span> : null}
    </div>
  );
}

/** Every link this tab holds, one "label: link" per line, for a list of winners to write to. */
export function CopyAllLinks({ run, entries }: { run: Run; entries: Entry[] }) {
  const lines = entries.flatMap((e) => {
    const link = claimLinkFor(run.id, e);
    return link ? [`${e.label}: ${link}`] : [];
  });
  if (lines.length < 2) return null;
  return (
    <div className="row gap-top">
      <CopyButton text={lines.join("\n")} label={`Copy all ${lines.length} links`} />
      <span className="muted small">Anyone with a link can take that prize, so send each winner only their own.</span>
    </div>
  );
}
