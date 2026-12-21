import { useState } from "react";
import type { Entry, Run } from "@purse/client";
import { demoOrganizer } from "../deployment";
import { createSignedPurseClient } from "../lib/client";
import { DemoApiError, reclaimDemoRun } from "../lib/demoApi";
import { createWalletSigner, describeWalletError } from "../lib/wallet";
import { recordReclaimTx } from "../lib/txstore";
import { useWallet } from "../hooks/useWallet";

/** "Reclaim unclaimed" for a held claim entry past its deadline. Organizer only. */
export function ReclaimButton({ run, entry, onDone }: { run: Run; entry: Entry; onDone: () => void }) {
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isDemo = demoOrganizer() !== null && run.organizer === demoOrganizer();

  async function reclaim() {
    setBusy(true);
    setError(null);
    try {
      if (isDemo) {
        const res = await reclaimDemoRun(run.id, entry.index);
        recordReclaimTx(run.id, entry.index, res.txHash);
      } else {
        const address = wallet.address ?? (await wallet.connect());
        if (!address) throw new Error("connect");
        if (address !== run.organizer) {
          setError("Connect the wallet that created this run to reclaim.");
          setBusy(false);
          return;
        }
        const client = createSignedPurseClient(await createWalletSigner(address));
        const res = await client.reclaim({ organizer: address, runId: run.id, entryIndex: entry.index });
        recordReclaimTx(run.id, entry.index, res.txHash);
      }
      onDone();
    } catch (e) {
      setError(e instanceof DemoApiError ? e.message : e instanceof Error && e.message === "connect" ? "Wallet connection was cancelled." : describeWalletError(e, "sign").replace("nothing was paid", "nothing was reclaimed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="stack" style={{ display: "inline-block" }}>
      <button type="button" className="btn small" onClick={reclaim} disabled={busy}>{busy ? "Reclaiming…" : "Reclaim unclaimed"}</button>
      {error ? <span className="err" role="alert" style={{ display: "block" }}>{error}</span> : null}
    </span>
  );
}
