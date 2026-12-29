// Local production server: serves ./dist, /api/send and /api/demo, with SPA fallback.
// Run with: node --import tsx server.mjs   (after `npm run build`)
import net from "node:net";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { loadDotEnv } from "./server/env.ts";
import { handleSend } from "./server/send.ts";
import { handleDemo, DEMO_RATE_LIMIT } from "./server/demo.ts";
import { handleLock, LOCK_RATE_LIMIT } from "./server/lock.ts";
import { handleMcp, mcpWorld, MCP_RATE_LIMIT } from "./server/mcp.ts";
import { createRateLimiter } from "./server/rateLimit.ts";
import { fundWithTestXlm } from "./src/lib/friendbot.ts";

// Node gives each connection attempt 250 ms by default, which fails at random on slow or
// distant networks (measured: 10 of 40 calls from Lagos, 0 of 40 with this setting).
net.setDefaultAutoSelectFamilyAttemptTimeout(2_000);

const here = path.dirname(fileURLToPath(import.meta.url));
loadDotEnv(path.resolve(here, "../../.env"));
loadDotEnv(path.resolve(here, ".env"));

const PORT = Number(process.env.PORT ?? 3000);
const DIST = path.resolve(here, "dist");
const limiter = createRateLimiter(DEMO_RATE_LIMIT);
const lockLimiter = createRateLimiter(LOCK_RATE_LIMIT);
const mcpLimiter = createRateLimiter(MCP_RATE_LIMIT);

/**
 * Without DEMO_ORGANIZER_SECRET (any copy but the hosted one), the demo button uses a
 * throwaway testnet account that friendbot funds the first time it is needed.
 */
let throwaway;
async function demoEnv() {
  if (process.env.DEMO_ORGANIZER_SECRET) return process.env;
  throwaway ??= (async () => {
    const key = Keypair.random();
    if (!(await fundWithTestXlm(key.publicKey()))) throw new Error("the testnet faucet didn't answer");
    console.log(`Demo organizer for this server: ${key.publicKey()} (throwaway, testnet)`);
    return key.secret();
  })();
  try {
    return { ...process.env, DEMO_ORGANIZER_SECRET: await throwaway };
  } catch (e) {
    throwaway = undefined;
    console.error(`Could not fund a demo organizer: ${e.message}`);
    return process.env;
  }
}

// The hosted site's security headers, so a page that would break there breaks here too.
const HEADER_RULES = JSON.parse(fs.readFileSync(path.resolve(here, "vercel.json"), "utf8")).headers.map((rule) => ({
  matches: new RegExp(`^${rule.source}$`),
  headers: Object.fromEntries(rule.headers.map(({ key, value }) => [key, value])),
}));
const securityHeaders = (urlPath) => Object.assign({}, ...HEADER_RULES.filter((r) => r.matches.test(urlPath)).map((r) => r.headers));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

async function toRequest(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
    else if (v !== undefined) headers.set(k, v);
  }
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(`http://${req.headers.host ?? "localhost"}${req.url}`, {
    method: req.method,
    headers,
    body: hasBody ? body : undefined,
  });
}

async function sendResponse(res, response) {
  const headers = {};
  response.headers.forEach((v, k) => (headers[k] = v));
  res.writeHead(response.status, headers);
  res.end(Buffer.from(await response.arrayBuffer()));
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent((req.url ?? "/").split("?")[0]);
  let file = path.join(DIST, path.normalize(urlPath));
  if (!file.startsWith(DIST)) {
    res.writeHead(403).end();
    return;
  }
  const isAsset = path.extname(file) !== "";
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (isAsset) {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }
    file = path.join(DIST, "index.html"); // SPA fallback: /r/*, /run/*, /c/*, /new
  }
  if (!fs.existsSync(file)) {
    res.writeHead(503, { "content-type": "text/plain" }).end("Build missing: run `npm run build` first.");
    return;
  }
  const type = TYPES[path.extname(file)] ?? "application/octet-stream";
  const cache = file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache";
  res.writeHead(200, { ...securityHeaders(urlPath), "content-type": type, "cache-control": cache });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const route = (req.url ?? "/").split("?")[0];
    if (route === "/api/send") {
      return sendResponse(res, await handleSend(await toRequest(req), process.env, { socketAddress: req.socket.remoteAddress }));
    }
    if (route === "/api/demo") {
      return sendResponse(
        res,
        await handleDemo(await toRequest(req), {
          env: await demoEnv(),
          limiter,
          socketAddress: req.socket.remoteAddress,
        }),
      );
    }
    if (route === "/api/lock") {
      return sendResponse(res, await handleLock(await toRequest(req), { env: await demoEnv(), limiter: lockLimiter, socketAddress: req.socket.remoteAddress }));
    }
    if (route === "/api/mcp") {
      const request = await toRequest(req);
      return sendResponse(res, await handleMcp(request, { limiter: mcpLimiter, world: mcpWorld(new URL(request.url).origin), socketAddress: req.socket.remoteAddress }));
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405).end();
      return;
    }
    serveStatic(req, res);
  } catch {
    res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: "internal_error" }));
  }
});

server.listen(PORT, () => {
  console.log(`Purse web listening on http://localhost:${PORT}`);
  if (!process.env.CHANNELS_API_KEY) console.log("No relayer key: this server sends passkey claims itself, from a throwaway testnet account.");
});
