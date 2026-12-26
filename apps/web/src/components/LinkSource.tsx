import type { TxSource } from "../hooks/useRunTxs";

const TEXT = {
  looking: "Looking up the transactions…",
  events: "Amounts come from the contract. Transaction links were read just now from its recent events.",
  history: "Amounts come from the contract. Transaction links were found just now in Stellar's full history and matched to this receipt by time and amount.",
  saved: "Amounts come from the contract. Transaction links are a saved copy: the network couldn't confirm them just now, so open one to check it.",
  none: "Amounts come from the contract. The transaction links couldn't be looked up just now. Reload to try again.",
};

/** Says which parts of a receipt were read from the network and which are a saved copy. */
export function LinkSource({ source, hasLinks }: { source: TxSource; hasLinks: boolean }) {
  const key = source === "saved" && !hasLinks ? "none" : source;
  return (
    <p className="muted small" role="status" data-source={source}>
      {TEXT[key]}
    </p>
  );
}
