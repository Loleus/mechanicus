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

/**
 * Flipper hit-boxes are six parallel 5-byte tables (states 0..4), anchored at
 * the `cmp $3e2c,x` address the `dd` signature finds:
 *   +0  y_min, +5  y_max          (shared by both flippers)
 *   +10 x_min A, +15 x_max A      (left  — indexed by $5f)
 *   +20 x_min B, +25 x_max B      (right — indexed by $60)
 * The old reader treated `lo`/`hi` as two zero-page addresses and produced
 * [0,0,0,0] — collision then sat in the top-left corner, far from the art.
 */
function readFlippers(engine: MechanicusEngine): FlipperStates {
  const m = engine.mem.m;
  // Collect every `cmp abs,x` whose abs lives in the $3c00-$3eff data page
  // (the flipper hit-box tables). Each table set is six parallel 5-byte
  // arrays at base+0/+5/+10/+15/+20/+25 — table1 anchors at $3e2c, table2
  // at $3c0c, table3 at $3d72.
  const targets = new Set<number>();
  for (let p = 0x2800; p < 0x4000; p++) {
    if (m[p] !== 0xdd) continue;
    const hi = m[p + 2];
    if (hi < 0x3c || hi > 0x3e) continue;
    targets.add((hi << 8) | m[p + 1]);
  }
  let base = 0;
  for (const t of targets) {
    if (!(targets.has(t + 5) && targets.has(t + 10) && targets.has(t + 15))) continue;
    const y0 = m[t];
    const y1 = m[t + 5];
    const ax1 = m[t + 15];
    const ax0 = m[t + 10];
    // Plausible flipper box: y band in the lower playfield, x span positive.
    if (y1 > y0 && y0 >= 40 && y1 <= 230 && ax1 > ax0 && ax0 < 250) {
      base = t;
      break;
    }
  }
  if (!base) return { a: [], b: [] };
  const rect = (x0: number, y0: number, x1: number, y1: number): Rect =>
    [x0, y0, x1, y1] as Rect;
  const a: Rect[] = [];
  const b: Rect[] = [];
  for (let s = 0; s < 5; s++) {
    const y0 = m[base + s];
    const y1 = m[base + 5 + s];
    const ax0 = m[base + 10 + s];
    const ax1 = m[base + 15 + s];
    const bx0 = m[base + 20 + s];
    const bx1 = m[base + 25 + s];
    if (ax1 > ax0 && y1 > y0) a.push(rect(ax0, y0, ax1, y1));
    if (bx1 > bx0 && y1 > y0) b.push(rect(bx0, y0, bx1, y1));
  }
  return { a, b };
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
