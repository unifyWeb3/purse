import { useState } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import type { Entry, Run } from "@purse/client";
import { useWallet } from "../hooks/useWallet";
import { buildClaimLink, getClaimLink, rememberClaimLink } from "../lib/claimLinks";
import { claimPubkeyHexForSecret } from "../lib/claim";
import { createSignedPurseClient } from "../lib/client";
import { isDemoRun } from "../lib/demoRuns";
import { formatUsdCents } from "../lib/format";
import { createWalletSigner, describeWalletError } from "../lib/wallet";
import { CopyButton } from "./ui";

const DAY = 86_400;

/**
 * One unpaid claim prize and its link. The link lives only in this tab, so after a reload
 * the organizer can swap in a new one (the contract allows it until the prize is paid).
 */
export function ClaimLinkRow({ run, entry, onReplaced }: { run: Run; entry: Entry; onReplaced: () => void }) {
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const link = getClaimLink(run.id, entry.index);

  async function replace() {
    setBusy(true);
    setError(null);
    try {
      const address = wallet.address ?? (await wallet.connect());
      if (address !== run.organizer) return setError("Connect the wallet that created this run.");
      const secret = Keypair.random().secret();
      const now = Math.floor(Date.now() / 1000);
      const client = createSignedPurseClient(await createWalletSigner(address));
      await client.setDestination({
        organizer: address,
        runId: run.id,
        entryIndex: entry.index,
        destination: { kind: "claim", pubkeyHex: claimPubkeyHexForSecret(secret) },
        deadline: entry.deadline > now + DAY ? entry.deadline : now + 7 * DAY,
      });
      rememberClaimLink(run.id, entry.index, buildClaimLink(run.id, entry.index, secret));
      onReplaced();
    } catch (e) {
      setError(describeWalletError(e, "sign").replace("nothing was paid", "nothing was changed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ marginTop: 8 }}>
      <div className="row between">
        <span>{entry.label} · {formatUsdCents(entry.usdCents)}</span>
        {link ? (
          <CopyButton text={link} label="Copy claim link" />
        ) : isDemoRun(run) ? (
          <span className="muted small">The link was shown in the tab that made this run.</span>
        ) : (
          <button type="button" className="btn small" onClick={() => void replace()} disabled={busy}>{busy ? "Waiting for your wallet…" : "Make a new link"}</button>
        )}
      </div>
      {link || isDemoRun(run) ? null : <p className="muted small">This tab no longer has the link. If you didn't save it, make a new one; the old one then stops working.</p>}
      {error ? <span className="err" role="alert">{error}</span> : null}
    </div>
  );
}
