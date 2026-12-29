import { renderToStaticMarkup } from "react-dom/server";
import { matchPath, MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import app from "../App.tsx?raw";
import { deployment } from "../deployment";
import Landing from "./Landing";

vi.mock("../hooks/data", () => {
  const destination = { kind: "claim", pubkeyHex: "ab".repeat(32) };
  const entries = [0, 1, 2, 3].map((index) => ({ index, label: `Winner ${index}`, usdCents: 3000n, destination, deadline: 4_000_000_000, status: "held", stroops: 2_594_361_322n, claimedAt: 0, claimTo: null }));
  const rate = { reflectorPrice: 11_570_785_000_000n, redstonePrice: 11_556_294_000_000n, medianPrice: 11_563_539_500_000n, observedAt: 1_798_318_800 };
  const run = {
    id: 1001n, organizer: "G", name: "Stellar Hacks: Full Orbit - demo payout", createdAt: 1, totalUsdCents: 12000n, status: "paid", entries, refusals: [], receipt: null,
    receipts: [{ rate, payouts: entries.map((e) => ({ entryIndex: e.index, usdCents: e.usdCents, stroops: e.stroops, status: "held" })), paidUsdCents: 12000n, paidStroops: 10_377_445_290n }],
  };
  return { useRun: () => ({ load: { state: "ready", data: run }, reload: () => undefined }) };
});

const html = renderToStaticMarkup(<MemoryRouter><Landing /></MemoryRouter>);
const links = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);

/** The text of the markup, without what is inside an inert element. */
function parts(markup: string): string {
  let skipping = 0;
  return markup
    .split(/(<[^>]+>)/)
    .map((piece) => {
      const tag = /^<(\/?)(div|p)\b([^>]*)>$/.exec(piece);
      if (tag && skipping && !tag[1]) skipping++;
      else if (tag && skipping) skipping--;
      else if (tag && !tag[1] && /data-on="false"/.test(tag[3])) skipping = 1;
      return skipping || piece.startsWith("<") ? " " : piece;
    })
    .join("");
}

describe("the front page", () => {
  it("has four parts under one h1", () => {
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect([...html.matchAll(/<h2 id="([^"]+)" class="section-title">/g)].map((m) => m[1])).toEqual(["proofs-h", "sides-h", "know-h"]);
    expect(html).toContain('<section class="hero">');
  });
  it("sends people to the app, a seat, each proof and the outside receipt", () => {
    for (const to of ["/app", "/lock", `/lock/${deployment.clasp.juryExample?.lockId}`, "/rate", "/r/1001", "/r/1570"]) expect(links).toContain(to);
    expect(html.match(/btn primary/g)).toHaveLength(1);
  });
  it("links only to pages the app has", () => {
    const routes = [...app.matchAll(/path="([^"*]+)"/g)].map((m) => m[1]);
    for (const to of links) expect(routes.filter((path) => matchPath(path, to)), to).not.toEqual([]);
  });
  it("says it in under 330 words", () => {
    // Words as a reader meets them: the side of the two-sided slip that isn't showing is inert and left out.
    const page = parts(html);
    const words = page.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
    expect(words.length).toBeLessThan(330);
  });
});
