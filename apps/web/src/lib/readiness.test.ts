import { describe, expect, it } from "vitest";
import type { Destination } from "@purse/client";
import { deployment } from "../deployment";
import { checkDestination } from "./readiness";
import { memoAttribution, memoMeta } from "./blocklist";

const w = deployment.sampleWinners!;
const opts = (status: number | "throw") => ({
  horizonUrl: "https://horizon.test",
  now: 1_000,
  fetchImpl: (async () => {
    if (status === "throw") throw new TypeError("network");
    return new Response("{}", { status });
  }) as typeof fetch,
});
const entry = (destination: Destination, deadline = 0) => ({ label: "Winner", destination, deadline });

describe("address check", () => {
  it("exchange address from the memo-required list is blocked without asking Horizon", async () => {
    let called = false;
    const r = await checkDestination(entry({ kind: "wallet", address: w.exchangeBlocked }), { ...opts(200), fetchImpl: (async () => { called = true; return new Response("{}"); }) as typeof fetch });
    expect(r.status).toBe("blocked");
    expect(r.status === "blocked" && r.code).toBe("exchange_memo");
    expect(r.status === "blocked" && r.detail).toContain("Known exchange deposit address");
    expect(called).toBe(false);
  });

  it("a muxed id does not make an exchange address safe", async () => {
    const r = await checkDestination(entry({ kind: "muxed", address: w.exchangeBlocked, id: 7n }), opts(200));
    expect(r.status).toBe("blocked");
  });

  it("existing wallet is ready; 404 is blocked; other failures are errors, never ready", async () => {
    expect((await checkDestination(entry({ kind: "wallet", address: w.walletA }), opts(200))).status).toBe("ready");
    const nf = await checkDestination(entry({ kind: "wallet", address: w.walletA }), opts(404));
    expect(nf.status === "blocked" && nf.code).toBe("account_not_found");
    for (const s of [500, 429, "throw" as const]) {
      const r = await checkDestination(entry({ kind: "wallet", address: w.walletA }), opts(s));
      expect(r.status).toBe("error");
      expect(r.status === "error" && r.headline).toBe("Could not check — Retry");
    }
  });

  it("muxed (not listed) is ready with the honest copy", async () => {
    const r = await checkDestination(entry({ kind: "muxed", address: w.walletB, id: 1n }), opts(200));
    expect(r.status === "ready" && r.headline).toBe("Muxed address accepted — pays the underlying account.");
  });

  it("claim entries are ready until their deadline", async () => {
    const d: Destination = { kind: "claim", pubkeyHex: "00".repeat(32) };
    expect((await checkDestination(entry(d, 2_000), opts(200))).status).toBe("ready");
    expect((await checkDestination(entry(d, 500), opts(200))).status).toBe("blocked");
    expect((await checkDestination(entry(d, 0), opts(200))).status).toBe("blocked");
  });
});

describe("memo directory attribution", () => {
  it("names StellarExpert Open Directory, the tag and the snapshot date", () => {
    expect(memoMeta.snapshotDate).toBe("2026-12-21");
    expect(memoAttribution).toContain("StellarExpert Open Directory");
    expect(memoAttribution).toContain("memo-required");
    expect(memoAttribution).toContain("2026-12-21");
    expect(memoAttribution).toContain("Not a guarantee");
  });
});
