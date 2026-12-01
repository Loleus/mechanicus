// Temporal frame blending for presenting the 50.12 Hz PAL emulation on 60/120/144 Hz displays.
//
// Without it, a 60 Hz display shows every emulated frame once and every ~6th one twice, so a
// moving ball visibly stalls and then jumps (judder). With blending, each display refresh shows
// the two most recent emulated frames mixed in proportion to where the refresh falls between
// them. The emulation itself (physics, timing) is untouched; the cost is one frame (~20 ms) of
// display latency and a slight motion blur on fast-moving sprites.

/**
 * Writes `prev` and `cur` (packed 0xAABBGGRR pixels) mixed with weight `t` (0 = prev, 1 = cur)
 * into `out`. Pixels identical in both frames (almost the whole screen) are copied as-is.
 */
export function blendFrames(prev: Uint32Array, cur: Uint32Array, t: number, out: Uint32Array): void {
  const w = Math.round(Math.max(0, Math.min(1, t)) * 256);
  if (w >= 256) { out.set(cur); return; }
  if (w <= 0) { out.set(prev); return; }
  const iw = 256 - w;
  const n = Math.min(prev.length, cur.length, out.length);
  for (let i = 0; i < n; i++) {
    const a = prev[i], b = cur[i];
    if (a === b) { out[i] = a; continue; }
    // Red/blue and green/alpha channel pairs lerped in parallel (8.8 fixed point per channel).
    const rb = ((((a & 0x00ff00ff) * iw + (b & 0x00ff00ff) * w) >>> 8) & 0x00ff00ff) >>> 0;
    const ga = (((((a >>> 8) & 0x00ff00ff) * iw + ((b >>> 8) & 0x00ff00ff) * w)) & 0xff00ff00) >>> 0;
    out[i] = (rb | ga) >>> 0;
  }
}
