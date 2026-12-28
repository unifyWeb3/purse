import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { readClaimLink } from "./claimPaste";

const key = Keypair.random().secret();
const problem = (text: string) => {
  const r = readClaimLink(text);
  return r.ok ? r.path : r.problem;
};

describe("a pasted claim link", () => {
  it("is found alone, or inside the message it came in", () => {
    const path = `/c/1234/2#${key}`;
    for (const text of [`https://purse-lime.vercel.app${path}`, path, `Congrats! Claim here: https://purse-lime.vercel.app${path} before Friday.`, `  <https://purse-lime.vercel.app${path}>\n`]) expect(readClaimLink(text)).toEqual({ ok: true, path });
  });

  it("only ever opens on this site", () => {
    expect(readClaimLink(`https://evil.example/c/1/0#${key}`)).toEqual({ ok: true, path: `/c/1/0#${key}` });
  });

  it("says what is missing, without repeating the key", () => {
    expect(problem("")).toMatch(/Paste the link/);
    expect(problem("https://purse-lime.vercel.app/c/1234/0")).toMatch(/part after # is missing/);
    expect(problem(`https://purse-lime.vercel.app/c/1234/0#${key.slice(0, 40)}`)).toMatch(/cut off/);
    expect(problem("https://purse-lime.vercel.app/r/1001")).toMatch(/That's a receipt/);
    expect(problem("hello")).toMatch(/no claim link in that/);
    expect(problem(`https://purse-lime.vercel.app/c/99999999999999999999/0#${key}`)).not.toContain(key);
  });
});
