import { submitOurselves, type SignedCall } from "./ownSubmit";
import { isSponsoredCall, type CodeHashOf } from "./relayPolicy";
import { clientIp, createRateLimiter, type RateLimiter } from "./rateLimit";

/**
 * /api/send: same-origin relayer proxy for Smart Account Kit. Takes {func, auth[]},
 * checks it against the sponsorship policy, and forwards it to OpenZeppelin Channels
 * with the Bearer key added server-side. The key is never logged or returned.
 *
 * A winner without a wallet has no other way in, so the relayer isn't the only one: when it fails,
 * is slow or isn't set up, this server sends the same call itself (ownSubmit.ts).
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

/** The relayer usually needs 5 to 15 seconds. After this we start on our own as well. */
export const RELAYER_PATIENCE_MS = 20_000;
/** The host ends a request after 60 seconds. */
const RELAYER_LIMIT_MS = 52_000;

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
  submit?: (call: SignedCall) => Promise<string>;
  patienceMs?: number;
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

  /** The relayer's answer. A refusal (4xx, but not "too many" or "too slow") is an answer too; anything else that isn't one is thrown. */
  const relay = async (): Promise<Response> => {
    if (!apiKey) throw new Error("no relayer key");
    const upstream = await fetchImpl((env.CHANNELS_BASE_URL ?? "").trim() || DEFAULT_CHANNELS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ params: built.params }),
      signal: AbortSignal.timeout(RELAYER_LIMIT_MS),
    });
    if (upstream.status >= 400) log(request, `relayer status ${upstream.status}, id ${upstreamId(upstream)}`);
    // 429 and 408 say "not now", which is no answer about the claim itself.
    if (upstream.status >= 500 || upstream.status === 429 || upstream.status === 408) throw new Error(`relayer status ${upstream.status}`);
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": upstream.headers.get("content-type") ?? "application/json", "cache-control": "no-store" },
    });
  };
  const relayed = relay();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const patience = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), deps.patienceMs ?? RELAYER_PATIENCE_MS)));
  const first = await Promise.race([relayed.catch(() => null), patience]);
  clearTimeout(timer);
  if (first) return first;

  const own = (deps.submit ?? submitOurselves)(built.params).then((hash) => {
    log(request, "sent without the relayer");
    return json(200, { success: true, data: { hash, status: "confirmed" } });
  });
  own.catch((e) => log(request, `our own submission failed: ${e instanceof Error ? e.message.slice(0, 200) : "error"}`));
  const accepted = relayed.then((res) => (res.ok ? res : Promise.reject(new Error("refused by the relayer"))));
  try {
    return await Promise.any([accepted, own]);
  } catch {
    return json(502, { success: false, error: "The network didn't take this request. Try again." });
  }
}
