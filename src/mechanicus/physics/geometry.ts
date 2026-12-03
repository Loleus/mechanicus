// Table geometry for the Matter.js ball simulation.
//
// Two sources, both read straight from the original data:
//   1. the $7200/$7300 edge-row tables — for every screen row a list of (X, byte)
//      pairs; every pair is a solid pixel whose byte selects the collision kind
//      (< $20 = plain bounce, >= $20 = drop-target bookkeeping).  We build a solid
//      mask + a per-pixel kind/surface table from them.
//   2. the flipper state tables — located by their `dd lo hi` instruction signature
//      in the $3c00..$3f80 range, grouped into quads (one per flipper) with 5
//      states each (s = 0..4, rest .. full).
//
// The gate/kicker zones (kinds 2..5) are NOT rectangles here — the original
// functions ($38ff, $385e, $38ad, $3811) already contain the exact ball-in-zone
// test (including the table lookup), so matterWorld simply runs them per frame.

import type { MechanicusEngine } from '../logic/mechanicusEngine';

export const MASK_W = 256;
export const MASK_H = 256;

/** One flipper state rectangle, [x0, y0, x1, y1) in screen pixels. */
export type Rect = readonly [number, number, number, number];

export interface FlipperStates {
  /** Left flipper: 5 states, index 0 = rest. */
  a: Rect[];
  /** Right flipper: 5 states, index 0 = rest. */
  b: Rect[];
}

export interface TableGeometry {
  /** 1 = solid pixel (wall / bumper / …). */
  mask: Uint8Array;
  /** Per-pixel $7200 byte (0 = no surface). */
  surface: Uint8Array;
  /** 0 = none, 1 = plain surface, 2..5 = zone kind. */
  kind: Uint8Array;
  flippers: FlipperStates;
}

/** Edge-row pointer table: row y -> address of its (X, byte) pair list. */
function rowPtr(m: Uint8Array, y: number): number {
  return (((m[0x7300 + y] + 0x54) & 0xff) << 8) | m[0x7200 + y];
}

function readFlippers(engine: MechanicusEngine): FlipperStates {
  const m = engine.mem.m;
  const hits: Array<{ lo: number; hi: number }> = [];
  for (let p = 0x3c00; p < 0x3f80; p++) {
    if (m[p] !== 0xdd) continue;
    const lo = m[p + 1];
    const hi = m[p + 2];
    if (hi !== 0x3e && hi !== 0x3d) continue;
    if (hits.some((q) => Math.abs(q.lo - lo) <= 8 && Math.abs(q.hi - hi) <= 8)) continue;
    hits.push({ lo, hi });
  }
  const quads: Array<Array<{ lo: number; hi: number }>> = [];
  for (const h of hits) {
    const near = quads.find(
      (q) => q.some((s) => Math.abs(s.hi - h.hi) <= 4) && q.some((s) => Math.abs(s.lo - h.lo) <= 8),
    );
    if (near) near.push(h);
    else quads.push([h]);
  }
  if (quads.length < 2) {
    if (!quads.length) return { a: [], b: [] };
    quads.push(quads[0]); // degenerate input — reuse for both so indexing stays safe
  }
  const make = (q: Array<{ lo: number; hi: number }>): Rect[] => {
    const s = q.slice(0, 5);
    return s.map((t) => [m[t.lo], m[t.hi], m[t.lo + 1], m[t.hi + 1]] as Rect);
  };
  return { a: make(quads[0]), b: make(quads[1]) };
}

/** Builds the solid mask + kind/surface tables from the $7200 edge rows. */
export function extractTableGeometry(engine: MechanicusEngine): TableGeometry {
  const m = engine.mem.m;
  const mask = new Uint8Array(MASK_W * MASK_H);
  const surface = new Uint8Array(MASK_W * MASK_H);
  const kind = new Uint8Array(MASK_W * MASK_H);
  for (let y = 0; y < MASK_H; y++) {
    const ptr = rowPtr(m, y);
    for (let i = 0; i < 128; i++) {
      const X = m[ptr + i * 2];
      if (X === 255) break;
      const byte = m[ptr + i * 2 + 1];
      if (X >= MASK_W) continue;
      const idx = y * MASK_W + X;
      mask[idx] = 1;
      surface[idx] = byte;
      kind[idx] = byte >= 0x20 ? 1 : 1; // kinds 2..5 are handled by their functions, not pixels
    }
  }
  return { mask, surface, kind, flippers: readFlippers(engine) };
}
