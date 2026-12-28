import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { deployment } from "../deployment";
import { Layout } from "./Layout";
import { ReceiptSkeleton } from "./Skeletons";
import { Settle } from "./ui";

const page = (path: string) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route element={<Layout />}><Route path="*" element={<p>content</p>} /></Route></Routes>
    </MemoryRouter>,
  );
const nav = (html: string) => html.match(/<nav[^>]*>.*?<\/nav>/s)?.[0] ?? "";
const current = (html: string) => [...nav(html).matchAll(/<a [^>]*aria-current="page"[^>]*>(.*?)<\/a>/g)].map((m) => m[1]);

describe("the header", () => {
  it("has four text links and no button", () => {
    const html = nav(page("/"));
    expect(html).toMatch(/Pay winners.*Receive.*Address check.*Example receipt/s);
    expect(html).not.toMatch(/class="btn/);
    expect(current(page("/"))).toEqual([]);
  });
  it("marks the current page, and counts the pages of a payout as Pay winners", () => {
    expect(current(page("/new"))).toEqual(["Pay winners"]);
    expect(current(page("/run/5/check"))).toEqual(["Pay winners"]);
    expect(current(page("/run/5/pay"))).toEqual(["Pay winners"]);
    expect(current(page("/address"))).toEqual(["Address check"]);
    expect(current(page("/receive"))).toEqual(["Receive"]);
    expect(current(page(`/r/${deployment.demoRunId}`))).toEqual(["Example receipt"]);
  });
  it("shows no navigation on a claim page", () => {
    expect(nav(page("/c/5/0"))).toBe("");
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
