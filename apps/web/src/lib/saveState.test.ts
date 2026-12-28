import { describe, expect, it } from "vitest";
import { primaryAction, saveDisabledReason } from "./saveState";

const ready = { saving: false, hasWallet: true, hasAmount: true, importing: false };

describe("why Save can't be pressed", () => {
  it("is null when there is a wallet and an amount", () => {
    expect(saveDisabledReason(ready)).toBeNull();
  });
  it("asks for an amount before a wallet, because a wallet can't fix an empty list", () => {
    expect(saveDisabledReason({ ...ready, hasAmount: false, hasWallet: false })).toBe("Add a winner with a dollar amount first");
  });
  it("asks for a wallet when the list is fine", () => {
    expect(saveDisabledReason({ ...ready, hasWallet: false })).toBe("Connect a wallet to save");
  });
  it("says an unadded list comes first", () => {
    expect(saveDisabledReason({ ...ready, importing: true })).toMatch(/Add the list above/);
  });
  it("says so while saving", () => {
    expect(saveDisabledReason({ ...ready, saving: true })).toMatch(/Saving the run/);
  });
});

describe("the one primary button", () => {
  it("is Connect wallet without a wallet, Save with one", () => {
    expect(primaryAction({ hasWallet: false, importing: false })).toBe("connect");
    expect(primaryAction({ hasWallet: true, importing: false })).toBe("save");
  });
  it("is none while a list waits to be added, because that has its own primary button", () => {
    expect(primaryAction({ hasWallet: true, importing: true })).toBe("none");
    expect(primaryAction({ hasWallet: false, importing: true })).toBe("none");
  });
});
