import { useState } from "react";
import type { Destination, Entry, Run } from "@purse/client";
import { deployment } from "../deployment";
import { createSignedPurseClient, isDeploymentUnavailable } from "../lib/client";
import { DemoApiError, fixDemoAddress } from "../lib/demoApi";
import { isDemoRun } from "../lib/demoRuns";
import { checkDestination } from "../lib/readiness";
import { recordFixTx } from "../lib/txstore";
import { createWalletSigner, describeSendProblem, problemText, type WalletSigner } from "../lib/wallet";
import { useWallet } from "./useWallet";

export type SetAddressResult = { ok: true; txHash: string } | { ok: false; message: string };

/**
 * Give a prize that hasn't been paid another address. The address is checked first, like every other,
 * and only the organizer can sign the change. For demo runs the demo organizer signs it on the server,
 * which wants the winner's signature (`proof`) before it touches a prize with a claim link.
 */
export function useSetAddress(run: Run, entry: Entry) {
  const wallet = useWallet();
  const [busy, setBusy] = useState<"checking" | "submitting" | null>(null);

  async function setAddress(destination: Exclude<Destination, { kind: "claim" }>, address: string, proof?: string): Promise<SetAddressResult> {
    const no = (message: string): SetAddressResult => ({ ok: false, message });
    setBusy("checking");
    let signer: WalletSigner | null = null;
    try {
      const check = await checkDestination({ destination, label: entry.label, deadline: 0 }, { horizonUrl: deployment.horizonUrl });
      if (check.status === "blocked") return no(`${check.detail} Nothing was changed.`);
      if (check.status !== "ready") return no("Could not check that address, so nothing was changed. Try again.");

      setBusy("submitting");
      let txHash: string;
      if (isDemoRun(run)) {
        txHash = (await fixDemoAddress(run.id, entry.index, address, proof)).txHash;
      } else {
        const organizer = wallet.address ?? (await wallet.connect());
        if (!organizer) return no("Wallet connection was cancelled, so nothing was changed.");
        if (organizer !== run.organizer) return no("Connect the wallet that created this run to change an address.");
        signer = await createWalletSigner(organizer);
        txHash = (await createSignedPurseClient(signer).setDestination({ organizer, runId: run.id, entryIndex: entry.index, destination })).txHash;
      }
      if (entry.destination.kind !== "claim") recordFixTx(run.id, entry.index, txHash, entry.destination.address);
      return { ok: true, txHash };
    } catch (e) {
      if (e instanceof DemoApiError) return no(e.message);
      if (isDeploymentUnavailable(e)) return no("Purse isn't live on testnet yet.");
      return no(problemText(describeSendProblem(e, Boolean(signer?.tx), "change")));
    } finally {
      setBusy(null);
    }
  }

  return { busy, setAddress };
}
