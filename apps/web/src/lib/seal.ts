import { hash } from "@stellar/stellar-sdk";
import type { Entry, Run } from "@purse/client";

/**
 * What the seal is drawn from: everything a payment fixes for good, and nothing else. A later claim doesn't
 * change it, and neither does a winner who hasn't been paid. Once receipts are public with their seals, this
 * text must never change, or every old receipt gets a new drawing.
 */
type Sealed = Pick<Run, "id" | "organizer" | "name" | "entries" | "receipts">;

function destinationText(d: Entry["destination"]): string {
  return d.kind === "claim" ? `claim ${d.pubkeyHex}` : d.kind === "muxed" ? `muxed ${d.address} ${d.id}` : `wallet ${d.address}`;
}

/** The payments of a run as text, every figure as the contract stored it. */
export function sealText(run: Sealed): string {
  const lines = ["purse seal 1", `run ${run.id}`, `by ${run.organizer}`, `name ${run.name}`];
  for (const { rate: r, payouts, paidStroops, paidUsdCents } of run.receipts) {
    lines.push(`rate ${[r.reflector, r.reflectorPrice, r.reflectorTs, r.redstone, r.redstonePrice, r.redstoneTs, r.medianPrice, r.observedAt].join(" ")}`);
    lines.push(`limits ${[r.reflectorMaxAge, r.redstoneMaxAge, r.divergenceBps, r.maxDivergenceBps].join(" ")}`);
    for (const p of payouts) {
      const e = run.entries.find((x) => x.index === p.entryIndex);
      lines.push(`paid ${p.entryIndex} ${p.usdCents} ${p.stroops} ${e ? `${destinationText(e.destination)} until ${e.deadline} ${e.label}` : "missing"}`);
    }
    lines.push(`total ${paidUsdCents} ${paidStroops}`);
  }
  return lines.join("\n");
}

/** SHA-256 of the text above: 32 bytes that all change when any figure does. */
export function sealBytes(run: Sealed): Uint8Array {
  return Uint8Array.from(hash(new TextEncoder().encode(sealText(run)) as never));
}

/**
 * One band of engine-turned line work, the way a banknote rosette is built: strands that weave
 * between an inner and an outer edge, both of which have petals of their own.
 */
export interface Band {
  inner: number;
  outer: number;
  /** Petals of the outer and the inner edge, and how deep they are cut. */
  petals: number;
  innerPetals: number;
  depth: number;
  /** How often one strand swings between the edges in a full turn, and how many strands there are. */
  waves: number;
  strands: number;
  phase: number;
  turn: number;
}

/** Outer edge, inner edge and strands of each band. They overlap, so the crossings make a finer weave. */
const LAYERS = [
  [1, 0.6, 20],
  [0.78, 0.4, 18],
  [0.52, 0.2, 14],
  [0.27, 0.05, 9],
] as const;
const PETALS = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18];

/** The seal's drawing, decided by the bytes alone. Radii run from 0 to 1. */
export function sealBands(bytes: Uint8Array): Band[] {
  return LAYERS.map(([edge, core, strands], i) => {
    const b = bytes.subarray(i * 7, i * 7 + 7);
    const petals = PETALS[b[0] % PETALS.length];
    const depth = (edge - core) * (0.1 + 0.13 * (b[2] / 255));
    return {
      outer: edge - depth,
      inner: core,
      petals,
      innerPetals: 5 + (b[1] % 8),
      depth,
      waves: petals * (1 + (b[3] % 2)) + [-3, -2, -1, 1, 2, 3, 4, 5][(b[3] >> 1) % 8],
      strands: strands + (b[4] % 5),
      phase: (b[5] / 256) * Math.PI * 2,
      turn: (b[6] / 256) * Math.PI * 2,
    };
  });
}

/** Point `t` (0 to 1 around) on strand `k` of a band. */
export function bandPoint(b: Band, k: number, t: number): [number, number] {
  const a = t * Math.PI * 2;
  const outer = b.outer + b.depth * Math.cos(b.petals * a + b.phase);
  const inner = b.inner + b.depth * 0.45 * (1 + Math.cos(b.innerPetals * a - b.phase));
  const swing = (1 + Math.cos(b.waves * a + (k / b.strands) * Math.PI * 2)) / 2;
  const r = inner + (outer - inner) * swing;
  return [r * Math.cos(a + b.turn), r * Math.sin(a + b.turn)];
}
