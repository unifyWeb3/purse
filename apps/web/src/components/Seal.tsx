import { useEffect, useMemo, useRef } from "react";
import type { Run } from "@purse/client";
import { bandPoint, sealBands, sealBytes } from "../lib/seal";

/** Inks that run into each other, as when a banknote press has several in one fountain. No red: that means altered. */
const INKS = ["#0b5f4e", "#1f7f5c", "#7f8a2c", "#b98a16"];
const ALTERED = ["#a3151c", "#a3151c"];
const STEPS = 480;
const DRAW_MS = 800;

interface Props {
  run: Pick<Run, "id" | "organizer" | "name" | "entries" | "receipts">;
  size: number;
  altered?: boolean;
  /** Line thickness in CSS pixels. */
  line?: number;
  /** Draw the lines one after another instead of all at once. */
  draw?: boolean;
  className?: string;
}

/**
 * The receipt's seal: a drawing computed from what was paid, so another payment gives another drawing.
 * It is a picture of a fingerprint, not a check; the checks are in verifyReceipt.
 */
export function Seal({ run, size, altered = false, line = 0.6, draw = false, className }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bytes = useMemo(() => sealBytes(run), [run]);
  useEffect(() => {
    const el = canvas.current;
    const c = el?.getContext("2d");
    if (!el || !c) return;
    el.width = el.height = Math.round(size * Math.max(2, window.devicePixelRatio || 1)); // sharp in print too
    const angle = (bytes[28] / 256) * Math.PI * 2;
    const inks = altered ? ALTERED : INKS;
    const ink = c.createLinearGradient(-Math.cos(angle), -Math.sin(angle), Math.cos(angle), Math.sin(angle));
    inks.forEach((colour, i) => ink.addColorStop(i / (inks.length - 1), colour));
    const half = el.width / 2;
    c.setTransform(half * 0.985, 0, 0, half * 0.985, half, half);
    c.lineWidth = (line * 2) / size;
    c.strokeStyle = ink;
    const strands = sealBands(bytes).flatMap((band) => Array.from({ length: band.strands }, (_, k) => [band, k] as const));
    const trace = (from: number, to: number) => {
      c.beginPath();
      for (const [band, k] of strands) {
        c.moveTo(...bandPoint(band, k, from / STEPS));
        for (let s = from + 1; s <= to; s++) c.lineTo(...bandPoint(band, k, s / STEPS));
      }
      c.stroke();
    };
    if (!draw || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      trace(0, STEPS);
      return;
    }
    let done = 0;
    let frame = 0;
    let start: number | undefined;
    const next = (now: number) => {
      start ??= now;
      const x = Math.min(1, (now - start) / DRAW_MS);
      const to = Math.round(STEPS * (1 - (1 - x) ** 3));
      if (to > done) trace(done, to);
      done = to;
      if (x < 1) frame = requestAnimationFrame(next);
    };
    frame = requestAnimationFrame(next);
    return () => cancelAnimationFrame(frame);
  }, [bytes, size, altered, line, draw]);
  return <canvas ref={canvas} className={`seal${className ? ` ${className}` : ""}`} style={{ width: size, height: size }} aria-hidden="true" />;
}
