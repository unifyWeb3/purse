#!/usr/bin/env node
// Get a free OpenZeppelin Channels testnet key and save it in .env, so passkey claims
// work on your own copy. The key is never printed.
import fs from "node:fs";
import { ENV_PATH, loadEnvIfPresent } from "./lib.mjs";

loadEnvIfPresent();
if (process.env.CHANNELS_API_KEY) {
  console.log("CHANNELS_API_KEY is already set; nothing to do.");
} else {
  const res = await fetch("https://channels.openzeppelin.com/testnet/gen", { signal: AbortSignal.timeout(30_000) });
  const { apiKey } = res.ok ? await res.json() : {};
  if (!apiKey) throw new Error(`The relayer did not return a key (HTTP ${res.status}). Try again in a minute.`);
  const current = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, "utf8") : "";
  const kept = current.split("\n").filter((line) => line !== "" && !line.startsWith("CHANNELS_API_KEY="));
  fs.writeFileSync(ENV_PATH, `${[...kept, `CHANNELS_API_KEY=${apiKey}`].join("\n")}\n`, { mode: 0o600 });
  console.log("Saved a testnet relayer key to .env. Passkey claims now work with `npm start`.");
}
