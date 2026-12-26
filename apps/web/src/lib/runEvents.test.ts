import { describe, expect, it } from "vitest";
import { collectRunTxs } from "./runEvents";
import { mergeChainTxs, type RunTxs } from "./runTxs";

const none: RunTxs = { pays: [], refusalTxs: [], claims: {}, reclaims: {}, fixes: {} };

describe("transactions read from contract events", () => {
  // The events of run 4 on testnet, in order.
  const chain = collectRunTxs([
    { name: "created", txHash: "create" },
    { name: "receipt", txHash: "round1" },
    { name: "claimed", entryIndex: 2, txHash: "claim" },
    { name: "destset", entryIndex: 1, txHash: "fix" },
    { name: "receipt", txHash: "round2" },
  ]);

  it("gives a stranger every link of a run", () => {
    expect(chain).toEqual({ create: "create", pays: ["round1", "round2"], refusalTxs: [], claims: { "2": "claim" }, reclaims: {}, fixes: { "1": "fix" } });
    expect(mergeChainTxs(none, chain)).toMatchObject({ create: "create", pays: ["round1", "round2"], claims: { "2": "claim" }, fixes: { "1": { tx: "fix", wasListedAs: null } } });
  });

  it("keeps what this browser knows about a fixed address, and its links when the chain has none left", () => {
    const known: RunTxs = { ...none, create: "c", pays: ["a", "b"], fixes: { "1": { tx: "fix", wasListedAs: "Bitstamp" } } };
    expect(mergeChainTxs(known, chain).fixes["1"]).toEqual({ tx: "fix", wasListedAs: "Bitstamp" });
    expect(mergeChainTxs(known, collectRunTxs([]))).toEqual(known);
  });

  it("records every refusal", () => {
    expect(collectRunTxs([{ name: "refused", txHash: "r1" }, { name: "refused", txHash: "r2" }, { name: "receipt", txHash: "p" }]).refusalTxs).toEqual(["r1", "r2"]);
  });
});
