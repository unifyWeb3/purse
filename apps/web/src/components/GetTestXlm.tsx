import { useState } from "react";
import { fundWithTestXlm } from "../lib/friendbot";

/** Friendbot, Stellar's faucet, creates a testnet account with 10,000 test XLM. */
export function GetTestXlm({ address, onFunded }: { address: string; onFunded: () => void }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  return (
    <span className="row">
      <button
        type="button"
        className="btn small"
        disabled={state === "busy"}
        onClick={() => {
          setState("busy");
          void fundWithTestXlm(address).then((ok) => {
            setState(ok ? "idle" : "failed");
            if (ok) onFunded();
          });
        }}
      >
        {state === "busy" ? "Getting test XLM…" : "Get test XLM"}
      </button>
      {state === "failed" ? <span className="err" role="alert">The faucet didn't answer. Try again in a minute.</span> : null}
    </span>
  );
}
