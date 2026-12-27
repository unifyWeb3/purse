import { recordFixTx } from "../lib/txstore";
import { useState } from "react";
import type { Entry, Run } from "@purse/client";
import { deployment } from "../deployment";
import { isDemoRun } from "../lib/demoRuns";
import { useWallet } from "../hooks/useWallet";
import { parseAddressInput } from "../lib/address";
import { createSignedPurseClient, isDeploymentUnavailable } from "../lib/client";
import { DemoApiError, fixDemoAddress } from "../lib/demoApi";
import { checkDestination } from "../lib/readiness";
import { createWalletSigner, describeSendProblem, problemText, type WalletSigner } from "../lib/wallet";

/**
 * Inline "Fix address" control for a Blocked (or could-not-check) winner.
 * The new address goes through the same readiness check as the address-check
 * page (memo-required directory + account exists) before anything is signed.
 * Demo runs are changed by the demo organizer through /api/demo; any other run
 * is changed with the organizer's own wallet through Stellar Wallets Kit.
 */
export function FixAddress({ run, entry, onFixed }: { run: Run; entry: Entry; onFixed: (txHash: string) => void }) {
  const wallet = useWallet();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState<"checking" | "submitting" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isDemo = isDemoRun(run);
  const inputId = `fix-${run.id.toString()}-${entry.index}`;

  async function submit() {
    setError(null);
    const parsed = parseAddressInput(value);
    if (!parsed.ok) {
      setError("Enter a Stellar address that starts with G or M.");
      return;
    }
    setBusy("checking");
    let signer: WalletSigner | null = null;
    try {
      const check = await checkDestination(
        { destination: parsed.destination, label: entry.label, deadline: 0 },
        { horizonUrl: deployment.horizonUrl },
      );
      if (check.status === "error" || check.status === "checking") {
        setError("Could not check that address — nothing was changed. Try again.");
        return;
      }
      if (check.status !== "ready") {
        setError(`${check.detail} Nothing was changed.`);
        return;
      }

      setBusy("submitting");
      let txHash: string;
      if (isDemo) {
        txHash = (await fixDemoAddress(run.id, entry.index, value.trim())).txHash;
      } else {
        const address = wallet.address ?? (await wallet.connect());
        if (!address) {
          setError("Wallet connection was cancelled — nothing was changed.");
          return;
        }
        if (address !== run.organizer) {
          setError("Connect the wallet that created this run to change an address.");
          return;
        }
        signer = await createWalletSigner(address);
        const client = createSignedPurseClient(signer);
        txHash = (await client.setDestination({ organizer: address, runId: run.id, entryIndex: entry.index, destination: parsed.destination })).txHash;
      }
      setOpen(false);
      setValue("");
      if (entry.destination.kind !== "claim") recordFixTx(run.id, entry.index, txHash, entry.destination.address);
      onFixed(txHash);
    } catch (e) {
      if (e instanceof DemoApiError) setError(e.message);
      else if (isDeploymentUnavailable(e)) setError("Purse isn't live on testnet yet.");
      else setError(problemText(describeSendProblem(e, signer?.signed ?? false, "changed")));
    } finally {
      setBusy(null);
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn small" onClick={() => setOpen(true)}>
        Fix address
      </button>
    );
  }

  return (
    <form
      className="stack"
      style={{ marginTop: 8 }}
      onSubmit={(ev) => {
        ev.preventDefault();
        void submit();
      }}
    >
      <label className="field" htmlFor={inputId}>
        <span>New address for {entry.label} (starts with G or M)</span>
        <input
          id={inputId}
          type="text"
          className="mono"
          value={value}
          onChange={(ev) => {
            setValue(ev.target.value);
            setError(null);
          }}
          placeholder="G… or M…"
          autoComplete="off"
          spellCheck={false}
          disabled={busy !== null}
        />
      </label>
      <p className="hint">
        {isDemo
          ? "The demo organizer signs this change on-chain. "
          : "Your wallet signs this change on-chain. "}
        The address is checked first. Nothing is paid until you pay; this winner then joins the next payment.
      </p>
      {isDemo && deployment.sampleWinners?.walletC && value === "" ? (
        <div>
          <button type="button" className="btn small" onClick={() => setValue(deployment.sampleWinners?.walletC ?? "")}>
            Use a sample wallet
          </button>
        </div>
      ) : null}
      {error ? <span className="err" role="alert">{error}</span> : null}
      <div className="row">
        <button type="submit" className="btn small" disabled={busy !== null || value.trim() === ""}>
          {busy === "checking" ? "Checking address…" : busy === "submitting" ? "Waiting for confirmation…" : "Check and save address"}
        </button>
        <button
          type="button"
          className="btn link"
          disabled={busy !== null}
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
