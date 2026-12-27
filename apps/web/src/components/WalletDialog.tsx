import { useEffect, useRef } from "react";
import { useWallet } from "../hooks/useWallet";

/** The wallet list, then the wait for the chosen wallet. A native dialog brings the keyboard, Escape and focus with it. */
export function WalletDialog() {
  const { dialog } = useWallet();
  const element = useRef<HTMLDialogElement>(null);
  const open = dialog !== null;
  useEffect(() => {
    if (open) element.current?.showModal();
  }, [open]);

  if (!dialog) return null;
  const close = () => (dialog.step === "choose" ? dialog.choose(null) : dialog.cancel());
  return (
    <dialog ref={element} aria-labelledby="wallet-h" onClose={close} onClick={(e) => e.target === element.current && close()}>
      <div className="dialog-body">
        {dialog.step === "wait" ? (
          <div role="status">
            <h2 id="wallet-h" className="h3">Waiting for {dialog.name}</h2>
            <p>Say yes in its window. If you don't see one, look behind this window or open the extension.</p>
          </div>
        ) : (
          <>
            <h2 id="wallet-h" className="h3">Connect a wallet</h2>
            <p className="muted small">Set it to Testnet first. Purse asks for your address now, and for a signature only when you save or pay.</p>
            <ul className="plain-list wallet-list">
              {dialog.wallets.map((w) => (
                <li key={w.id}>
                  {w.ready ? (
                    <button type="button" className="btn" onClick={() => dialog.choose(w)}>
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
          </>
        )}
        <button type="button" className="btn link" onClick={close}>Cancel</button>
      </div>
    </dialog>
  );
}
