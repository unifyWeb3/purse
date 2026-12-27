import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { draftText, parseDraft, type Draft } from "./draft";

const draft = (address: string): Draft => ({ name: "Prizes", rows: [{ label: "A", usd: "10", mode: "address", address, days: 14 }] });

describe("the new run draft", () => {
  it("comes back as it was typed", () => {
    const d = draft(Keypair.random().publicKey());
    expect(parseDraft(draftText(d))).toEqual(d);
  });

  it("never holds a secret key", () => {
    const secret = Keypair.random().secret();
    expect(draftText({ ...draft(secret), name: `mine ${secret}` })).not.toContain(secret);
    expect(parseDraft(draftText(draft(secret)))?.rows[0].address).toBe("");
  });

  it("ignores anything it didn't write", () => {
    for (const bad of [null, "", "{", "[]", '{"name":1,"rows":[]}', '{"name":"x","rows":[]}']) expect(parseDraft(bad)).toBeNull();
    expect(parseDraft('{"name":"x","rows":[null,{"mode":"claim","days":999}]}')?.rows).toEqual([
      { label: "", usd: "", address: "", mode: "address", days: 7 },
      { label: "", usd: "", address: "", mode: "claim", days: 7 },
    ]);
  });
});
