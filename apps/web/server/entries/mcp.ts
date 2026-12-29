import { handleLock, LOCK_RATE_LIMIT } from "../lock";
import { handleMcp, mcpWorld, MCP_RATE_LIMIT } from "../mcp";
import { createRateLimiter } from "../rateLimit";

// Per warm instance only; see server/rateLimit.ts.
const limiter = createRateLimiter(MCP_RATE_LIMIT);
const lockLimiter = createRateLimiter(LOCK_RATE_LIMIT);

export default {
  async fetch(request: Request): Promise<Response> {
    // The same checks and limits as for a visitor, counted for the same caller.
    const openLock = (body: string) => handleLock(new Request(new URL("/api/lock", request.url), { method: "POST", headers: lockHeaders(request.headers), body }), { env: { DEMO_ORGANIZER_SECRET: process.env.DEMO_ORGANIZER_SECRET }, limiter: lockLimiter });
    return handleMcp(request, { limiter, world: mcpWorld(new URL(request.url).origin, openLock) });
  },
};

function lockHeaders(from: Headers): Headers {
  const headers = new Headers({ "content-type": "application/json" });
  for (const name of ["x-forwarded-for", "x-real-ip", "x-vercel-forwarded-for", "x-vercel-id"]) {
    const value = from.get(name);
    if (value !== null) headers.set(name, value);
  }
  return headers;
}
