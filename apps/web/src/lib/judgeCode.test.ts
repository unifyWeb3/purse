import { describe, expect, it } from "vitest";
import { ballotKeys, newBallotSecret, packKeys } from "@purse/client/ballot";
import { hexToBytes } from "@purse/client/encoding";
import { createHash } from "node:crypto";
import { secretFor } from "./ballotSecrets";
import { checkMark, encodeJudgeCode, judgeNameProblem, keyMark, MAX_JUDGE_CODE, newJudgeCode, passkeyChoice, judgePasskeyProblem, parseJudgeCode } from "./judgeCode";

const KEY = `04${"ab".repeat(64)}`;
const b64 = (bytes: Uint8Array | Buffer) => Buffer.from(bytes).toString("base64url");
const keyPart = b64(Buffer.from(KEY, "hex"));
const namePart = (name: string) => b64(Buffer.from(name, "utf8"));
const code = (name: string, key = keyPart) => `purse-judge.1.${key}.${namePart(name)}`;

describe("judge codes", () => {
  it("round-trips a name, including accents and an emoji", () => {
    for (const name of ["Ife Adeyemi", "Zoë Müller", "李雷 🎤"]) {
      const encoded = encodeJudgeCode({ name, keyHex: KEY });
      expect(encoded).toMatch(/^purse-judge\.1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
      expect(parseJudgeCode(encoded)).toEqual({ ok: true, judge: { name, keyHex: KEY } });
    }
  });

  it("is one line with the key as 65 bytes in the middle", () => {
    const encoded = encodeJudgeCode({ name: "  Ife  ", keyHex: KEY });
    expect(encoded).toBe(code("Ife"));
    expect(encoded).not.toMatch(/\s/);
  });

  it("accepts a code with spaces or a line break around it", () => {
    expect(parseJudgeCode(`  ${code("Ife")}\n`).ok).toBe(true);
  });

  it("refuses text that is not a code", () => {
    for (const text of ["", "   ", "hello", "GBS4CNWNIQ4T7NRRWPQ5HU7LJTVT2RINVZDHGUGAB6GLLNPV3QQKISZO", "x".repeat(400)]) {
      expect(parseJudgeCode(text).ok).toBe(false);
    }
  });

  it("refuses a wrong version and says so", () => {
    const r = parseJudgeCode(code("Ife").replace(".1.", ".3."));
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/different version/) });
    expect(parseJudgeCode(code("Ife").replace(".1.", ".")).ok).toBe(false);
  });

  it("refuses a damaged code", () => {
    const good = code("Ife");
    expect(parseJudgeCode(good.slice(0, -3)).ok).toBe(false); // cut short: the name may still decode, so the key must not be what breaks it
    expect(parseJudgeCode(`${good}.extra`).ok).toBe(false);
    expect(parseJudgeCode(good.replace(keyPart.slice(10, 12), "!!")).ok).toBe(false);
    expect(parseJudgeCode(good.replace(keyPart.slice(10, 12), "==")).ok).toBe(false);
    expect(parseJudgeCode(code("Ife", keyPart.slice(0, -4))).ok).toBe(false); // too few bytes
    expect(parseJudgeCode(code("Ife", b64(Buffer.from(`${KEY}00`, "hex")))).ok).toBe(false); // too many
    expect(parseJudgeCode(code("Ife", b64(Buffer.from(`02${"ab".repeat(64)}`, "hex")))).ok).toBe(false); // not an uncompressed point
    expect(parseJudgeCode(`purse-judge.1.${keyPart}.${b64(Buffer.from([0xff, 0xfe]))}`).ok).toBe(false); // not utf-8
    expect(parseJudgeCode(`purse-judge.1.${keyPart}.`).ok).toBe(false); // no name
  });

  it("refuses base64 that isn't written the one canonical way", () => {
    // The last character of 65 bytes carries spare bits. Changing them must not give the same key.
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const loose = `${keyPart.slice(0, -1)}${alphabet[alphabet.indexOf(keyPart.at(-1)!) ^ 1]}`;
    expect(Buffer.from(loose, "base64url").equals(Buffer.from(keyPart, "base64url"))).toBe(true); // the same bytes
    expect(parseJudgeCode(code("Ife", loose)).ok).toBe(false);
  });

  it("refuses control characters, line breaks and hidden characters in the name", () => {
    for (const name of ["Ife\u0000", "Ife\nBayo", "Ife\u202eBayo", "Ife\u200bBayo", "Ife\u2028", "\tIfe"]) {
      expect(parseJudgeCode(code(name)).ok).toBe(false);
    }
  });

  it("refuses a name over 64 bytes and takes exactly 64", () => {
    expect(parseJudgeCode(code("a".repeat(64))).ok).toBe(true);
    expect(parseJudgeCode(code("a".repeat(65)))).toEqual({ ok: false, error: expect.stringMatching(/64 bytes/) });
    // 33 two-byte letters are 66 bytes, though only 33 characters
    expect(parseJudgeCode(code("é".repeat(33))).ok).toBe(false);
    expect(parseJudgeCode(code("é".repeat(32))).ok).toBe(true);
  });

  it("will not make a code from a bad name or key", () => {
    expect(() => encodeJudgeCode({ name: "", keyHex: KEY })).toThrow();
    expect(() => encodeJudgeCode({ name: "a".repeat(65), keyHex: KEY })).toThrow();
    expect(() => encodeJudgeCode({ name: "Ife", keyHex: "04ab" })).toThrow();
  });
});

