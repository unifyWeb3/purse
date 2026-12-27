import { useEffect, useRef } from "react";
import { useWallet } from "../hooks/useWallet";

/** The wallet list. A native dialog brings the keyboard, Escape and focus handling with it. */
export function WalletDialog() {
  const { choosing } = useWallet();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (choosing) dialog.current?.showModal();
  }, [choosing]);

  if (!choosing) return null;
  const { wallets, choose } = choosing;
  return (
    <dialog ref={dialog} aria-labelledby="wallet-h" onClose={() => choose(null)}>
      <h2 id="wallet-h" className="h3">Connect a wallet</h2>
      <p className="muted small">Set it to Testnet first. Purse asks for your address now, and for a signature only when you save or pay.</p>
      <ul className="plain-list wallet-list">
        {wallets.map((w) => (
          <li key={w.id}>
            {w.ready ? (
              <button type="button" className="btn" onClick={() => choose(w.id)}>
                {w.name}{" "}
                <span className="small muted">{w.id === "albedo" ? "opens a window, nothing to install" : "ready"}</span>
              </button>
            ) : (
              <a className="btn" href={w.url} target="_blank" rel="noreferrer noopener">
                {w.name}{" "}
                <span className="small muted">not found here, get it ↗</span>
              </a>
            )}
          </li>
        ))}
      </ul>
      <form method="dialog"><button type="submit" className="btn link">Cancel</button></form>
    </dialog>
  );
}
