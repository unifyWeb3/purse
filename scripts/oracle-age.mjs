#!/usr/bin/env node
// How old does RedStone's XLM price get before the next one? Read from the adapter's own events, about a week back.
// The contract refuses a price older than 6 hours, so this says whether that limit would have held up an honest payment.
import { rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { loadClientModule, readDeployment } from "./lib.mjs";

const LIMIT_HOURS = 6;
const { PurseClient, retryRead } = await loadClientModule();
const deployment = readDeployment();
const server = new rpc.Server(deployment.rpcUrl);
const rate = await new PurseClient({}).getRate();
const live = Number((rate.status === "fresh" ? rate.proof : rate.refusal).redstonePrice) / 1e14;

const updates = [];
let at = { startLedger: (await retryRead(() => server.getHealth())).oldestLedger + 50 };
for (;;) {
  const page = await retryRead(() => server.getEvents({ ...at, filters: [{ type: "contract", contractIds: [deployment.redstone] }], limit: 1000 }));
  for (const event of page.events) {
    const { updated_feeds: feeds } = scValToNative(xdr.ScVal.fromXDR(Buffer.from(scValToNative(event.value))));
    // The events don't name their feed. No other feed there trades within 30% of XLM's price.
    for (const f of feeds) if (Math.abs(Number(f.price) / 1e8 / live - 1) < 0.3) updates.push({ priced: Number(f.package_timestamp) / 1000, written: Number(f.write_timestamp) / 1000 });
  }
  const ledger = Number(BigInt(page.cursor.split("-")[0]) >> 32n);
  if (page.cursor === at.cursor || ledger >= page.latestLedger - 5) break;
  at = { cursor: page.cursor };
}

updates.sort((a, b) => a.priced - b.priced);
// The age a price had reached at the moment its successor was written.
const ages = updates.slice(1).map((next, i) => (next.written - updates[i].priced) / 3600).sort((a, b) => a - b);
const days = (updates.at(-1).priced - updates[0].priced) / 86_400;
console.log(`RedStone's XLM price on testnet, ${new Date(updates[0].priced * 1000).toISOString()} to ${new Date(updates.at(-1).priced * 1000).toISOString()} (${days.toFixed(1)} days)`);
console.log(`Updates: ${updates.length}. Usual age before the next one: ${(ages[ages.length >> 1] * 60).toFixed(0)} minutes. Oldest: ${ages.at(-1).toFixed(1)} hours.`);
console.log(`Times it passed the ${LIMIT_HOURS}-hour limit: ${ages.filter((h) => h > LIMIT_HOURS).length}`);
