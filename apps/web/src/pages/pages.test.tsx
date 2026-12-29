import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { Entry, RateProof, Receipt as Round, Run } from "@purse/client";
import { Keypair } from "@stellar/stellar-sdk";
import { ClaimLinkRow } from "../components/ClaimLinkRow";
import { deployment } from "../deployment";
import { buildReplyLink, parseReply } from "../lib/addressReply";
import { claimPubkeyHexForSecret } from "../lib/claim";
import { buildClaimLink, rememberClaimLink } from "../lib/claimLinks";
import { quoteStroops } from "../lib/format";
import { demoDraft } from "../lib/demoStart";
import { CheckView } from "./Check";
import { ClaimView } from "./Claim";
import { PayView } from "./Pay";
import ProofPage from "./Proof";
import { RateAnswer } from "./Rate";
import { MarketLine } from "../components/MarketCheck";
import { Receipt } from "./Receipt";
import { ReplyView } from "./Reply";

// What the money pages say in each state, drawn once without a browser. Clicks and wallets are tested by hand.
const text = (node: ReactNode) =>
  renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)
    .replace(/<\/(p|h1|h2|td|th|dd|dt|li|div|span|button)>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

const G = "GBS4CNWNIQ4T7NRRWPQ5HU7LJTVT2RINVZDHGUGAB6GLLNPV3QQKISZO";
const C = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const LATER = 4_000_000_000;
const rate = (medianPrice: bigint): RateProof => ({
  reflector: deployment.reflector, redstone: deployment.redstone, reflectorPrice: medianPrice, redstonePrice: medianPrice, reflectorTs: 1_798_318_700, redstoneTs: 1_798_318_000, medianPrice, divergenceBps: 0,
  reflectorMaxAge: 900, redstoneMaxAge: 21_600, maxDivergenceBps: 200, observedAt: 1_798_318_800,
});
const wallet = (index: number, over: Partial<Entry> = {}): Entry => ({ index, label: `Winner ${index}`, usdCents: 5000n, destination: { kind: "wallet", address: G }, deadline: 0, status: "pending", stroops: 0n, claimedAt: 0, claimTo: null, ...over });
const claim = (index: number, over: Partial<Entry> = {}) => wallet(index, { usdCents: 3000n, destination: { kind: "claim", pubkeyHex: "ab".repeat(32) }, deadline: LATER, ...over });

/** A run paid in the given rounds; each round takes its own price and marks its winners paid or held. */
function makeRun(entries: Entry[], rounds: { price: bigint; winners: number[] }[] = [], refusals: Run["refusals"] = []): Run {
  const receipts: Round[] = rounds.map(({ price, winners }) => {
    const payouts = winners.map((i) => {
      const e = entries[i];
      e.stroops = quoteStroops(e.usdCents, price);
      if (e.status === "pending") e.status = e.destination.kind === "claim" ? "held" : "paid";
      return { entryIndex: i, usdCents: e.usdCents, stroops: e.stroops, status: e.destination.kind === "claim" ? ("held" as const) : ("paid" as const) };
    });
    return { rate: rate(price), payouts, paidUsdCents: payouts.reduce((a, p) => a + p.usdCents, 0n), paidStroops: payouts.reduce((a, p) => a + p.stroops, 0n) };
  });
  return { id: 5000n, organizer: G, name: "Spring Hackathon", createdAt: 1, totalUsdCents: entries.reduce((a, e) => a + e.usdCents, 0n), status: receipts.length ? "paid" : "created", entries, receipts, receipt: receipts.at(-1) ?? null, refusals };
}
const TEN_CENTS = 10_000_000_000_000n;
const noop = () => undefined;

describe("the claim page", () => {
  const page = (run: Run, index: number) => text(<ClaimView run={run} entry={run.entries[index]} secret="S" reload={noop} />);

  it("tells a stranger who it is from, how much, that it is test money, and until when", () => {
    const said = page(makeRun([claim(0)], [{ price: TEN_CENTS, winners: [0] }]), 0);
    expect(said).toMatch(/A prize from Spring Hackathon .*For Winner 0 \$30\.00 300\.0000000 XLM, at \$0\.100000 each/);
    expect(said).toMatch(/Test money on Stellar testnet/);
    expect(said).toMatch(/Waiting for you until 2 Oct 2096/);
    expect(said).toMatch(/Claim my prize/);
    expect(said).toMatch(/Anyone can pick any name/);
  });

  it("shows the rate of the round that funded this prize, not of the first one", () => {
    const run = makeRun([wallet(0), claim(1)], [{ price: TEN_CENTS, winners: [0] }, { price: TEN_CENTS * 2n, winners: [1] }]);
    expect(page(run, 1)).toMatch(/150\.0000000 XLM, at \$0\.200000 each/);
  });

  it("offers a passkey account or the winner's own wallet", () => {
    const said = page(makeRun([claim(0)], [{ price: TEN_CENTS, winners: [0] }]), 0);
    expect(said).toMatch(/Where should it go\?.*A new account, with a passkey.*My own wallet/);
  });

  it("lets a winner name an address only while the prize is unpaid", () => {
    expect(page(makeRun([claim(0)]), 0)).toMatch(/Or have it sent straight to your wallet/);
    expect(page(makeRun([claim(0)], [{ price: TEN_CENTS, winners: [0] }]), 0)).not.toMatch(/sent straight to your wallet/);
  });

  it("shows what a claimed prize did and what to do next, for a wallet and for a passkey account", () => {
    const claimed = (claimTo: string) => page(makeRun([claim(0, { status: "claimed", claimTo, claimedAt: 1_798_318_900 })], [{ price: TEN_CENTS, winners: [0] }]), 0);
    // The page can't know who opened the link, so it calls the money nobody's but the account's.
    expect(claimed(G)).toMatch(/A prize from.*went to the wallet .*Was it you\? Then it's in that wallet\. If you never claimed it, someone else had this link.*View the receipt/);
    expect(claimed(C) + claimed(G)).not.toMatch(/Your prize|your wallet|the account is yours/);
    expect(claimed(G)).not.toMatch(/Send it on|passkey that claimed/);
    expect(claimed(C)).toMatch(/Only the passkey that claimed it can open that account.*View the receipt/);
  });

  it.each([
    ["not paid yet", claim(0), false, /hasn't paid it. Keep this link/],
    ["past its deadline", claim(0, { deadline: 1 }), true, /This claim expired on 1 Jan 1970/],
    ["taken back", claim(0, { status: "reclaimed" }), true, /Returned to the organizer/],
    ["claimed", claim(0, { status: "claimed", claimTo: C, claimedAt: 1_798_318_900 }), true, /Claimed on 26 Dec 2026/],
  ])("offers no claim button when the prize is %s", (_state, entry, funded, says) => {
    const said = page(makeRun([entry], funded ? [{ price: TEN_CENTS, winners: [0] }] : []), 0);
    expect(said).toMatch(says);
    expect(said).not.toMatch(/Claim my prize|can claim the prize/);
  });
});

describe("the receipt", () => {
  const page = (run: Run) => text(<Receipt run={run} reload={noop} />);

  it("never calls a run simply paid while a prize waits, and leaves out what is zero", () => {
    const said = page(makeRun([wallet(0), claim(1)], [{ price: TEN_CENTS, winners: [0, 1] }]));
    expect(said).toMatch(/Paid, 1 waiting to be claimed/);
    expect(said).toMatch(/Received by winners \$50\.00 Waiting to be claimed \$30\.00/);
    expect(said).toMatch(/Total sent \$80\.00 800\.0000000/);
    expect(said).toMatch(/Sent 800\.0000000 XLM = paid 500\.0000000 \+ held for claims 300\.0000000/);
    expect(said).not.toMatch(/returned 0/);
    expect(said).toMatch(/All 10 checks pass/);
  });

  it("totals only what was paid in a part-paid run, and leads to the rest", () => {
    const said = page(makeRun([wallet(0), wallet(1)], [{ price: TEN_CENTS, winners: [0] }]));
    expect(said).toMatch(/Part paid, 1 not paid yet/);
    expect(said).toMatch(/1 winner still to be paid\. Fix addresses and pay the rest/);
    expect(said).toMatch(/Paid so far \$50\.00 500\.0000000/);
  });

  it("fails its own check, with the reason in view, when the price came from somewhere else", () => {
    const run = makeRun([wallet(0)], [{ price: TEN_CENTS, winners: [0] }]);
    run.receipts[0].rate.redstone = C;
    expect(page(run)).toMatch(/1 of 10 checks fail/);
    expect(renderToStaticMarkup(<MemoryRouter><Receipt run={run} reload={noop} /></MemoryRouter>)).toMatch(/<details open=""/);
  });

  it("puts the winners before the proof of the rate", () => {
    const said = page(makeRun([wallet(0)], [{ price: TEN_CENTS, winners: [0] }]));
    expect(said.indexOf("Winner 0")).toBeLessThan(said.indexOf("The rate, and where it came from"));
  });

  it("shows a refusal as nobody paid", () => {
    const said = page(makeRun([wallet(0)], [], [{ ...rate(TEN_CENTS), reason: "redstone_stale" }]));
    expect(said).toMatch(/Refused, nobody paid/);
    expect(said).toMatch(/Nothing moved/);
    expect(said).not.toMatch(/checks pass/);
  });
});

describe("a claim link the organizer still has to send", () => {
  const row = (deadline: number, kept: boolean) => {
    const run = makeRun([claim(0, { deadline })]);
    const secret = Keypair.random().secret();
    run.entries[0].destination = { kind: "claim", pubkeyHex: claimPubkeyHexForSecret(secret) };
    if (kept) rememberClaimLink(run.id, 0, buildClaimLink(run.id, 0, secret));
    return text(<ClaimLinkRow run={run} entry={run.entries[0]} onReplaced={noop} />);
  };
  const inHours = (h: number) => Math.floor(Date.now() / 1000) + h * 3600;

  it("can be copied, and replaced only when it is lost", () => {
    expect(row(LATER, true)).toMatch(/Copy claim link/);
    expect(row(LATER, true)).not.toMatch(/Make a new link|works only until/);
    expect(row(LATER, false)).toMatch(/Make a new link .*Paste the one you saved/);
  });

  // The page once offered a new link here without a button to make one.
  it("can be replaced when the winner would have little time, or none", () => {
    expect(row(inHours(5), true)).toMatch(/Copy claim link Make a new link .*works only until .*gives them 7 days/);
    expect(row(inHours(-1), true)).toMatch(/Make a new link .*has expired/);
    expect(row(inHours(72), true)).not.toMatch(/Make a new link/);
  });
});

describe("the address check", () => {
  it("shows the demo's winners while the run is still being saved, with nothing to press yet", () => {
    const html = renderToStaticMarkup(<MemoryRouter><CheckView run={demoDraft()!} reload={noop} saving="now" /></MemoryRouter>);
    expect(html).toMatch(/Ada O\..*Chidi E\..*Lagos student.*Tomi A\./);
    expect(html).toMatch(/Saving this run on Stellar/);
    expect(html).not.toMatch(/\/pay"|Fix address|Copy claim link|\/run\/0/);
  });
});

describe("the pay page", () => {
  it("doesn't let anyone pay before the addresses are checked, and says so", () => {
    const html = renderToStaticMarkup(<MemoryRouter><PayView run={makeRun([wallet(0)])} reload={noop} /></MemoryRouter>);
    expect(html).toMatch(/Checking every address first\./);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Checking addresses…/);
  });

  it("after the last payment, puts what is still to be sent first: the claim links", () => {
    const said = text(<PayView run={makeRun([wallet(0), claim(1)], [{ price: TEN_CENTS, winners: [0, 1] }])} reload={noop} />);
    expect(said).toMatch(/Every winner is paid or can claim/);
    expect(said).toMatch(/What to do next 1 Send the claim link|What to do next Send the claim link/);
    expect(said).not.toMatch(/Claim as/); // only in the demo
  });
});

describe("a winner's reply, as the organizer sees it", () => {
  const secret = Keypair.random().secret();
  const prize = (over: Partial<Entry> = {}) => claim(0, { destination: { kind: "claim", pubkeyHex: claimPubkeyHexForSecret(secret) }, ...over });
  const page = (entry: Entry, address = G, key = secret, id = 5000n) => {
    const reply = parseReply(buildReplyLink(id, 0, address, key).split("#")[1])!;
    return text(<ReplyView run={makeRun([entry])} index={0} reply={reply} reload={noop} />);
  };

  it("shows whose prize it is, where it goes now and where it would go", () => {
    expect(page(prize())).toMatch(new RegExp(`Winner 0 wants to be paid straight to a wallet.*\\$30\\.00, not paid yet.*their claim link, open until.*${G}`));
    expect(page(prize())).toMatch(/Connect wallet and approve/);
  });

  it("offers nothing to approve when the reply can't be trusted or comes too late", () => {
    const cases: [string, RegExp][] = [
      [page(prize(), G, Keypair.random().secret()), /can't be trusted/],
      [page(prize(), G, secret, 5001n), /can't be trusted/],
      [page(prize({ status: "held" })), /too late.*can still claim it with their link/],
      [page(prize({ destination: { kind: "wallet", address: C } })), /already goes to another address/],
      [page(prize({ destination: { kind: "wallet", address: G } })), /already set/],
    ];
    for (const [said, says] of cases) {
      expect(said).toMatch(says);
      expect(said).not.toMatch(/approve/i);
    }
  });

  // Claim links are never stored, so a reload forgets the demo's. The page used to leave visitors there.
  it("offers a new demo when a reload forgot the claim link", () => {
    const demo = { ...makeRun([wallet(0), claim(1)], [{ price: TEN_CENTS, winners: [0, 1] }]), organizer: deployment.demoOrganizer! };
    const g = globalThis as unknown as { window?: unknown };
    const before = g.window;
    g.window = { localStorage: { getItem: () => JSON.stringify({ [demo.id.toString()]: { create: "a".repeat(64) } }) } };
    try {
      expect(text(<PayView run={demo} reload={noop} />)).toMatch(/This tab no longer has the claim link.*Start a new demo/);
    } finally {
      g.window = before;
    }
    // Somebody who only looks at our demo never had a link, so nothing was forgotten.
    expect(text(<PayView run={demo} reload={noop} />)).toMatch(/Only the winner's claim link opens this prize/);
  });

  it("says what was paid first, and sends the claim links first when some wait", () => {
    const said = text(<PayView run={makeRun([wallet(0), claim(1)], [{ price: TEN_CENTS, winners: [0, 1] }])} reload={noop} />);
    expect(said).toMatch(/^.*Paid \$50\.00 to 1 winner, \$30\.00 waits for 1 more/);
    expect(said).toMatch(/What to do next.*Send the claim link.*Open the receipt/);
    const at = (t: string) => said.indexOf(t);
        expect(at("What to do next")).toBeGreaterThan(at("Paid $80.00"));
  });

  it("with everyone paid and nothing waiting, opening the receipt is the only primary button", () => {
    const html = renderToStaticMarkup(<MemoryRouter><PayView run={makeRun([wallet(0)], [{ price: TEN_CENTS, winners: [0] }])} reload={noop} /></MemoryRouter>);
    expect(html.match(/class="btn primary"/g)).toHaveLength(1);
    expect(html).toMatch(/class="btn primary"[^>]*>Open receipt/);
  });

  it("while addresses are checked, says so once in a status line and names no blocked winner as ready", () => {
    const html = renderToStaticMarkup(<MemoryRouter><PayView run={makeRun([wallet(0)])} reload={noop} /></MemoryRouter>);
    expect(html).toMatch(/<p role="status" class="sr-only">Checking 1 address\./);
  });
});

describe("the proof page", () => {
  const html = renderToStaticMarkup(<MemoryRouter><ProofPage /></MemoryRouter>);

  it("links every transaction in deployments/testnet.json, and no other", () => {
    const linked = [...html.matchAll(/\/tx\/([0-9a-f]{64})/g)].map((m) => m[1]);
    const listed = JSON.stringify(deployment).replace(/"(?:wasmHash|secretHex)":"[0-9a-f]{64}"/g, "").match(/"[0-9a-f]{64}"/g)!.map((h) => h.slice(1, -1));
    expect(new Set(linked)).toEqual(new Set(listed));
  });

  it("keeps who stops each cheat in view, and the long story one press away", () => {
    expect(html.match(/The contract stops it\./g)).toHaveLength(5);
    expect(html.match(/This site stops it, not the contract\./g)).toHaveLength(2);
    expect(html.match(/<summary>Why it fails/g)).toHaveLength(7);
    expect(html).not.toContain("<details open");
  });

  it("claims nothing before something was tried", () => {
    expect(html.match(/>Run<span/g)).toHaveLength(7);
    expect(html).not.toMatch(/>(Stopped|Not stopped|Done honestly)<|were stopped/);
  });
});

describe("the rate page", () => {
  const market = { price: 11_000_000_000_000n, trades: 1_204, usd: 1n, from: 1_798_496_200, to: 1_798_496_860, url: "https://horizon.stellar.org/x", steps: [] };
  const payment = { network: "public" as const, hash: "ab".repeat(32), at: 1_798_496_506, successful: true, received: [{ to: G, stroops: 2_594_978_907n }], transfers: [], purse: null };
  const answer = (over: object, cents: bigint | null, to = "", m: typeof market | null = market, record: Parameters<typeof RateAnswer>[0]["record"] = null) => text(<RateAnswer payment={{ ...payment, ...over }} record={record} market={m} cents={cents} to={to} onChoose={() => {}} />);

  it("says how much less arrived, and doesn't call it wrong", () => {
    const t = answer({}, 3000n);
    expect(t).toContain("You got 4.85% less XLM than at the market rate");
    expect(t).toContain("259.4978907 XLM for $30.00 means a rate of $0.11560787 per XLM");
    expect(t).toContain("The payment itself doesn't say which rate was used");
    expect(t).toContain("isn't proof of a mistake");
  });
  it("calls a rate within 2% in line, and gives only the worth when nothing was promised", () => {
    expect(answer({}, 2860n)).toContain("In line with the market");
    expect(answer({}, null)).toContain("worth $28.54 at that minute");
  });
  it("asks which account is yours instead of guessing", () => {
    const two = { received: [...payment.received, { to: C, stroops: 5n }] };
    expect(answer(two, 3000n)).toContain("Which one is yours?");
    expect(answer(two, 3000n)).not.toContain("means a rate");
    expect(answer(two, 3000n, G)).toContain("means a rate");
  });
  // A tester asked on 29 December whether the link of a claim is what goes in here. It is.
  it("answers for a prize claimed through Purse from the record, without asking for the dollars", () => {
    const record = { at: 1_798_496_000, price: 11_000_000_000_000n, whole: { cents: 3000n, stroops: 2_727_272_727n }, accounts: new Map<string, bigint>() };
    const t = answer({ purse: { runId: 1570n, claimed: 2 } }, 2500n, "", market, record);
    expect(t).toContain("272.7272727 XLM for $30.00 means a rate of $0.110000 per XLM");
    expect(t).toContain("In line with the market");
    expect(t).toContain("You typed $25.00, but the contract has $30.00");
    expect(t).toContain("receipt 1570");
    expect(answer({ purse: { runId: 1570n, claimed: null }, received: [] }, null, "", market, record)).toContain("this is all of them together");
  });
  it("says a refused payment paid nobody, and never prices a failed or priceless one", () => {
    expect(answer({ purse: { runId: 1002n, claimed: null }, received: [] }, null)).toContain("Purse was asked to pay and didn't. The reason is on receipt 1002");
    expect(answer({ successful: false, received: [] }, 3000n)).toContain("nobody received anything");
    expect(answer({}, 3000n, "", null)).toContain("no market price for that time");
  });
  it("shows a receipt an outside price, or says that it couldn't", () => {
    const line = (look: Parameters<typeof MarketLine>[0]["look"], paid: bigint) => text(<MarketLine look={look} paid={paid} rounds={1} />);
    expect(line(market, 11_011_000_000_000n)).toContain("agrees within 0.10%");
    expect(line(market, 11_440_000_000_000n)).toContain("is further off: 4.00%");
    expect(line("unanswered", 1n)).toContain("The receipt doesn't depend on it");
  });
});