describe("which passkey will be used", () => {
  const old = { keyHex: KEY, credentialId: "old" };
  const next = { keyHex: `04${"cd".repeat(64)}`, credentialId: "new" };
  it("is the newest one after it was made, also after changing one's mind", () => {
    let s = passkeyChoice({ older: old, fresh: false }, { type: "new" });
    s = passkeyChoice(s, { type: "old" });
    expect(s).toEqual({ older: old, fresh: false });
    s = passkeyChoice(passkeyChoice(s, { type: "new" }), { type: "made", judge: next });
    expect(s).toEqual({ older: next, fresh: false });
  });
});

describe("the name field", () => {
  it("says what is wrong in plain words", () => {
    expect(judgeNameProblem("")).toBe("Add your name");
    expect(judgeNameProblem("   ")).toBe("Add your name");
    expect(judgeNameProblem("a".repeat(65))).toMatch(/at most 64 bytes/);
    expect(judgeNameProblem("Ife\nB")).toMatch(/no line breaks/);
    expect(judgeNameProblem(" Ife ")).toBeNull();
  });
});

describe("passkey problems", () => {
  it("tells cancelling from a device that can't do it", () => {
    expect(judgePasskeyProblem({ name: "NotAllowedError" })).toMatch(/No passkey was made/);
    expect(judgePasskeyProblem({ name: "NotSupportedError" })).toMatch(/can't make/);
    expect(judgePasskeyProblem(new Error("x"))).toMatch(/didn't give a passkey/);
    expect(judgePasskeyProblem(null)).toMatch(/didn't give a passkey/);
  });
});

const ballot = ballotKeys(newBallotSecret(), KEY, 8);
const other = ballotKeys(newBallotSecret(), KEY, 8);
const ballotPart = (b: { keysHex: string; proofHex: string }) => b64(Buffer.concat([Buffer.from(packKeys(b.keysHex)), Buffer.from(hexToBytes(b.proofHex))]));
const code2 = (b: string, name = "Ife") => `purse-judge.2.${keyPart}.${b}.${namePart(name)}`;

describe("judge codes with ballot keys", () => {
  it("round-trip as version 2", () => {
    const encoded = encodeJudgeCode({ name: "Ife", keyHex: KEY, ballot });
    expect(encoded).toBe(code2(ballotPart(ballot)));
    expect(parseJudgeCode(` ${encoded}\n`)).toEqual({ ok: true, judge: { name: "Ife", keyHex: KEY, ballot } });
  });

  it("fit the longest name exactly and nothing longer is read", () => {
    const longest = encodeJudgeCode({ name: "a".repeat(64), keyHex: KEY, ballot });
    expect(longest).toHaveLength(MAX_JUDGE_CODE);
    expect(parseJudgeCode(longest).ok).toBe(true);
    expect(parseJudgeCode(`${longest}a`)).toEqual({ ok: false, error: expect.stringMatching(/too long/) });
  });

  it("refuse keys that aren't proven", () => {
    const swapped = { keysHex: other.keysHex, proofHex: ballot.proofHex };
    expect(parseJudgeCode(code2(ballotPart(swapped)))).toEqual({ ok: false, error: expect.stringMatching(/ballot keys.*new one/) });
    // Proven, but for another passkey.
    const theirs = ballotKeys(newBallotSecret(), `04${"cd".repeat(64)}`, 8);
    expect(parseJudgeCode(code2(ballotPart(theirs))).ok).toBe(false);
  });

  it("refuse a damaged ballot part", () => {
    const good = Buffer.from(ballotPart(ballot), "base64url");
    const notAKey = Buffer.from(good);
    notAKey[0] = 9;
    for (const bad of ["", "!!", b64(good.subarray(1)), b64(good.subarray(33)), b64(notAKey), b64(good.subarray(-96))]) expect(parseJudgeCode(code2(bad)).ok).toBe(false);
    expect(parseJudgeCode(`purse-judge.2.${keyPart}.${namePart("Ife")}`).ok).toBe(false);
  });
});

describe("the mark", () => {
  it("is the first bytes of the passkey without ballot keys, as before", () => {
    expect(keyMark(KEY)).toBe("abab abab abab abab abab");
    expect(keyMark({ keyHex: KEY })).toBe("abab abab abab abab abab");
  });
  it("covers the passkey and the ballot keys, so swapping either shows", () => {
    const mark = keyMark({ keyHex: KEY, keysHex: ballot.keysHex });
    expect(mark).toBe(createHash("sha256").update(Buffer.from(KEY + ballot.keysHex, "hex")).digest("hex").slice(0, 20).replace(/(.{4})(?=.)/g, "$1 "));
    expect(keyMark({ keyHex: KEY, keysHex: other.keysHex })).not.toBe(mark);
    expect(keyMark({ keyHex: `04${"cd".repeat(64)}`, keysHex: ballot.keysHex })).not.toBe(mark);
  });
});

describe("another judge's mark, before sealing", () => {
  const [mine, bayos] = [ballot.keysHex, other.keysHex].map((keysHex) => keyMark({ keyHex: KEY, keysHex }));
  const check = (text: string) => checkMark(text, [mine, bayos], 0);
  it("finds the judge it belongs to, however it was copied", () => {
    for (const text of [bayos, bayos.replace(/ /g, ""), bayos.toUpperCase(), `my mark is ${bayos}. ok?`, bayos.replace(/ /g, "-")]) expect(check(text)).toEqual({ kind: "judge", seat: 1 });
    expect(check(encodeJudgeCode({ name: "Bayo", keyHex: KEY, ballot: other }))).toEqual({ kind: "judge", seat: 1 });
  });
  it("tells a judge's own mark, a stranger's, and what isn't a mark apart", () => {
    expect(check(mine)).toEqual({ kind: "own" });
    expect(check("0000 0000 0000 0000 0000")).toEqual({ kind: "nobody" });
    for (const text of ["", "Bayo", bayos.slice(0, 9), `${bayos}a`]) expect(check(text)).toEqual({ kind: "unreadable" });
  });
});

describe("a new code", () => {
  const withStorage = (setItem: (m: Map<string, string>, k: string, v: string) => void, run: () => void) => {
    const m = new Map<string, string>();
    const g = globalThis as unknown as { localStorage?: unknown };
    g.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => setItem(m, k, v) };
    try {
      run();
    } finally {
      delete g.localStorage;
    }
  };
  const keysOf = (made: ReturnType<typeof newJudgeCode>) => {
    const parsed = made.ok ? parseJudgeCode(made.code) : null;
    return parsed?.ok ? parsed.judge.ballot!.keysHex : "";
  };

  it("has fresh ballot keys every time, also for the same passkey, and keeps each secret", () =>
    withStorage((m, k, v) => void m.set(k, v), () => {
      const [a, b] = [keysOf(newJudgeCode("Ife", KEY)), keysOf(newJudgeCode("Ife", KEY))];
      expect(a).not.toBe(b);
      expect(secretFor(a)?.passkeyHex).toBe(KEY);
      expect(secretFor(b)).not.toBeNull();
    }));

  it("is not made when the browser won't keep the secret", () => {
    const refused = { ok: false, error: expect.stringMatching(/won't keep.*no code was made/) };
    withStorage(() => { throw new Error("quota"); }, () => expect(newJudgeCode("Ife", KEY)).toEqual(refused));
    withStorage(() => {}, () => expect(newJudgeCode("Ife", KEY)).toEqual(refused));
  });
});
