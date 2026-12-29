import { useState } from "react";
import { ClaspClient, type Lock } from "@purse/client/clasp";
import { useRate } from "../hooks/data";
import { useWallet } from "../hooks/useWallet";
import { formatUsdCents, formatXlmRounded } from "../lib/format";
import { lockProblem } from "../lib/lockForm";
import { shortfall } from "../lib/shortfall";
import { createWalletSigner } from "../lib/wallet";
import { Notice } from "./ui";

/** When XLM has fallen further than the cushion, the contract pays nobody until somebody adds some. Anyone can. */
export function AddXlm({ lock, reload }: { lock: Lock; reload: () => void }) {
  const { load } = useRate();
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const median = load.state === "ready" && load.data.status === "fresh" ? load.data.proof.medianPrice : null;
  const short = lock.state.kind === "locked" && median !== null ? shortfall(lock.promisedCents, lock.held, median) : null;
  if (!short) return null;

  async function add(stroops: bigint) {
    setSaid(null);
    setBusy(true);
    let signed = false;
    try {
      const from = wallet.address ?? (await wallet.connect());
      if (!from) return;
      const signTransaction = await createWalletSigner(from, () => { signed = true; });
      await new ClaspClient({ signTransaction, publicKey: from }).add({ id: lock.id, from, stroops });
    } catch (e) {
      const end = lockProblem(e, signed);
      setSaid(end.kind === "unknown" ? "Not confirmed yet. It may still arrive, so wait until this notice changes before you add more." : end.kind === "failed" ? "The network turned it down, so nothing left your wallet. Try again." : end.message);
    } finally {
      setBusy(false);
      reload();
    }
  }

  return (
    <Notice tone="warn" title={`XLM has fallen, so ${formatXlmRounded(short.missing)} XLM is missing`} action={<button type="button" className="btn" onClick={() => void add(short.add)} disabled={busy || wallet.busy}>{busy ? "Adding…" : `Add ${formatXlmRounded(short.add)} XLM`}</button>}>
      <p>At today&rsquo;s price this lock can&rsquo;t pay {formatUsdCents(lock.promisedCents)}, and the contract never pays less than was promised. Anyone can add XLM from their wallet. What isn&rsquo;t needed goes to the sponsor, not back to you.</p>
      {said ? <p role="alert">{said}</p> : null}
    </Notice>
  );
}
