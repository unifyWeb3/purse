import { roundByEntry } from "../lib/rounds";
import { useRef, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import type { Entry, Run } from "@purse/client";
import { RunGate, NoRun } from "../components/RunGate";
import { ContractLink, Notice, TxLink } from "../components/ui";
import { CLAIM_ACCOUNT_WASM_HASH, RELAYER_PROXY_URL, WEBAUTHN_VERIFIER_ADDRESS } from "../constants";
import { deployment, deployedContractId } from "../deployment";
import { buildClaimArgs, claimSecretMatchesPubkey, parseClaimSecretFromHash, signClaimMessage } from "../lib/claim";
import { browserSupportsPasskeys, classifyClaimError, CLAIM_ERROR_COPY, type ClaimErrorCopy } from "../lib/claimErrors";
import { parseEntryIndexParam } from "../lib/client";
import { formatRate, formatUsdCents, formatUtcDate, formatUtcDateTime, formatUtcDeadline, formatXlm } from "../lib/format";
import { getRunTxs } from "../lib/runTxs";
import { recordClaimTx } from "../lib/txstore";

type Step = "idle" | "passkey" | "submitting" | "done";

interface KitHandle {
  kit: import("smart-account-kit").SmartAccountKit;
  contractId: string | null;
}

function InvalidLink({ reason }: { reason?: string }) {
  return (
    <div className="claim-wrap stack">
      <h1 className="big">This claim link isn't valid</h1>
      <p className="muted">{reason ?? "Ask the organizer to send the full link again — the part after # is needed to claim."}</p>
    </div>
  );
}

function PrizeHeader({ run, entry }: { run: Run; entry: Entry }) {
  // The rate of the payment round that funded this prize (a run can be paid in several rounds).
  const round = roundByEntry(run.receipts).get(entry.index);
  const proof = round !== undefined ? run.receipts[round - 1].rate : null;
  return (
    <div className="stack">
      <p className="eyebrow">{entry.label} — your prize</p>
      <p className="claim-amount num" aria-label="Prize amount">
        {formatUsdCents(entry.usdCents)} = {entry.stroops > 0n ? `${formatXlm(entry.stroops)} XLM` : <span className="muted">XLM amount unavailable</span>}
      </p>
      {proof ? (
        <p className="muted">at ${formatRate(proof.medianPrice)} per XLM — the rate on {formatUtcDate(proof.observedAt)} (midpoint of Reflector and RedStone)</p>
      ) : (
        <p className="muted">The XLM amount is fixed when the organizer pays the run.</p>
      )}
    </div>
  );
}

function ClaimView({ run, entry, secret, reload }: { run: Run; entry: Entry; secret: string; reload: () => void }) {
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<ClaimErrorCopy | null>(null);
  const [done, setDone] = useState<{ hash: string; account: string } | null>(null);
  const handle = useRef<KitHandle | null>(null);
  const now = Math.floor(Date.now() / 1000);
  const expired = entry.status === "held" && now > entry.deadline;
  const txs = getRunTxs(run.id);
  const claimTx = done?.hash ?? txs.claims[String(entry.index)];
  const busy = step === "passkey" || step === "submitting";

  async function claim() {
    setError(null);
    if (!browserSupportsPasskeys()) {
      setError({ kind: "unsupported", title: "Passkeys aren't available here", message: CLAIM_ERROR_COPY.unsupported, canRetry: false });
      return;
    }
    const purse = deployedContractId();
    if (!purse) return;
    try {
      if (!handle.current) {
        const { SmartAccountKit, IndexedDBStorage } = await import("smart-account-kit");
        handle.current = {
          kit: new SmartAccountKit({
            rpcUrl: deployment.rpcUrl,
            networkPassphrase: deployment.networkPassphrase,
            accountWasmHash: CLAIM_ACCOUNT_WASM_HASH,
            webauthnVerifierAddress: WEBAUTHN_VERIFIER_ADDRESS,
            relayerUrl: RELAYER_PROXY_URL,
            storage: new IndexedDBStorage(),
            indexerUrl: false,
            rpName: "Purse",
          }),
          contractId: null,
        };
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
      setStep("idle");
    }
  }

  return (
    <div className="claim-wrap stack-lg">
      <PrizeHeader run={run} entry={entry} />

      {entry.status === "pending" ? (
        <Notice tone="warn" title="Not funded yet">The organizer hasn't paid this run yet, so there's nothing to claim. Check back soon.</Notice>
      ) : entry.status === "claimed" || step === "done" ? (
        <Notice tone="ok" title={`Claimed — ${formatXlm(entry.stroops)} XLM is in your smart account`}>
          <span className="stack" style={{ display: "block" }}>
            {done || entry.claimTo ? <span style={{ display: "block" }}>Smart account: <ContractLink id={done?.account ?? entry.claimTo} /></span> : null}
            {entry.claimedAt > 0 ? <span style={{ display: "block" }}>Claimed on {formatUtcDateTime(entry.claimedAt)}</span> : null}
            {claimTx ? <span style={{ display: "block" }}>Transaction: <TxLink hash={claimTx} /></span> : null}
            <span style={{ display: "block" }}>This link is used up. The prize is in your account.</span>
          </span>
        </Notice>
      ) : entry.status === "reclaimed" ? (
        <Notice tone="warn" title="Returned to the organizer">The claim deadline passed and the organizer reclaimed this prize.</Notice>
      ) : expired ? (
        <Notice tone="warn" title={`This claim expired on ${formatUtcDeadline(entry.deadline)}`}>The organizer can reclaim it.</Notice>
      ) : entry.status === "held" ? (
        <div className="stack">
          <p><span className="chip accent">Waiting to be claimed</span> <span className="muted">deadline: {formatUtcDeadline(entry.deadline)}</span></p>
          <div className="row">
            <button type="button" className="btn primary" onClick={claim} disabled={busy}>
              {step === "passkey" ? "Creating passkey…" : step === "submitting" ? "Submitting claim…" : error?.canRetry && handle.current?.contractId ? "Try again" : "Create a passkey & claim"}
            </button>
          </div>
          <p className="muted small">No wallet or XLM needed. Fees are sponsored.</p>
          <div className="steps small" aria-live="polite">
            <span className={`chip ${step === "passkey" ? "accent busy" : step === "submitting" || handle.current?.contractId ? "ok" : "muted"}`}>Create passkey and smart account</span>
            <span className={`chip ${step === "submitting" ? "accent busy" : "muted"}`}>Submit claim</span>
          </div>
          {error ? (
            <Notice tone="bad" title={error.title}>
              {error.message}
              {error.canRetry && handle.current?.contractId ? " Your passkey is already made — retrying won't create another." : ""}
            </Notice>
          ) : null}
          <p className="muted small">
            A passkey is made on this device (Face ID, fingerprint or screen lock). Your prize goes to the smart account that passkey controls.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function ClaimPage() {
  const { runId, entryIndex } = useParams();
  const location = useLocation();
  const index = parseEntryIndexParam(entryIndex);
  const secret = parseClaimSecretFromHash(location.hash);

  if (index === null) return <NoRun />;
  return (
    <RunGate param={runId}>
      {(run, reload) => {
        const entry = run.entries[index];
        if (!entry || entry.destination.kind !== "claim") return <InvalidLink reason="This link doesn't point to a claimable prize." />;
        if (!secret.ok) return <InvalidLink />;
        if (!claimSecretMatchesPubkey(secret.secret, entry.destination.pubkeyHex)) return <InvalidLink reason={CLAIM_ERROR_COPY.invalidLink} />;
        return <ClaimView run={run} entry={entry} secret={secret.secret} reload={reload} />;
      }}
    </RunGate>
  );
}

export default ClaimPage;
