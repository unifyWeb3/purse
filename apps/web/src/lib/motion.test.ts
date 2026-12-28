import { describe, expect, it } from "vitest";
import { motionAllowed } from "./motion";

const io = function IO() {};
const media = (reduce: boolean) => () => ({ matches: reduce });

describe("when the front page may hide things before it shows them", () => {
  it("allows it with an observer and no request for less motion", () => {
    expect(motionAllowed({ matchMedia: media(false), IntersectionObserver: io })).toBe(true);
  });
  it("never when the visitor asked for less motion", () => {
    expect(motionAllowed({ matchMedia: media(true), IntersectionObserver: io })).toBe(false);
  });
  it("never without an observer, or when the browser can't answer", () => {
    expect(motionAllowed({ matchMedia: media(false) })).toBe(false);
    expect(motionAllowed({ IntersectionObserver: io })).toBe(false);
    expect(motionAllowed({ matchMedia: () => { throw new Error("no"); }, IntersectionObserver: io })).toBe(false);
  });
});
