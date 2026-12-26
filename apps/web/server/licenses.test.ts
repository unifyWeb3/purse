import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { licenseNotices, packageDir } from "../licenses.mjs";

const made: string[] = [];
function fakePackage(name: string, license?: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purse-licence-"));
  made.push(dir);
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0", license }));
  fs.writeFileSync(path.join(dir, "LICENSE"), `text of ${name}`);
  return dir;
}
afterEach(() => made.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true })));

describe("licences of shipped code", () => {
  it("includes each package's licence text", () => {
    const text = licenseNotices([fakePackage("b", "Apache-2.0"), fakePackage("a", "(MIT OR GPL-3.0)")], "Heading");
    expect(text.indexOf("a 1.0.0")).toBeLessThan(text.indexOf("b 1.0.0"));
    expect(text).toContain("text of b");
  });

  it.each(["GPL-3.0", "AGPL-3.0-only", "MIT AND GPL-2.0", "SEE LICENSE IN LICENSE.md", undefined])("stops the build on %s", (license) => {
    expect(() => licenseNotices([fakePackage("bad", license)], "Heading")).toThrow(/bad 1\.0\.0/);
  });

  it("finds the package a bundled file belongs to", () => {
    expect(packageDir("/x/node_modules/@scope/pkg/lib/a.js?v=1")).toBe("/x/node_modules/@scope/pkg");
    expect(packageDir("/x/node_modules/a/node_modules/b/i.js")).toBe("/x/node_modules/a/node_modules/b");
    expect(packageDir("/x/src/main.tsx")).toBeNull();
  });
});
