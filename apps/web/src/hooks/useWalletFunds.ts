import { useCallback, useEffect, useState } from "react";
import { walletFunds, type WalletFunds } from "../lib/walletFunds";
import { useNewest } from "./useNewest";

/** What the connected wallet can spend. `unavailable` is shown as such, never as zero. */
export function useWalletFunds(address: string | null): { funds: WalletFunds | { state: "loading" | "unavailable" } | null; refresh: () => void } {
  const [found, setFound] = useState<{ address: string; funds: WalletFunds | { state: "unavailable" } } | null>(null);
  const [tick, setTick] = useState(0);
  const ask = useNewest();
  useEffect(() => {
    if (!address) return;
    const isNews = ask();
    // `found` names its address, so an answer about an earlier wallet is never shown for this one.
    walletFunds(address).then(
      (funds) => isNews() && setFound({ address, funds }),
      // A look that failed doesn't take back what is known.
      () => isNews() && setFound((now) => (now?.address === address && now.funds.state === "ready" ? now : { address, funds: { state: "unavailable" } })),
    );
  }, [address, tick, ask]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { funds: address === null ? null : found?.address === address ? found.funds : { state: "loading" }, refresh };
}
