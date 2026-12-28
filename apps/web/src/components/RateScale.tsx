import { apartBps } from "../lib/market";

const W = 600;

/**
 * Where a rate sits against the market: the shaded part is 2% each way, the same limit the contract
 * uses between its two prices. The numbers beside it say the same thing, so it is left out for screen readers.
 */
export function RateScale({ used, market }: { used: bigint; market: bigint }) {
  const off = Number(apartBps(used, market));
  const half = Math.max(400, Math.abs(off) * 1.3);
  const x = (bps: number) => W / 2 + (bps / half) * (W / 2 - 24);
  const at = x(off); // never within 80 of an edge, so its label always fits
  return (
    <svg className="rate-scale" viewBox={`0 0 ${W} 104`} aria-hidden="true">
      <rect x={x(-200)} y="38" width={x(200) - x(-200)} height="28" className="band" />
      <line x1="0" x2={W} y1="52" y2="52" className="axis" />
      <line x1={x(0)} x2={x(0)} y1="30" y2="74" className="market" />
      <text x={x(0)} y="20" textAnchor="middle">Market</text>
      <path d={`M${at} 44l8 8-8 8-8-8z`} className="used" />
      <text x={at} y="96" textAnchor="middle" className="strong">Your rate</text>
    </svg>
  );
}
