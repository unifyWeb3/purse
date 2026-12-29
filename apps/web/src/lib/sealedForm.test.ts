import { describe, expect, it } from "vitest";
import { StrKey } from "@stellar/stellar-sdk";
import { encodeMuxedAddress } from "@purse/client/encoding";
import { fewestSheets, judgesProblem, parseEntryList, parsePrizes, sealedBlocker, sealedLockProblem, type SealedFacts } from "./sealedForm";

const g = (n: number) => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));
const list = (...rows: string[]) => ["name,address", ...rows].join("\n");
const errors = (text: string) => {
  const r = parseEntryList(text);
  return r.ok ? "" : r.errors.join(" | ");
};

describe("the list of entries", () => {
  it("reads G and M addresses under a heading, with tabs, quotes and blank lines", () => {
    const m = encodeMuxedAddress(g(2), 7n);
    expect(parseEntryList(`name,address\n\n"Baobab, the team",${g(1)}\nHarmattan,${m}\n`)).toEqual({
      ok: true,
      entries: [
        { label: "Baobab, the team", destination: { kind: "wallet", address: g(1) } },
        { label: "Harmattan", destination: { kind: "muxed", address: g(2), id: 7n } },
      ],
    });
    expect(parseEntryList(`\uFEFFName\tAddress\r\nAda\t${g(1)}`).ok).toBe(true);
  });

  it("needs the heading and exactly its two columns", () => {
    expect(errors("")).toMatch(/Paste/);
    expect(errors(`Ada,${g(1)}`)).toMatch(/first line must be the heading: name,address/);
    expect(errors(`name,usd,address\nAda,5,${g(1)}`)).toMatch(/first line must be the heading/);
    expect(errors(list(`Ada,Lovelace,${g(1)}`))).toMatch(/more than two columns/);
    expect(errors("name,address\n")).toMatch(/no entries/);
    expect(errors(list(`"Ada,${g(1)}`))).toMatch(/never closed/);
    expect(errors(list(`"Ada\nBo",${g(1)}`))).toMatch(/more than one line/);
  });

  it("names every bad row and drops none", () => {
    const out = errors(list(`,${g(1)}`, "Bo,", "Cy,GABC", `Di,${StrKey.encodeContract(Buffer.alloc(32, 1))}`, `${"é".repeat(31)},${g(3)}`, `E\u200bve,${g(4)}`, `${g(5)},${g(6)}`));
    expect(out).toMatch(/Entry 1 has no name/);
    expect(out).toMatch(/Entry 2 has no address/);
    expect(out).toMatch(/Entry 3: This address has a mistake/);
    expect(out).toMatch(/Entry 4: This is a contract address/);
    expect(out).toMatch(/Entry 5.*60 bytes/);
    expect(out).toMatch(/Entry 6.*hidden/);
    expect(out).toMatch(/Entry 7 has an address in the name column/);
  });

  it("stops at a secret key", () => {
    expect(errors(list(`Ada,${StrKey.encodeEd25519SecretSeed(Buffer.alloc(32, 1))}`))).toMatch(/secret key/);
  });

  it("refuses duplicates and more than 8", () => {
    expect(errors(list(`Ada,${g(1)}`, `Bo,${g(1)}`))).toMatch(/Entry 2 has the same address as entry 1/);
    expect(errors(list(`Ada,${g(1)}`, `ADA,${g(2)}`))).toMatch(/Entry 2 has the same name as entry 1/);
    const rows = Array.from({ length: 9 }, (_, i) => `T${i},${g(i + 1)}`);
    expect(errors(list(...rows.slice(0, 8)))).toBe("");
    expect(errors(list(...rows))).toMatch(/at most 8 entries.*has 9/);
  });
});

