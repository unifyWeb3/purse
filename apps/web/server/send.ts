import { isSponsoredCall, type CodeHashOf } from "./relayPolicy";
import { clientIp, createRateLimiter, type RateLimiter } from "./rateLimit";

/**
 * /api/send: same-origin relayer proxy for Smart Account Kit. Takes {func, auth[]},
 * checks it against the sponsorship policy, and forwards it to OpenZeppelin Channels
 * with the Bearer key added server-side. The key is never logged or returned.
 */
export const DEFAULT_CHANNELS_URL = "https://channels.openzeppelin.com/testnet/";

export interface SendEnv {
  CHANNELS_API_KEY?: string;
  CHANNELS_BASE_URL?: string;
}

function json(status: number, body: unknown): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** A claim needs two calls and sending the prize on needs one more. */
export const SEND_RATE_LIMIT = { limit: 20, windowMs: 10 * 60 * 1000 } as const;
/** Real claim payloads are about 3 KB. */
export const MAX_SEND_BODY_BYTES = 32_768;

/** Validate and shape the upstream params, or return an error string. */
export function buildRelayerParams(body: unknown): { params: { func: string; auth: string[] } } | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "invalid JSON body" };
  const { func, auth } = body as { func?: unknown; auth?: unknown };
  if (typeof func !== "string" || !Array.isArray(auth) || !auth.every((a) => typeof a === "string")) {
    return { error: "expected {func, auth}" };
  }
  return { params: { func, auth } };
}

export interface SendDeps {
  limiter?: RateLimiter;
  socketAddress?: string | null;
  fetchImpl?: typeof fetch;
  codeHashOf?: CodeHashOf;
}

let shared: RateLimiter | null = null;

/** Enough to trace a failure with Vercel or the relayer; never the key or the body. */
function log(request: Request, message: string): void {
  console.warn(`[send] ${new Date().toISOString()} ${message} (request ${request.headers.get("x-vercel-id") ?? "local"})`);
}
const upstreamId = (res: Response) => res.headers.get("x-request-id") ?? res.headers.get("cf-ray") ?? "none";

export async function handleSend(
  request: Request,
  env: SendEnv,
  deps: SendDeps = {},
): Promise<Response> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  if (request.method === "GET") {
    return json(200, { ok: true, service: "purse-relayer-proxy", configured: Boolean(env.CHANNELS_API_KEY) });
  }
  if (request.method !== "POST") return json(405, { success: false, error: "method not allowed" });

  const apiKey = (env.CHANNELS_API_KEY ?? "").trim();
  if (!apiKey) return json(503, { success: false, error: "relayer not configured" });

  const limiter = deps.limiter ?? (shared ??= createRateLimiter(SEND_RATE_LIMIT));
  const verdict = limiter.check(clientIp(request.headers, deps.socketAddress));
  if (!verdict.ok) return json(429, { success: false, error: "Too many requests. Try again in a few minutes." });

  const raw = await request.text();
  if (raw.length > MAX_SEND_BODY_BYTES) return json(413, { success: false, error: "request too large" });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { success: false, error: "invalid JSON body" });
  }
  const built = buildRelayerParams(body);
  if ("error" in built) return json(400, { success: false, error: built.error });
  let sponsored: boolean;
  try {
    sponsored = await isSponsoredCall(built.params.func, deps.codeHashOf);
  } catch {
    log(request, "could not look up the account");
    return json(502, { success: false, error: "Could not check this request. Try again." });
  }
  if (!sponsored) return json(403, { success: false, error: "This relayer only sponsors Purse claims." });

  const upstreamUrl = (env.CHANNELS_BASE_URL ?? "").trim() || DEFAULT_CHANNELS_URL;
  // One retry on a network failure or an upstream 502/503/504. A repeated
  // submit is safe: a duplicate claim or deploy fails on-chain without moving funds.
  const init = {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ params: built.params }),
  };
  let lastStatus = 0;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const upstream = await fetchImpl(upstreamUrl, init);
      lastStatus = upstream.status;
      if ([502, 503, 504].includes(upstream.status) && attempt === 1) {
        log(request, `upstream status ${upstream.status}, id ${upstreamId(upstream)}, retrying`);
        continue;
      }
      if (upstream.status >= 400) log(request, `upstream status ${upstream.status}, id ${upstreamId(upstream)} (attempt ${attempt})`);
      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: { "content-type": upstream.headers.get("content-type") ?? "application/json", "cache-control": "no-store" },
      });
    } catch (e) {
      log(request, `upstream fetch failed (attempt ${attempt}): ${e instanceof Error ? e.name : "error"}`);
      if (attempt === 2) return json(502, { success: false, error: "upstream fetch failed" });
    }
  }
  return json(502, { success: false, error: `upstream status ${lastStatus}` });
}
