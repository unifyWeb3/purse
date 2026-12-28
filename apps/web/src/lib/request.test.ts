import { describe, expect, it } from "vitest";
import { buildRequestLink, matchRequests, parseRequest, requestProblems, type SentRequest } from "./request";

const to = "GBS4CNWNIQ4T7NRRWPQ5HU7LJTVT2RINVZDHGUGAB6GLLNPV3QQKISZO";
const request = { label: "2nd place, Team Baobab", usd: "1,250.00", address: to, note: "Lagos & Ibadan: 50% each #1" };
const fragment = (link: string) => link.slice(link.indexOf("#"));

describe("a request to be paid", () => {
  it("arrives as it was written, in the part of the link servers never see", () => {
    const link = buildRequestLink(request);
    expect(link.startsWith("/new#")).toBe(true);
    expect(parseRequest(fragment(link))).toEqual({ request, left: [] });
  });

  it("leaves out what isn't right and says so, instead of repairing it", () => {
    expect(parseRequest(`#for=Ada&usd=12,50&to=${to}`)).toEqual({ request: { label: "Ada", usd: "", address: to, note: "" }, left: ["the amount"] });
    expect(parseRequest("#for=&usd=50&to=GABC")).toMatchObject({ request: { usd: "50", address: "" }, left: ["the name", "the address"] });
    expect(parseRequest(`#for=Ada&usd=-5&to=${to}`)?.request.usd).toBe("");
    expect(parseRequest(`#for=${"x".repeat(200)}&usd=5&to=${to}`)?.request.label).toBe("");
  });

  it("can't smuggle in hidden characters", () => {
    expect(parseRequest(`#for=Ada%0A%E2%80%AEevil&usd=5&to=${to}`)?.request.label).toBe("Adaevil");
  });

  it("is nothing when the link has no request in it", () => {
    for (const other of ["", "#", "#main", `#${to}`]) expect(parseRequest(other)).toBeNull();
  });

  it("names every field that needs work", () => {
    expect(Object.keys(requestProblems({ label: " ", usd: "x", address: "", note: "n".repeat(141) }))).toEqual(["label", "usd", "address", "note"]);
    expect(requestProblems(request)).toEqual({});
  });
});

describe("which requests were paid", () => {
  const asked = (at: number, cents = 5000): SentRequest => ({ label: "Ada", cents, address: to, note: "", at });
  const prize = (at: number, cents: bigint | null = 5000n) => ({ at, cents });

  it("takes one later prize of the same dollars for each", () => {
    const [a, b] = [asked(1000), asked(2000)];
    expect(matchRequests([b, a], [prize(3000)]).map((m) => m.paid?.at ?? null)).toEqual([null, 3000]);
    expect(matchRequests([b, a], [prize(3100), prize(3000)]).map((m) => m.paid?.at)).toEqual([3100, 3000]);
  });

  it("doesn't take an older prize, other dollars, or one whose dollars aren't known", () => {
    expect(matchRequests([asked(1000)], [prize(500), prize(2000, 4999n), prize(2000, null)])[0].paid).toBeNull();
  });
});
