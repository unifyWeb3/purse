import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { contractForRun, type Entry, type Run } from "@purse/client";
import { RunGate } from "../components/RunGate";
import { AccountLink, Chip, ContractLink, Notice, TxLink, useTitle } from "../components/ui";
import { ClaimPurse } from "../components/Purse";
import { SendPrize } from "../components/SendPrize";
import { deployment } from "../deployment";
import { buildClaimArgs, claimSecretMatchesPubkey, parseClaimSecretFromHash, signClaimMessage } from "../lib/claim";
import { browserSupportsPasskeys, classifyClaimError, CLAIM_ERROR_COPY, type ClaimErrorCopy } from "../lib/claimErrors";
import { parseEntryIndexParam } from "../lib/client";
import { nameClass, runName } from "../lib/entryView";
import { receiptPath } from "../lib/explorer";
import { formatRate, formatUsdCents, formatUtcDate, formatUtcDateTime, formatUtcDeadline, formatXlm } from "../lib/format";
import { createPasskeyKit } from "../lib/passkeyKit";
import { roundByEntry } from "../lib/rounds";
import { useRunBytes } from "../hooks/useRunBytes";
import { useRunTxs } from "../hooks/useRunTxs";
import { recordClaimTx } from "../lib/txstore";
import { hasRoomForClaims } from "../lib/verifyReceipt";

type Step = "idle" | "passkey" | "submitting" | "done";

interface KitHandle {
  kit: import("smart-account-kit").SmartAccountKit;
  contractId: string | null;
}

function InvalidLink({ reason }: { reason?: string }) {
  return (
    <div className="claim-wrap stack">
      <h1 className="big">This claim link isn't valid</h1>
      <p>{reason ?? "The part after # is missing or damaged, and it is needed to claim."} Ask the organizer to send you the full link again.</p>
    </div>
  );
}

