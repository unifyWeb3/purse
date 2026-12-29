import { handleLock, LOCK_RATE_LIMIT } from "../lock";
import { createRateLimiter } from "../rateLimit";

// Per warm instance only; see server/rateLimit.ts.
const limiter = createRateLimiter(LOCK_RATE_LIMIT);

export default {
  async fetch(request: Request): Promise<Response> {
    return handleLock(request, { env: { DEMO_ORGANIZER_SECRET: process.env.DEMO_ORGANIZER_SECRET }, limiter });
  },
};
