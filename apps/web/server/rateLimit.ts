export interface RateLimitResult {
  ok: boolean;
  /** Seconds until the oldest counted request leaves the window (0 when ok). */
  retryAfterSec: number;
  remaining: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
  /** Number of keys currently tracked (for tests / pruning checks). */
  size(): number;
}

/**
 * Sliding-window, in-memory per-key limiter. Counts every call to `check`
 * that is allowed; rejected calls are not counted. State lives in process
 * memory, so on serverless hosts it limits per warm instance only — enough to
 * stop a loop hammering the demo key, not a distributed guarantee.
 */
export function createRateLimiter(opts: {
  limit: number;
  windowMs: number;
  now?: () => number;
  maxKeys?: number;
}): RateLimiter {
  const { limit, windowMs } = opts;
  const now = opts.now ?? Date.now;
  const maxKeys = opts.maxKeys ?? 5000;
  const hits = new Map<string, number[]>();

  function prune(t: number): void {
    for (const [key, stamps] of hits) {
      const fresh = stamps.filter((s) => t - s < windowMs);
      if (fresh.length === 0) hits.delete(key);
      else if (fresh.length !== stamps.length) hits.set(key, fresh);
    }
  }

  return {
    check(key: string): RateLimitResult {
      const t = now();
      if (hits.size >= maxKeys) prune(t);
      const stamps = (hits.get(key) ?? []).filter((s) => t - s < windowMs);
      if (stamps.length >= limit) {
        hits.set(key, stamps);
        const retryAfterSec = Math.max(1, Math.ceil((stamps[0] + windowMs - t) / 1000));
        return { ok: false, retryAfterSec, remaining: 0 };
      }
      stamps.push(t);
      hits.set(key, stamps);
      return { ok: true, retryAfterSec: 0, remaining: limit - stamps.length };
    },
    size: () => hits.size,
  };
}

/** First hop of x-forwarded-for, else the socket address, else "unknown". */
export function clientIp(headers: Headers, socketAddress?: string | null): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  return socketAddress && socketAddress.length > 0 ? socketAddress : "unknown";
}
