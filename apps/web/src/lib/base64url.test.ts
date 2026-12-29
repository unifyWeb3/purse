import { Buffer as BrowserBuffer } from "buffer/";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fromBase64Url, toBase64Url } from "./base64url";

afterEach(() => vi.unstubAllGlobals());

describe("base64url for links and JSON", () => {
  it("round trips every byte value without + / or =", () => {
    for (let length = 0; length < 6; length++) {
      const bytes = Uint8Array.from({ length: 256 + length }, (_, i) => (i * 7 + length) % 256);
      const text = toBase64Url(bytes);
      expect(text).toMatch(/^[\w-]*$/);
      expect(Array.from(fromBase64Url(text))).toEqual(Array.from(bytes));
    }
  });

  it("matches Node's own base64url", () => {
    const bytes = Uint8Array.from([251, 255, 254, 0, 1, 2, 62, 63]);
    expect(toBase64Url(bytes)).toBe(Buffer.from(bytes).toString("base64url"));
  });

  it("works with the browser's buffer package, which has no base64url encoding", () => {
    // The `buffer` package that stands in for Node's in the browser throws on "base64url".
    expect(() => BrowserBuffer.from("AA").toString("base64url" as never)).toThrow();
    vi.stubGlobal("Buffer", BrowserBuffer);
    const bytes = new TextEncoder().encode("héllo wörld ✓ ~~~???");
    const text = toBase64Url(bytes);
    expect(text).toMatch(/^[\w-]+$/);
    expect(new TextDecoder().decode(fromBase64Url(text))).toBe("héllo wörld ✓ ~~~???");
  });
});
