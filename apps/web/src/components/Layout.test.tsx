import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import App from "../App";
import { deployment } from "../deployment";
import { GROUPS, WalletRow } from "./AppShell";
import { AppShell, DocumentLayout, SiteLayout } from "./Layout";
import { ReceiptSkeleton } from "./Skeletons";
import { Settle } from "./ui";

// `reloadDocument` leaves no trace in the markup, so the test makes it leave one.
vi.mock("react-router-dom", async (original) => {
  const real = await original<typeof import("react-router-dom")>();
  return { ...real, Link: ({ reloadDocument, ...props }: ComponentProps<typeof real.Link>) => <real.Link {...props} data-reload={reloadDocument ? "" : undefined} /> };
});

// "Pay winners" reads the address bar while it draws, for request links.
vi.stubGlobal("window", { location: { hash: "" } });

const at = (path: string, Frame: () => React.ReactNode) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route element={<Frame />}><Route path="*" element={<p>content</p>} /></Route></Routes>
    </MemoryRouter>,
  );
const app = (path: string) => renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
const sidebar = (html: string) => html.match(/<aside class="sidebar">.*?<\/aside>/s)?.[0] ?? "";
const current = (html: string) => [...sidebar(html).matchAll(/<a [^>]*aria-current="page"[^>]*>(.*?)<\/a>/g)].map((m) => m[1].replace(/<svg.*<\/svg>/, ""));
const items = GROUPS.flatMap((g) => g.items);

describe("the app's navigation", () => {
  it("lists the pages by job", () => {
    expect(items.map((i) => i.text)).toEqual(["Home", "Pay winners", "Lock prizes", "Judge", "Receive", "Check a rate", "Address check", "Proof", "Example receipt"]);
    expect(GROUPS.map((g) => g.title)).toEqual([undefined, "Prizes", "Winners", "Check"]);
    const html = sidebar(at("/app", AppShell));
    for (const title of ["Prizes", "Winners", "Check"]) {
      const id = html.match(new RegExp(`id="([^"]+)">${title}<`))?.[1];
      expect(html).toContain(`aria-labelledby="${id}"`);
    }
  });
  it("points every link at a page that exists", () => {
    for (const { to } of items) expect(app(to), to).not.toContain("Page not found");
    expect(app("/nothing-here")).toContain("Page not found");
  });
  it("marks the current page, also from the pages below it", () => {
    const marked: [string, string][] = [["/app", "Home"], ["/new", "Pay winners"], ["/run/5/check", "Pay winners"], ["/run/5/fund", "Pay winners"], ["/lock", "Lock prizes"], ["/lock/new", "Lock prizes"], ["/lock/101", "Lock prizes"], ["/judge", "Judge"], ["/address", "Address check"], ["/receive", "Receive"]];
    for (const [path, text] of marked) expect(current(at(path, AppShell)), path).toEqual([text]);
    expect(current(at("/demo", AppShell))).toEqual([]);
  });
  it("is also behind a Menu button, and the licences stay linked", () => {
    const html = at("/new", AppShell);
    expect(html).toMatch(/aria-haspopup="dialog">.*?Menu<\/button><dialog class="menu" aria-label="Menu">/s);
    expect(html).toContain('href="/licenses.txt"');
    expect(html).toContain('class="footer"');
  });
});

describe("old addresses", () => {
  it.each(["/", "/app", "/new", "/lock", "/lock/new", "/lock/101", "/judge", "/receive", "/rate", "/address", "/proof", "/demo", "/r/1001", "/run/1449/check", "/run/1449/pay", "/run/1449/fund", "/c/1006/2", "/reply/1006/2"])("%s still has its page", (path) => {
    expect(app(path)).not.toContain("Page not found");
  });
});

describe("the front page's header", () => {
  it("has four links and one button, which is not the primary one", () => {
    const header = at("/", SiteLayout).match(/<header.*?<\/header>/s)?.[0] ?? "";
    const nav = header.match(/<nav class="site-nav".*?<\/nav>/s)?.[0] ?? "";
    expect([...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/lock", "/receive", "/rate", "/proof"]);
    expect(header).toContain('<a class="btn" href="/app"');
    expect(header).not.toContain("primary");
  });
});

describe("a document", () => {
  it.each([`/r/${deployment.demoRunId}`, "/c/5/0"])("%s has no navigation", (path) => {
    const html = at(path, DocumentLayout);
    expect(html).not.toContain("<nav");
    expect(html).not.toContain("<dialog class=\"menu\"");
    expect(html).toContain("Back to Purse");
  });
  it("goes back to the app from a receipt", () => {
    const html = at("/r/1001", DocumentLayout);
    expect(html).toMatch(/<a class="back no-print"[^>]* href="\/app"/);
    expect(html).not.toContain("data-reload");
  });
  it("loads the next page afresh from a claim page, on every link that stays on this site", () => {
    const html = at("/c/5/0", DocumentLayout);
    expect(html).toMatch(/<a class="back no-print" data-reload="" href="\/"/);
    const links = [...html.matchAll(/<a [^>]*href="\/[^"]*"[^>]*>/g)].map((m) => m[0]).filter((a) => !a.includes("licenses.txt"));
    expect(links).toHaveLength(2);
    for (const a of links) expect(a).toContain("data-reload");
  });
});

describe("the wallet row", () => {
  const G = "GAUT000000000000000000000000000000000000000000000000UVKG";
  const row = (over: Partial<ComponentProps<typeof WalletRow>>) =>
    renderToStaticMarkup(<WalletRow address={G} funds={null} busy={false} error={null} onConnect={() => undefined} {...over} />);

  it("offers to connect, says it is connecting, and says why it failed", () => {
    expect(row({ address: null })).toContain("Connect wallet");
    expect(row({ address: null, busy: true })).toMatch(/disabled="".*Connecting…/s);
    expect(row({ address: null, error: "You closed the wallet." })).toContain('role="alert">You closed the wallet.');
  });
  it("shows the short address and what it can spend", () => {
    const html = row({ funds: { state: "ready", spendable: 98_123_400_000n } });
    expect(html).toContain("GAUT…UVKG");
    expect(html).toContain("9,812.34 XLM");
  });
  it("never shows a zero it didn't read", () => {
    for (const [funds, text] of [[{ state: "unavailable" }, "balance unavailable"], [{ state: "loading" }, "reading…"], [{ state: "missing" }, "not on testnet yet"]] as const) {
      const html = row({ funds });
      expect(html).toContain(text);
      expect(html).not.toContain("XLM");
    }
  });
});

describe("skeletons and settling figures", () => {
  it("a skeleton is one status with a name, and its heading is for screen readers", () => {
    const html = renderToStaticMarkup(<ReceiptSkeleton />);
    expect(html).toMatch(/role="status" aria-label="Loading the receipt"/);
    expect(html.match(/<h1/g)).toHaveLength(1);
  });
  it("a figure animates only after it has changed", () => {
    expect(renderToStaticMarkup(<Settle value="$10.00">$10.00</Settle>)).not.toMatch(/settle/);
  });
});
