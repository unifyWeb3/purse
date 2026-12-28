#!/usr/bin/env node
// Did Purse pay a fair rate? Compares every payment recorded in deployments/testnet.json with what XLM traded for
// in the same minutes on Stellar's main network, a price the contract never reads. No key, nothing is sent.
import { loadClientModule, readDeployment } from "./lib.mjs";

const { PurseClient } = await loadClientModule();
const { apartBps, marketAt } = await import("../apps/web/src/lib/market.ts");
const { formatBps, formatRate, formatUtcDateTime } = await import("../apps/web/src/lib/format.ts");
const client = new PurseClient({});
const apart = [];
for (const id of Object.keys(readDeployment().txs).filter((key) => /^\d+$/.test(key))) {
  const run = await client.getRun(BigInt(id));
  for (const { rate } of run?.receipts ?? []) {
    const market = await marketAt(rate.observedAt);
    const bps = market && apartBps(rate.medianPrice, market.price);
    if (market) apart.push(Math.abs(Number(bps)));
    console.log(`Run ${id.padEnd(5)} ${formatUtcDateTime(rate.observedAt)}  paid at $${formatRate(rate.medianPrice).padEnd(10)}  ${market ? `market $${formatRate(market.price).padEnd(10)}  ${formatBps(bps).padStart(6)}  ${market.trades} trades` : "too few trades to compare"}`);
  }
}
apart.sort((a, b) => a - b);
console.log(`\n${apart.length} payments compared. Usual distance from the market: ${formatBps(apart[apart.length >> 1])}. Furthest: ${formatBps(apart.at(-1))}. The contract's own limit between its two prices: 2.00%.`);
