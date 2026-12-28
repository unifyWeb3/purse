import { useCallback, useEffect, useRef, useState } from "react";
import type { Entry, Run } from "@purse/client";
import { useWallet } from "../hooks/useWallet";
import { signClaimMessage } from "../lib/claim";
import { createSignedPurseClient, getPurseClient } from "../lib/client";
import { claimPrize } from "../lib/deliver";
import { formatXlm, formatXlmRounded } from "../lib/format";
import { settle } from "../lib/settle";
import { createWalletSigner } from "../lib/wallet";
import { walletFunds } from "../lib/walletFunds";
import { Notice } from "./ui";

/** What this claim would cost the wallet, asked of the network before anything is signed. */
type Fee = { state: "reading" } | { state: "ready"; most: bigint } | { state: "missing" } | { state: "low"; most: bigint } | { state: "unavailable" };

/**
 * Claim a prize into a wallet the winner already has. The link's one-time key signs for that wallet's
 * address, so the prize can go nowhere else, and the wallet sends the claim and pays its network fee.
 */
export function ClaimToWallet({ run, entry, secret, onClaimed, onGone, onBusy }: { run: Run; entry: Entry; secret: string; onClaimed: (txHash: string | null, address: string) => void; onGone: (address: string) => void; onBusy: (busy: boolean) => void }) {
  const wallet = useWallet();
  const { address } = wallet;
  const [fee, setFee] = useState<Fee>({ state: "reading" });
  const [asked, setAsked] = useState(0);
  const [step, setStep] = useState<"idle" | "approve" | "confirming" | "slow">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const params = useCallback((to: string) => ({ runId: run.id, entryIndex: entry.index, destination: to, signature: signClaimMessage(secret, run.id, entry.index, to) }), [run.id, entry.index, secret]);

  useEffect(() => {
    if (!address) return;
    let live = true;
    setFee({ state: "reading" });
    (async (): Promise<Fee> => {
      const funds = await walletFunds(address);
      if (funds.state === "missing") return { state: "missing" };
      const most = await getPurseClient().claimFee(params(address));
      return funds.spendable < most ? { state: "low", most } : { state: "ready", most };
    })().then(
      (f) => live && setFee(f),
      () => live && setFee({ state: "unavailable" }),
    );
    return () => {
      live = false;
    };
  }, [address, params, asked]);

  async function claim(to: string) {
    setProblem(null);
    setStep("approve");
    onBusy(true);
    const end = await claimPrize(to, {
      readPrize: async () => (await getPurseClient().getRun(run.id))?.entries[entry.index] ?? null,
      settle: (tx, overtaken) => settle(tx, { overtaken, stop: () => gone.current }),
      send: async (onSigned) => createSignedPurseClient(await createWalletSigner(to, onSigned)).claim(params(to)),
      onSigned: () => setStep("confirming"),
      onUnknown: () => setStep("slow"),
    });
    if (gone.current || end.kind === "left") return;
    setStep("idle");
    onBusy(false);
    if (end.kind === "claimed") onClaimed(end.txHash, to);
    else if (end.kind === "gone") onGone(to);
    else setProblem(end.message);
  }

  if (!address) {
    return (
      <>
        <button type="button" className="btn primary wide" onClick={() => void wallet.connect()} disabled={wallet.busy}>{wallet.busy ? "Connecting…" : "Connect my wallet"}</button>
        {wallet.error ? <p className="err" role="alert">{wallet.error}</p> : null}
        <p>Set your wallet to Testnet. Tested with Varial (formerly Freighter) and Albedo. Hana and Rabet are offered too.</p>
      </>
    );
  }

  const busy = step !== "idle";
  return (
    <>
      <dl className="facts">
        <div><dt>Goes to</dt><dd className="mono">{address}</dd></div>
        <div><dt>You receive</dt><dd className="num">{formatXlm(entry.stroops)} XLM</dd></div>
        <div>
          <dt>Network fee</dt>
          <dd className="num" role="status">{fee.state === "ready" || fee.state === "low" ? `at most ${formatXlmRounded(fee.most)} XLM, from this wallet` : fee.state === "reading" ? "asking the network…" : "unavailable"}</dd>
        </div>
      </dl>
      {fee.state === "missing" ? (
        <Notice tone="warn" title="This wallet isn't on Stellar testnet yet">It has no XLM to pay the network fee with. Connect another wallet, or create one with a passkey, which is free.</Notice>
      ) : fee.state === "low" ? (
        <Notice tone="warn" title="Not enough XLM for the network fee">Connect another wallet, or create one with a passkey, which is free.</Notice>
      ) : fee.state === "unavailable" ? (
        <Notice tone="warn" title="The network couldn't be asked" action={<button type="button" className="btn" onClick={() => setAsked((n) => n + 1)}>Ask again</button>}>Nothing was sent, and your prize is unchanged.</Notice>
      ) : null}
      <button type="button" className="btn primary wide" onClick={() => void claim(address)} disabled={busy || fee.state !== "ready"}>
        {step === "approve" ? "Approve it in your wallet…" : busy ? "Confirming…" : `Claim ${formatXlmRounded(entry.stroops)} XLM`}
      </button>
      <p role="status">
        {step === "approve"
          ? "Your wallet shows one transaction: a claim on the Purse contract. It moves none of your own XLM except the fee."
          : step === "confirming"
            ? "Signed. The prize arrives in this same transaction, usually within a few seconds."
            : step === "slow"
              ? "The network is slow to answer. This page keeps asking and shows the result as soon as it's certain. Don't claim again."
              : "Your wallet asks you to approve one transaction. The prize arrives in that same transaction."}
      </p>
      {problem ? <Notice tone="bad" title="Not claimed yet">{problem}</Notice> : null}
      {busy ? null : <button type="button" className="btn link" onClick={() => void wallet.connect()} disabled={wallet.busy}>Use another wallet</button>}
    </>
  );
}
