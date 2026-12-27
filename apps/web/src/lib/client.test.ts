import { describe, expect, it } from "vitest";
import { parseEntryIndexParam, parseRunIdParam } from "./client";

describe("addresses of runs and prizes", () => {
  it("reads a run number, and gives each run one address only", () => {
    expect(parseRunIdParam("1006")).toBe(1006n);
    expect(parseRunIdParam("0")).toBe(0n);
    for (const bad of ["01006", "-1", "1e3", "abc", "", " 1", "18446744073709551616", undefined]) expect(parseRunIdParam(bad), String(bad)).toBeNull();
  });

  it("reads a winner's position", () => {
    expect(parseEntryIndexParam("2")).toBe(2);
    for (const bad of ["-1", "abc", "4294967296", "", undefined]) expect(parseEntryIndexParam(bad), String(bad)).toBeNull();
  });
});
