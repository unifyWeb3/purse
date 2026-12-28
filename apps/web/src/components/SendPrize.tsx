import { useCallback, useEffect, useState } from "react";
import type { SmartAccountKit } from "smart-account-kit";
import { deployment } from "../deployment";
import { parseAddressInput } from "../lib/address";
import { browserSupportsPasskeys, CLAIM_ERROR_COPY, classifyClaimError } from "../lib/claimErrors";
import { formatXlm } from "../lib/format";
import { createPasskeyKit } from "../lib/passkeyKit";
import { checkDestination } from "../lib/readiness";
import { stroopsToKitAmount, xlmBalance } from "../lib/xlmBalance";
import { CopyButton, Notice, Skeleton, TxLink } from "./ui";

/** Lets a winner send their XLM on from the passkey account. Same address check as payouts; fees are sponsored. */
export function SendPrize({ account, mine, kit: openKit }: { account: string; /** This page claimed it. Otherwise only the passkey can tell. */ mine: boolean; kit: SmartAccountKit | null }) {
  // undefined while it is being read, null when it could not be
  const [balance, setBalance] = useState<bigint | null | undefined>(undefined);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ hash: string; amount: bigint } | null>(null);

  const refresh = useCallback(() => {
    xlmBalance(account).then(setBalance, () => setBalance(null));
  }, [account]);
  useEffect(refresh, [refresh]);

  async function send() {
    setError(null);
    const parsed = parseAddressInput(value);
    if (!parsed.ok || parsed.destination.kind !== "wallet") return setError("Enter a Stellar address that starts with G.");
    if (!browserSupportsPasskeys()) return setError(CLAIM_ERROR_COPY.unsupported);
    if (!balance || balance <= 0n) return;
    setBusy(true);
    let sending = false;
    try {
      const check = await checkDestination({ destination: parsed.destination, label: "", deadline: 0 }, { horizonUrl: deployment.horizonUrl });
      if (check.status !== "ready") {
        setError(check.status === "blocked" ? `${check.detail} Nothing was sent.` : "Could not check that address. Nothing was sent. Try again.");
        return;
      }
      const kit = openKit ?? (await createPasskeyKit());
      if (kit.contractId !== account) {
        const session = await kit.connectWallet();
        if (session?.contractId !== account) await kit.connectWallet({ contractId: account, fresh: true });
      }
      if (kit.contractId !== account) {
        setError("That passkey belongs to a different account. Use the one you claimed with.");
        return;
      }
      sending = true;
      const result = await kit.transfer(deployment.xlmSac, parsed.destination.address, stroopsToKitAmount(balance));
      if (!result.success) throw result.error;
      setSent({ hash: result.hash, amount: balance });
      setValue("");
      refresh();
    } catch (e) {
      const kind = classifyClaimError(e).kind;
      setError(kind === "cancelled" ? "Passkey step cancelled. Nothing was sent." : !sending ? "This device has no passkey for that account, or it didn't answer. Nothing was sent. Use the device you claimed with." : "We couldn't confirm the transfer. Reload to see your balance before you try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <Notice tone="ok" title={`Sent ${formatXlm(sent.amount)} XLM`}>
        Transaction: <TxLink hash={sent.hash} />
      </Notice>
    );
  }
  if (balance === undefined) return <Skeleton height={190} />;
  if (balance === null) return null;
  if (balance === 0n) return <p className="muted">This account is empty: the prize has been sent on.</p>;

  return (
    <form
      className="stack"
      onSubmit={(ev) => {
        ev.preventDefault();
        void send();
      }}
    >
      <label className="field" htmlFor="send-to">
        <span className="h3">{mine ? `Send your ${formatXlm(balance)} XLM to another wallet` : `Your account? Send its ${formatXlm(balance)} XLM to another wallet`}</span>
        <input id="send-to" type="text" className="mono" placeholder="G…" autoComplete="off" spellCheck={false} value={value} disabled={busy} onChange={(ev) => setValue(ev.target.value)} />
      </label>
      {error ? <span className="err" role="alert">{error}</span> : null}
      <div className="row">
        <button type="submit" className="btn primary" disabled={busy || value.trim() === ""}>{busy ? "Sending…" : "Send with passkey"}</button>
        <span className="muted small">{value.trim() === "" ? "Enter the address to send it to. No fee, and it is checked first." : "No fee. The address is checked first."}</span>
      </div>
      {mine ? (
        <p className="small">
          Or leave it where it is: the account is yours. Keep this page's link, it brings you back here to send the prize on. <CopyButton text={() => window.location.href} label="Copy this page's link" />
        </p>
      ) : (
        <p className="small">Only the passkey that claimed the prize can do this. Your device asks for it.</p>
      )}
    </form>
  );
}
