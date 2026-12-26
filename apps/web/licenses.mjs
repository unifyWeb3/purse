// Licence texts for third-party code we ship, and a guard on what may be shipped.
import fs from "node:fs";
import path from "node:path";

const PERMISSIVE = new Set(["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD", "CC0-1.0", "Unlicense", "BlueOak-1.0.0"]);

/** Directory of the npm package a bundled file belongs to, or null for our own code. */
export function packageDir(file) {
  const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file.split("?")[0].replace(/^\0/, ""));
  return match ? match[1] : null;
}

function isPermissive(license) {
  // "MIT OR GPL-3.0" lets us choose; "MIT AND Zlib" needs every part to be fine.
  return String(license).replace(/[()]/g, "").split(/ OR /i).some((choice) => choice.split(/ AND /i).every((id) => PERMISSIVE.has(id.trim())));
}

export function licenseNotices(dirs, heading) {
  const refused = [];
  const byName = new Map();
  for (const dir of dirs) {
    const { name, version, license, licenses } = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    const id = license ?? licenses?.map((l) => l.type).join(" OR ") ?? "none declared";
    if (!isPermissive(id)) refused.push(`${name} ${version}: ${typeof id === "string" ? id : JSON.stringify(id)}`);
    const texts = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|notice|copying)/i.test(f)).sort();
    const body = texts.map((f) => fs.readFileSync(path.join(dir, f), "utf8").trim()).join("\n\n") || `No licence file in the package; it declares ${id}.`;
    byName.set(`${name} ${version}`, `${"=".repeat(80)}\n${name} ${version} (${id})\n${"=".repeat(80)}\n\n${body}\n`);
  }
  if (refused.length > 0) throw new Error(`These packages can't be shipped in an MIT app:\n  ${refused.join("\n  ")}`);
  return `${heading}\n\n${[...byName.keys()].sort().map((k) => byName.get(k)).join("\n")}`;
}
