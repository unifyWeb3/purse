#!/usr/bin/env node
// Get a free OpenZeppelin Channels testnet key and save it in .env, so passkey claims
// go through it on your own copy, as on the live site. The key is never printed.
import fs from "node:fs";
import { ENV_PATH, loadClientModule, loadEnvIfPresent } from "./lib.mjs";

async function newKey() {
  const res = await fetch("https://channels.openzeppelin.com/testnet/gen", { signal: AbortSignal.timeout(30_000) });
  const { apiKey } = res.ok ? await res.json() : {};
  if (!apiKey) throw new Error(`HTTP ${res.status}`);
  return apiKey;
}

loadEnvIfPresent();
if (process.env.CHANNELS_API_KEY) {
  console.log("CHANNELS_API_KEY is already set; nothing to do.");
} else {
  try {
    const { retryRead } = await loadClientModule();
    const apiKey = await retryRead(newKey);
    const current = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, "utf8") : "";
    const kept = current.split("\n").filter((line) => line !== "" && !line.startsWith("CHANNELS_API_KEY="));
    fs.writeFileSync(ENV_PATH, `${[...kept, `CHANNELS_API_KEY=${apiKey}`].join("\n")}\n`, { mode: 0o600 });
    console.log("Saved a testnet relayer key to .env. `npm start` now uses the relayer first.");
  } catch (e) {
    console.error(`The relayer didn't give out a key (${e.message}). Nothing was changed. Try again in a minute.`);
    process.exitCode = 1;
  }
}