describe("the prizes", () => {
  const no = (text: string, entries: number | null = 8) => {
    const r = parsePrizes(text, entries);
    return r.ok ? "" : r.error;
  };
  it("are read from first place down and added up", () => {
    expect(parsePrizes("$1,000.00\n\n250\n250\n0.16\n", 4)).toEqual({ ok: true, prizes: [100_000n, 25_000n, 25_000n, 16n], total: 150_016n });
  });
  it("say what is wrong", () => {
    expect(no("")).toMatch(/at least one prize/);
    expect(no("400\nten")).toMatch(/^Prize 2: /);
    expect(no("0.15")).toMatch(/at least \$0\.16/);
    expect(no("100\n200")).toMatch(/Prize 2 is more than prize 1/);
    expect(no("3\n2\n1", 2)).toMatch(/3 prizes and only 2 entries/);
    expect(no("3\n2\n1", null)).toBe("");
  });
});

const judge = (name: string, ballot = true) => ({ name, keyHex: name, ...(ballot ? { ballot: { keysHex: "a", proofHex: "b" } } : {}) });
const three = [judge("Ife"), judge("Bo"), judge("Cy")];

describe("the judges of a secret judging", () => {
  it("are at least 3, all with new codes", () => {
    expect(judgesProblem(three)).toBeNull();
    expect(judgesProblem(three.slice(1))).toMatch(/at least 3 judges/);
    expect(judgesProblem([judge("Ife", false), judge("Bo"), judge("Cy", false)])).toMatch(/Ife and Cy.*too old.*new one/);
  });
  it("need all sheets but one by default, and at least 2", () => {
    expect([3, 4, 9].map((n) => fewestSheets(null, n))).toEqual([2, 3, 8]);
    expect(fewestSheets(null, 1)).toBe(2);
    expect(fewestSheets(3, 3)).toBe(3);
    expect(fewestSheets(4, 3)).toBe(2); // a judge was removed
    expect(fewestSheets(1, 5)).toBe(4);
  });
});

const ready: SealedFacts = {
  working: false, unknown: false, nameProblem: null, daysOk: true, hasPrice: true, hasWallet: true, spendable: 10n ** 12n, stroops: 10n ** 9n,
  entries: parseEntryList(list(`Ada,${g(1)}`)), prizes: parsePrizes("5", 1), judges: three, addresses: "ready",
};

describe("why the button of a secret judging waits", () => {
  it("says the first thing missing, and nothing when ready", () => {
    expect(sealedBlocker(ready)).toBeNull();
    expect(sealedBlocker({ ...ready, working: true })).toMatch(/Locking/);
    expect(sealedBlocker({ ...ready, unknown: true })).toMatch(/may still go through/);
    expect(sealedBlocker({ ...ready, maybeLocked: true })).toMatch(/may already be locked/);
    expect(sealedBlocker({ ...ready, nameProblem: "x" })).toMatch(/name/);
    expect(sealedBlocker({ ...ready, entries: parseEntryList("") })).toMatch(/entries/);
    expect(sealedBlocker({ ...ready, prizes: parsePrizes("", 1) })).toMatch(/prize/);
    expect(sealedBlocker({ ...ready, judges: [] })).toMatch(/at least 3 judges/);
    expect(sealedBlocker({ ...ready, addresses: "checking" })).toMatch(/Checking the addresses/);
    expect(sealedBlocker({ ...ready, addresses: "blocked" })).toMatch(/can't be paid/);
    expect(sealedBlocker({ ...ready, daysOk: false })).toMatch(/days/);
    expect(sealedBlocker({ ...ready, hasPrice: false })).toMatch(/no price/);
    expect(sealedBlocker({ ...ready, hasWallet: false })).toMatch(/Connect a wallet/);
    expect(sealedBlocker({ ...ready, spendable: 1n })).toMatch(/can spend/);
  });
});

describe("a secret judging that was not sent", () => {
  it("adds that a judge code works once, only when the cause isn't known", () => {
    const unknownCause = { kind: "not-sent" as const, message: "Something went wrong before signing, so nothing was sent. Try again." };
    expect(sealedLockProblem(unknownCause).message).toMatch(/judge code works for one lock only/);
    const known = { kind: "cancelled" as const, message: "Signing was cancelled, so nothing was sent." };
    expect(sealedLockProblem(known)).toEqual(known);
  });
});
