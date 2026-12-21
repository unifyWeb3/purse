/**
 * /api/send — same-origin relayer proxy for Smart Account Kit. Mirrors the
 * Gate 1 spike proxy: POST only, body is exactly one of {func, auth[]} or
 * {xdr}, wrapped as {params} and forwarded to OpenZeppelin Channels with the
 * Bearer key added server-side. The key is never logged or returned.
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

/** Validate and shape the upstream params, or return an error string. */
export function buildRelayerParams(body: unknown): { params: Record<string, unknown> } | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "invalid JSON body" };
  }
  const b = body as { func?: unknown; auth?: unknown; xdr?: unknown };
  const hasFunc = typeof b.func === "string" && Array.isArray(b.auth);
  const hasXdr = typeof b.xdr === "string";
  if (hasFunc === hasXdr) return { error: "send either {func, auth} or {xdr}, not both" };
  return { params: hasFunc ? { func: b.func, auth: b.auth } : { xdr: b.xdr } };
}

export async function handleSend(
  request: Request,
  env: SendEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  if (request.method === "GET") {
    return json(200, { ok: true, service: "purse-relayer-proxy", configured: Boolean(env.CHANNELS_API_KEY) });
  }
  if (request.method !== "POST") return json(405, { success: false, error: "method not allowed" });

  const apiKey = (env.CHANNELS_API_KEY ?? "").trim();
  if (!apiKey) return json(503, { success: false, error: "relayer not configured" });

  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return json(400, { success: false, error: "invalid JSON body" });
  }
  const built = buildRelayerParams(body);
  if ("error" in built) return json(400, { success: false, error: built.error });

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
        console.warn(`[send] upstream status ${upstream.status}, retrying`);
        continue;
      }
      if (upstream.status >= 400) console.warn(`[send] upstream status ${upstream.status} (attempt ${attempt})`);
      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: { "content-type": upstream.headers.get("content-type") ?? "application/json", "cache-control": "no-store" },
      });
    } catch (e) {
      console.warn(`[send] upstream fetch failed (attempt ${attempt}): ${e instanceof Error ? e.name : "error"}`);
      if (attempt === 2) return json(502, { success: false, error: "upstream fetch failed" });
    }
  }
  return json(502, { success: false, error: `upstream status ${lastStatus}` });
}
