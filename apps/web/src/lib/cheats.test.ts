import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ContractRefusedError, type PayOutcome, type Run } from "@purse/client";
import file from "../../../../deployments/testnet.json";
import recorded from "./fixtures/run1001.json";
import { deployment } from "../deployment";
import { ballotKeys } from "@purse/client/ballot";
import { cheats, exhibitLock, proofRun, recordedTxs, type World } from "./cheats";

const revive = (v: unknown): unknown => JSON.parse(JSON.stringify(v), (k, x) => (typeof x === "string" && /^\d+$/.test(x) ? BigInt(x) : x));
const run1001 = revive(recorded) as Run;
const drill = { id: 1002n, receipts: [], refusals: [{ reason: "redstone_stale", reflectorPrice: 1n, redstonePrice: 1n, reflectorTs: 100, redstoneTs: 1, reflectorMaxAge: 900, redstoneMaxAge: 1, maxDivergenceBps: 200, divergenceBps: 0, observedAt: 200 }] } as unknown as Run;
const stop = (detail: string) => Promise.reject(new ContractRefusedError(detail));

const PASSKEY = `04${"1".repeat(128)}`;
/** A practice lock with the public secret in its first seat. */
const ballot = { entries: [{ label: "A", destination: { kind: "wallet" as const, address: "G" } }], prizes: [100n], top: 10, keysHex: [exhibitLock.secretHex, "2".repeat(64), "3".repeat(64)].map((s) => ballotKeys(s, PASSKEY, 1).keysHex), cast: [false, false, false], covered: [false, false, false], leftOut: [], leftOutAt: null };
/** The hash is what gives a forged sheet away, so a stand-in for the contract has to work it out. The real one is asked by npm run smoke. */
const hashFits = (sheet: Uint8Array) => honestSheets.has(Buffer.from(sheet.subarray(0, 64)).toString("hex"));
const honestSheets = new Set<string>();

/** The network as it answered on 28 December 2026. */
const world = (over: Partial<World> = {}): World => ({
  getRun: async (id) => (id === 1001n ? run1001 : id === 1002n ? drill : null),
  tryPay: ({ entryIndices }) => (entryIndices[0] === proofRun.openEntry ? Promise.resolve({ status: "paid", receipt: { paidStroops: 90_221_829n } } as PayOutcome) : stop("HostError: Error(WasmVm, InvalidAction)")),
  tryClaim: ({ destination }) => (destination === proofRun.intended ? Promise.resolve(90_221_829n) : stop("HostError: Error(Crypto, InvalidInput)")),
  check: async ({ destination }) =>
    destination.kind === "wallet" && destination.address === deployment.sampleWinners!.exchangeBlocked
      ? { status: "blocked", code: "exchange_memo", headline: "", detail: "", meta: "Listed as Bitstamp in the memo-required directory." }
      : { status: "ready", code: "wallet_exists", headline: "", detail: "" },
  getBallot: async () => ballot,
  // The first sheet a try sends is the honest one.
  checkSheet: async (_id, judge, sheet) => {
    if (honestSheets.size === 0) honestSheets.add(Buffer.from(sheet.subarray(0, 64)).toString("hex"));
    return judge === exhibitLock.judge && hashFits(sheet);
  },
  ...over,
});
const tried = (id: string, over: Partial<World> = {}) => cheats(world(over)).find((c) => c.id === id)!.run();

describe("the seven cheats", () => {
  it("are all stopped, while the honest version of each works", async () => {
    const all = cheats(world());
    expect(all).toHaveLength(7);
    for (const c of all) {
      honestSheets.clear();
      expect(await c.run(), c.id).toMatchObject({ honest: { ok: true }, cheat: { stopped: true } });
    }
  });

  it("are called not stopped when something lets them through", async () => {
    expect((await tried("pay-twice", { tryPay: async () => ({ status: "paid", receipt: { paidStroops: 1n } }) as PayOutcome })).cheat.stopped).toBe(false);
    expect((await tried("redirect-claim", { tryClaim: async () => 1n })).cheat.stopped).toBe(false);
    expect((await tried("exchange-address", { check: async () => ({ status: "ready", code: "wallet_exists", headline: "", detail: "" }) })).cheat.stopped).toBe(false);
    expect((await tried("stale-price", { getRun: async () => run1001 })).cheat.stopped).toBe(false);
    for (const id of ["eleven-points", "another-seat"]) {
      expect((await tried(id, { checkSheet: async () => true })).cheat.stopped).toBe(false);
      expect((await tried(id, { checkSheet: async () => false })).honest.ok).toBe(false);
    }
  });

  it("don't count another reason as the signature check", async () => {
    const other = await tried("redirect-claim", { tryClaim: ({ destination }) => (destination === proofRun.intended ? Promise.resolve(1n) : stop("HostError: Error(WasmVm, InvalidAction)")) });
    expect(other.cheat).toEqual({ stopped: false, text: "The contract stopped, but not because of the signature." });
  });

  it("prove nothing when the network doesn't answer", async () => {
    const down = () => Promise.reject(new TypeError("fetch failed"));
    for (const id of ["pay-twice", "redirect-claim"]) await expect(tried(id, { tryPay: down, tryClaim: down })).rejects.toThrow("fetch failed");
    await expect(tried("exchange-address", { check: async () => ({ status: "error", code: "network", headline: "", detail: "" }) })).rejects.toThrow();
  });

  it("say so when it is only this site that stops them", () => {
    const by = Object.fromEntries(cheats(world()).map((c) => [c.id, c.enforcedBy]));
    expect(by).toEqual({ "stale-price": "contract", "edited-receipt": "app", "pay-twice": "contract", "redirect-claim": "contract", "eleven-points": "contract", "another-seat": "contract", "exchange-address": "app" });
  });
});

/** Every transaction hash anywhere in the deployment file. Code hashes are not transactions. */
function hashesIn(value: unknown, key = ""): string[] {
  if (typeof value === "string") return /^[0-9a-f]{64}$/.test(value) && key !== "wasmHash" && key !== "secretHex" ? [value] : [];
  return value && typeof value === "object" ? Object.entries(value).flatMap(([k, v]) => hashesIn(v, k)) : [];
}

describe("the list of recorded transactions", () => {
  it("is exactly what deployments/testnet.json holds", () => {
    const listed = recordedTxs().flatMap((g) => g.txs.map((t) => t.hash));
    expect(new Set(listed)).toEqual(new Set(hashesIn(file)));
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("holds every transaction the README links to", () => {
    const readme = readFileSync(new URL("../../../../README.md", import.meta.url), "utf8");
    const linked = new Set([...readme.matchAll(/\/tx\/([0-9a-f]{64})/g)].map((m) => m[1]));
    expect(linked.size).toBeGreaterThan(10);
    const listed = new Set(recordedTxs().flatMap((g) => g.txs.map((t) => t.hash)));
    expect([...linked].filter((hash) => !listed.has(hash))).toEqual([]);
  });

  it("never calls a refused payment paid", () => {
    const refusal = recordedTxs().find((g) => g.runId === String(deployment.refusalRunId))!;
    expect(refusal.txs.map((t) => t.what)).toEqual(["Limit lowered for the test", "Saved", "Refused, nobody paid", "Limit put back"]);
  });

  it("names every one of them", () => {
    for (const { what } of recordedTxs().flatMap((g) => g.txs)) expect(what).toMatch(/^[A-Z][a-z]/);
  });
});
