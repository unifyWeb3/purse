import { quoteStroops } from "./format";

/** A little more than is missing, so the next small move of the price doesn't ask for it again. */
const EXTRA_PERCENT = 5n;

/** How much XLM a lock needs before it can pay at this price: null when it holds enough. */
export function shortfall(promisedCents: bigint, held: bigint, median: bigint): { missing: bigint; add: bigint } | null {
  const needed = quoteStroops(promisedCents, median);
  if (needed <= held) return null;
  return { missing: needed - held, add: needed - held + (needed * EXTRA_PERCENT + 99n) / 100n };
}
