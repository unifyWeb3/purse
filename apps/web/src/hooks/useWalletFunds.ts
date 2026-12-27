import { useCallback, useEffect, useState } from "react";
import { walletFunds, type WalletFunds } from "../lib/walletFunds";

/** What the connected wallet can spend. `unavailable` is shown as such, never as zero. */
export function useWalletFunds(address: string | null): { funds: WalletFunds | { state: "loading" | "unavailable" } | null; refresh: () => void } {
  const [found, setFound] = useState<{ address: string; funds: WalletFunds | { state: "unavailable" } } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!address) return;
    let live = true;
    walletFunds(address).then(
      (funds) => live && setFound({ address, funds }),
      () => live && setFound({ address, funds: { state: "unavailable" } }),
    );
    return () => {
      live = false;
    };
  }, [address, tick]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { funds: address === null ? null : found?.address === address ? found.funds : { state: "loading" }, refresh };
}
