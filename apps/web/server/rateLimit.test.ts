import { describe, expect, it } from "vitest";
import { clientIp, createRateLimiter } from "./rateLimit";

describe("rate limiter", () => {
  it("allows `limit` requests per window then rejects with retryAfterSec", () => {
    let t = 1_000_000;
    const rl = createRateLimiter({ limit: 3, windowMs: 60_000, now: () => t });
    expect(rl.check("a").ok).toBe(true);
    t += 1000;
    expect(rl.check("a").ok).toBe(true);
    t += 1000;
    const third = rl.check("a");
    expect(third.ok).toBe(true);
    expect(third.remaining).toBe(0);
    t += 1000;
    const blocked = rl.check("a");
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBe(57); // oldest hit leaves the window in 57 s
  });

  it("rejected calls are not counted, and the window slides", () => {
    let t = 0;
    const rl = createRateLimiter({ limit: 2, windowMs: 10_000, now: () => t });
    rl.check("a"); t += 5_000; rl.check("a");
    for (let i = 0; i < 20; i++) expect(rl.check("a").ok).toBe(false);
    t = 10_001; // first hit expired
    expect(rl.check("a").ok).toBe(true);
    expect(rl.check("a").ok).toBe(false);
  });

  it("keeps keys independent and prunes expired keys", () => {
    let t = 0;
    const rl = createRateLimiter({ limit: 1, windowMs: 1000, now: () => t, maxKeys: 2 });
    expect(rl.check("a").ok).toBe(true);
    expect(rl.check("b").ok).toBe(true);
    expect(rl.check("a").ok).toBe(false);
    t = 5000;
    expect(rl.check("c").ok).toBe(true);
    expect(rl.size()).toBe(1); // a and b were pruned
  });

  it("retryAfterSec is at least 1", () => {
    let t = 0;
    const rl = createRateLimiter({ limit: 1, windowMs: 1000, now: () => t });
    rl.check("a"); t = 999;
    expect(rl.check("a").retryAfterSec).toBe(1);
  });
});

describe("client ip", () => {
  it("prefers the first x-forwarded-for hop, then x-real-ip, then the socket", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }), "9.9.9.9")).toBe("1.2.3.4");
    expect(clientIp(new Headers({ "x-real-ip": "5.6.7.8" }), "9.9.9.9")).toBe("5.6.7.8");
    expect(clientIp(new Headers(), "9.9.9.9")).toBe("9.9.9.9");
    expect(clientIp(new Headers(), null)).toBe("unknown");
  });
});