/** The prize, the sender and the state of the money, in the order a stranger asks about them. */
export function ClaimView({ run, entry, secret, reload }: { run: Run; entry: Entry; secret: string | null; reload: () => void }) {
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<ClaimErrorCopy | null>(null);
  const [done, setDone] = useState<{ hash: string; account: string } | null>(null);
  const handle = useRef<KitHandle | null>(null);
  const now = Math.floor(Date.now() / 1000);
  const expired = entry.status === "held" && now > entry.deadline;
  const txs = useRunTxs(run, entry.status === "claimed");
  const claimTx = done?.hash ?? txs.claims[String(entry.index)];
  const busy = step === "passkey" || step === "submitting";
  // The rate of the payment round that funded this prize (a run can be paid in several rounds).
  const round = roundByEntry(run.receipts).get(entry.index);
  const proof = round !== undefined ? run.receipts[round - 1].rate : null;

  async function claim() {
    setError(null);
    if (!browserSupportsPasskeys()) {
      setError({ kind: "unsupported", title: "Passkeys aren't available here", message: CLAIM_ERROR_COPY.unsupported, canRetry: false });
      return;
    }
    if (!secret) return;
    const purse = contractForRun(run.id).contractId;
    try {
      if (!handle.current) {
        handle.current = { kit: await createPasskeyKit(), contractId: null };
      }
      const h = handle.current;

      // 1. Passkey + sponsored smart-account deployment (skipped on retry).
      if (!h.contractId) {
        setStep("passkey");
        const created = await h.kit.createWallet("Purse", entry.label, {
          autoSubmit: true,
          autoFund: false,
          nativeTokenContract: deployment.xlmSac,
        });
        if (created.submitResult && !created.submitResult.success) throw created.submitResult.error;
        h.contractId = created.contractId;
      }

      // 2. One-time key signs (run, entry, destination); the smart account submits the claim.
      setStep("submitting");
      const signature = signClaimMessage(secret, run.id, entry.index, h.contractId);
      const args = buildClaimArgs(run.id, entry.index, h.contractId, signature);
      const result = await h.kit.executeAndSubmit(purse, "claim", args);
      if (!result.success) throw result.error;

      recordClaimTx(run.id, entry.index, result.hash);
      setDone({ hash: result.hash, account: h.contractId });
      setStep("done");
      reload();
    } catch (e) {
      setError(classifyClaimError(e, formatUtcDeadline(entry.deadline)));
      // The claim may have gone through even though the answer was lost, so keep looking for a while.
      for (const ms of [0, 5_000, 15_000, 30_000, 60_000]) window.setTimeout(reload, ms);
      setStep("idle");
    }
  }

  const account = done?.account ?? (entry.status === "claimed" ? entry.claimTo : null);
  const bytes = useRunBytes(run);
  const noRoom = bytes !== undefined && !hasRoomForClaims(run, bytes);
  const claimed = entry.status === "claimed" || step === "done";
  const open = entry.status === "held" && !expired && !claimed;

  // Have the passkey code ready, so the device asks as soon as the button is pressed.
  useEffect(() => {
    if (open) void import("smart-account-kit").catch(() => undefined);
  }, [open]);
  // The button is gone after a claim, so say what happened and put the keyboard there.
  const outcome = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (step === "done") outcome.current?.focus();
  }, [step]);

  return (
    <div className="claim">
      <div className="claim-wrap claim-head">
        <ClaimPurse open={claimed} />
        <p>{claimed ? "Your prize from" : "A prize from"}</p>
        <p className={`big${nameClass(run.name)}`}>{runName(run)}</p>
      </div>

      <section className="claim-wrap slip stack" aria-label="Your prize">
        <div>
          <p className="muted">For {entry.label}</p>
          <h1 className="claim-amount num">{formatUsdCents(entry.usdCents)}</h1>
          <p className="muted num">
            {entry.stroops > 0n && proof
              ? `${formatXlm(entry.stroops)} XLM, at $${formatRate(proof.medianPrice)} each on ${formatUtcDate(proof.observedAt)}. Test money on Stellar testnet, worth nothing outside it.`
              : "The XLM amount is fixed when the organizer pays the run."}
          </p>
        </div>

        {claimed ? (
          <div className="stack" role="status" tabIndex={-1} ref={outcome}>
            <Chip tone="ok"><strong>Claimed{entry.claimedAt > 0 ? ` on ${formatUtcDateTime(entry.claimedAt)}` : ""}</strong></Chip>
            <p>
              The {formatXlm(entry.stroops)} XLM went to {account ? <>the account <ContractLink id={account} /></> : "a new account"}. Only the passkey that claimed it can open that account.
              {claimTx ? <> <TxLink hash={claimTx} label="See the transaction ↗" /></> : null}
            </p>
          </div>
        ) : entry.status === "pending" ? (
          <Notice tone="warn" title="Not funded yet">The organizer hasn't paid this run yet, so there's nothing to claim. Check back soon.</Notice>
        ) : entry.status === "reclaimed" ? (
          <Notice tone="warn" title="Returned to the organizer">The claim deadline passed and the organizer reclaimed this prize.</Notice>
        ) : expired ? (
          <Notice tone="warn" title={`This claim expired on ${formatUtcDeadline(entry.deadline)}`}>Only the organizer can take it back now. Ask them about it.</Notice>
        ) : open ? (
          <>
            <Chip tone="accent">Waiting for you until {formatUtcDeadline(entry.deadline)}</Chip>
            {noRoom ? <Notice tone="bad" title="This prize probably can't be claimed">The organizer saved so much in this run that a claim no longer fits. Ask them to pay you another way.</Notice> : null}
            <button type="button" className="btn primary wide" onClick={claim} disabled={busy}>
              {step === "passkey" ? "Creating your account…" : step === "submitting" ? "Claiming…" : error?.canRetry && handle.current?.contractId ? "Try again" : "Claim my prize"}
            </button>
            <p role="status" className={busy ? undefined : "sr-only"}>
              {step === "passkey" ? "Step 1 of 2. Say yes when your device asks for your face, fingerprint or screen lock." : step === "submitting" ? "Step 2 of 2. Sending the prize to your account. You may be asked once more." : ""}
            </p>
            {error ? (
              <Notice tone="bad" title={error.title}>
                {error.message}
                {error.canRetry && handle.current?.contractId ? " Your passkey is already made, so trying again won't create another." : ""}
              </Notice>
            ) : null}
            {busy ? null : (
              <p>Your device makes a passkey: it asks for your face, fingerprint or screen lock. That opens an account only you control, and the prize goes there. No wallet, no XLM and no fee.</p>
            )}
          </>
        ) : null}
      </section>

      <div className="claim-wrap stack-lg claim-below">
        {account ? <SendPrize account={account} kit={handle.current?.kit ?? null} /> : null}

        <section className="stack small" aria-labelledby="who-h">
          <h2 id="who-h" className="h3">Who is this from?</h2>
          <p>
            The Stellar account <AccountLink address={run.organizer} /> made this payout and named it. Its <Link to={receiptPath(run.id)} reloadDocument>public receipt</Link> lists every prize in it.
            Anyone can give a payout any name, so if you weren't expecting this, ask the organizer first.
          </p>
          {open ? <p>Claiming never asks for money, a password or a recovery phrase. Whoever opens this link first can claim the prize, so don't share it.</p> : null}
        </section>
      </div>
    </div>
  );
}

function ClaimPage() {
  useTitle("Claim your prize");
  const { runId, entryIndex } = useParams();
  const location = useLocation();
  const index = parseEntryIndexParam(entryIndex);
  const secret = parseClaimSecretFromHash(location.hash);

  if (index === null) return <InvalidLink reason="It doesn't point to a prize." />;
  return (
    <RunGate param={runId}>
      {(run, reload) => {
        const entry = run.entries[index];
        if (!entry || entry.destination.kind !== "claim") return <InvalidLink reason="It doesn't point to a prize that can be claimed." />;
        // Once claimed, the key in the link is spent, so the page works without it.
        if (entry.status === "claimed") return <ClaimView run={run} entry={entry} secret={null} reload={reload} />;
        if (!secret.ok) return <InvalidLink />;
        if (!claimSecretMatchesPubkey(secret.secret, entry.destination.pubkeyHex)) return <InvalidLink reason={CLAIM_ERROR_COPY.invalidLink} />;
        return <ClaimView run={run} entry={entry} secret={secret.secret} reload={reload} />;
      }}
    </RunGate>
  );
}

export default ClaimPage;
