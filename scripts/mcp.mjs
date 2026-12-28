#!/usr/bin/env node
// The same five read-only tools as /api/mcp, for an MCP client on this computer:  npm run mcp
// One JSON-RPC message per line on stdin, one answer per line on stdout. No keys, no .env.
import net from "node:net";
import readline from "node:readline";
import { registerTsx } from "./lib.mjs";

net.setDefaultAutoSelectFamilyAttemptTimeout(2_000);
await registerTsx();
const { answerMcp, mcpWorld } = await import("../apps/web/server/mcp.ts");
const world = mcpWorld(process.env.PUBLIC_APP_URL ?? "https://purse-lime.vercel.app");

for await (const line of readline.createInterface({ input: process.stdin })) {
  if (line.trim() === "") continue;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "The line isn't valid JSON." } })}\n`);
    continue;
  }
  const { body } = await answerMcp(message, world);
  if (body !== null) process.stdout.write(`${JSON.stringify(body)}\n`);
}
