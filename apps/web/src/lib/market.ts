import { retryRead } from "@purse/client";
import { PRICE_SCALE } from "./format";
import { toStroops } from "./runHistory";

/**
 * What XLM really traded for at a moment in the past: every trade against Circle's USDC on the main
 * network's own exchange, which Horizon keeps by the minute for about a year. A second opinion only.
 * The contract never reads it, and no payment waits for it.
 */
export const MAINNET_HORIZON = "https://horizon.stellar.org";
/** Circle's issuer, as published in https://circle.com/.well-known/stellar.toml */
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

/** Minutes on each side of the moment, and the size of one step. The wider look is for quiet hours. */
const WINDOWS = [{ minutes: 5, step: 60 }, { minutes: 60, step: 300 }] as const;
/** Fewer trades than this, or less money, and one person could have set the average. */
const MIN_TRADES = 20;
const MIN_USD = 500n * 10_000_000n;

export interface MarketPrice {
  /** Dollars per XLM, 14 decimals like the contract's: all the dollars divided by all the XLM. */
  price: bigint;
  trades: number;
  /** Dollars traded, 7 decimals. */
  usd: bigint;
  /** Unix seconds. */
  from: number;
  to: number;
  /** The same numbers, for anyone who wants to add them up. */
  url: string;
  steps: MarketStep[];
}

/** One minute of trades, or five in the wider look. */
export interface MarketStep {
  at: number;
  trades: number;
  xlm: bigint;
  usd: bigint;
}

interface Step {
  timestamp: string;
  trade_count: string;
  base_volume: string;
  counter_volume: string;
}

/** The trades around a moment, or null when there were too few to call it a market. */
export async function marketAt(time: number, fetchImpl: typeof fetch = fetch, waitsMs: readonly number[] = [400, 1_200]): Promise<MarketPrice | null> {
  for (const { minutes, step } of WINDOWS) {
    const at = time - (time % step);
    const from = at - minutes * 60;
    const to = at + minutes * 60 + step;
    const url = `${MAINNET_HORIZON}/trade_aggregations?base_asset_type=native&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}&resolution=${step * 1000}&start_time=${from * 1000}&end_time=${to * 1000}&order=asc&limit=200`;
    const records = await retryRead(async () => {
      const res = await fetchImpl(url, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
      return ((await res.json()) as { _embedded: { records: Step[] } })._embedded.records;
    }, waitsMs);
    const steps = records.map((r) => ({ at: Number(r.timestamp) / 1000, trades: Number(r.trade_count), xlm: toStroops(r.base_volume), usd: toStroops(r.counter_volume) }));
    const xlm = steps.reduce((sum, s) => sum + s.xlm, 0n);
    const usd = steps.reduce((sum, s) => sum + s.usd, 0n);
    const trades = steps.reduce((sum, s) => sum + s.trades, 0);
    if (xlm > 0n && usd >= MIN_USD && trades >= MIN_TRADES) return { price: (usd * PRICE_SCALE) / xlm, trades, usd, from, to, url, steps };
  }
  return null;
}

/** How far a price is from the market's, in basis points. Above zero: more dollars per XLM, so less XLM. */
export function apartBps(price: bigint, market: bigint): bigint {
  return ((price - market) * 10_000n) / market;
}
