/** "15 min", "6 h", "45 s" — limit durations in the wording the product shows. */
export function limitDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return "unavailable";
  if (seconds % 3600 === 0) return `${seconds / 3600} h`;
  if (seconds % 60 === 0) return `${seconds / 60} min`;
  return `${seconds} s`;
}

/** 200 bps -> "2%", 25 bps -> "0.25%", 150 -> "1.5%". */
export function limitPercent(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps) || bps < 0) return "unavailable";
  const whole = Math.trunc(bps / 100);
  const frac = String(Math.trunc(bps) % 100).padStart(2, "0").replace(/0+$/, "");
  return `${whole}${frac ? `.${frac}` : ""}%`;
}

/** "15 min / 6 h / 2%" — Reflector age, RedStone age, divergence. */
export function limitsText(limits: { reflectorMaxAge: number; redstoneMaxAge: number; maxDivergenceBps: number }): string {
  return `${limitDuration(limits.reflectorMaxAge)} / ${limitDuration(limits.redstoneMaxAge)} / ${limitPercent(limits.maxDivergenceBps)}`;
}
