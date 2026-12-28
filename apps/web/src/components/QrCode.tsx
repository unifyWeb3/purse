import { useMemo } from "react";
import { encode } from "uqr";

/** A QR code drawn here, so nothing in it leaves the page. White all round it, as scanners need. */
export function QrCode({ text, label, size = 176 }: { text: string; label: string; size?: number }) {
  const { path, side } = useMemo(() => {
    const { data, size: side } = encode(text, { ecc: "M", border: 4 });
    const path = data.map((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("");
    return { path, side };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${side} ${side}`} width={size} height={size} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={side} height={side} fill="#fff" />
      <path d={path} fill="#10231d" />
    </svg>
  );
}
