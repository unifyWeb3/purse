import { describe, expect, it } from "vitest";
import { apartBps, marketAt } from "./market";

const TIME = 1_798_470_171; // 15:02:51
const step = (at: number, trade_count: string, base_volume: string, counter_volume: string) => ({ timestamp: String(at * 1000), trade_count, base_volume, counter_volume });
function horizon(...answers: Array<ReturnType<typeof step>[] | number>) {
  const asked: URL[] = [];
  const fetchImpl = (async (url: string) => {
    const answer = answers[Math.min(asked.length, answers.length - 1)];
    asked.push(new URL(url));
    return typeof answer === "number" ? new Response("", { status: answer }) : Response.json({ _embedded: { records: answer } });
  }) as unknown as typeof fetch;
  return { asked, fetchImpl };
}

describe("what XLM traded for", () => {
  it("is all the dollars divided by all the XLM, from five minutes before to five after", async () => {
    const { asked, fetchImpl } = horizon([step(TIME, "15", "10000.0000000", "1100.0000000"), step(TIME + 60, "10", "30000.0000000", "3340.0000000")]);
    const m = await marketAt(TIME, fetchImpl, []);
    expect(m).toMatchObject({ price: 11_100_000_000_000n, trades: 25, usd: 44_400_000_000n });
    const q = asked[0].searchParams;
    expect([q.get("start_time"), q.get("end_time"), q.get("resolution")]).toEqual(["1798469820000", "1798470480000", "60000"]);
    expect(TIME * 1000 - Number(q.get("start_time"))).toBeGreaterThanOrEqual(300_000);
    expect(Number(q.get("end_time")) - TIME * 1000).toBeGreaterThanOrEqual(300_000);
    expect(m?.steps).toHaveLength(2);
  });

  it("looks at two hours when ten minutes were too quiet, and says nothing when those were too", async () => {
    const busy = [step(TIME, "40", "10000.0000000", "1100.0000000")];
    const one = horizon([step(TIME, "3", "10000.0000000", "1100.0000000")], busy);
    expect((await marketAt(TIME, one.fetchImpl, []))?.trades).toBe(40);
    expect(one.asked[1].searchParams.get("resolution")).toBe("300000");
    // Many trades of a few cents are no market either: one person can make those.
    expect(await marketAt(TIME, horizon([step(TIME, "900", "100.0000000", "11.0000000")]).fetchImpl, [])).toBeNull();
    expect(await marketAt(TIME, horizon([]).fetchImpl, [])).toBeNull();
  });

  it("fails when nobody answers, so that silence is never taken for a quiet market", async () => {
    await expect(marketAt(TIME, horizon(500).fetchImpl, [1])).rejects.toThrow("500");
  });

  it("measures how far a price is from it", () => {
    expect(apartBps(102n, 100n)).toBe(200n);
    expect(apartBps(98n, 100n)).toBe(-200n);
  });
});
