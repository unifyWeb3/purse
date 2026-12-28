import { handleMcp, mcpWorld, MCP_RATE_LIMIT } from "../mcp";
import { createRateLimiter } from "../rateLimit";

// Per warm instance only; see server/rateLimit.ts.
const limiter = createRateLimiter(MCP_RATE_LIMIT);

export default {
  async fetch(request: Request): Promise<Response> {
    return handleMcp(request, { limiter, world: mcpWorld(new URL(request.url).origin) });
  },
};
