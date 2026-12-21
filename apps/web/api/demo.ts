import { handleDemo, DEMO_RATE_LIMIT } from "../server/demo";
import { createRateLimiter } from "../server/rateLimit";

// Per warm instance only; see server/rateLimit.ts.
const limiter = createRateLimiter(DEMO_RATE_LIMIT);

export default {
  async fetch(request: Request): Promise<Response> {
    return handleDemo(request, {
      env: { DEMO_ORGANIZER_SECRET: process.env.DEMO_ORGANIZER_SECRET },
      limiter,
    });
  },
};
