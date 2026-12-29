import { hexToBytes } from "@purse/client/encoding";
import { useId, useMemo } from "react";

/**
 * A sealed score, drawn the way banks print the inside of an envelope: lines that hide what is
 * under them. Every line comes from the 64 bytes the contract keeps, so two seals never look alike,
 * and there is nothing in the picture that isn't on the chain.
 */
const W = 148;
const H = 44;
const LINES = 12;

export function sealLines(hex: string): string[] {
  const b = hexToBytes(hex);
  const at = (i: number) => b[i % b.length] / 255;
  return Array.from({ length: LINES }, (_, l) => {
    const middle = ((l + 0.5) * H) / LINES;
    const [a1, f1, p1, a2, p2] = [0, 1, 2, 3, 4].map((k) => at(l * 5 + k));
    const points: string[] = [];
    for (let x = 0; x <= W; x += 4) {
      const y = middle + (2 + 4 * a1) * Math.sin((x / W) * Math.PI * (3 + 5 * f1) + p1 * 6.283) + (1 + 3 * a2) * Math.sin((x / W) * Math.PI * 14 + p2 * 6.283);
      points.push(`${x} ${y.toFixed(1)}`);
    }
    return `M${points.join("L")}`;
  });
}

export function SealedInk({ hex, label }: { hex: string; label: string }) {
  const id = useId();
  const lines = useMemo(() => sealLines(hex), [hex]);
  return (
    <svg className="sealed-ink" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label}>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
          <stop offset="0" stopColor="#0b5f4e" /><stop offset=".35" stopColor="#1f7f5c" /><stop offset=".68" stopColor="#7f8a2c" /><stop offset="1" stopColor="#b98a16" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${id})`} strokeWidth="1.15">{lines.map((d, i) => <path key={i} d={d} pathLength={1} style={{ animationDelay: `${i * 35}ms` }} />)}</g>
    </svg>
  );
}
