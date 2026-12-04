// Draws the original Mechanicus graphics (multicolour bitmap / text screens + hardware sprites)
// into a 384x272 RGBA frame, line by line, from the game's memory and display registers.
//
// The table logic changes display registers in raster handlers (e.g. the lower-border message
// sprites come from another video bank than the playfield), so every frame carries a list of
// `DisplayBand`s — register snapshots with the raster line from which they apply.

import type { DisplayBand } from '../logic/hardware';

export const SCREEN_W = 384;
export const SCREEN_H = 272;
/** First rendered raster line (PAL visible area 272 lines). */
const FIRST_LINE = 19;
const LAST_LINE = FIRST_LINE + SCREEN_H;
/** PAL C64 frame rate: 985248 Hz / (312 * 63) — the original game logic runs once per frame. */
export const PAL_FPS = 985248 / (312 * 63);

/** Pepto PAL palette (default), Colodore and VICE. Values are 0xRRGGBB. */
export const PALETTES = {
  pepto: [
    0x000000, 0xffffff, 0x68372b, 0x70a4b2, 0x6f3d86, 0x588d43, 0x352879, 0xb8c76f,
    0x6f4f25, 0x433900, 0x9a6759, 0x444444, 0x6c6c6c, 0x9ad284, 0x6c5eb5, 0x959595,
  ],
  colodore: [
    0x000000, 0xffffff, 0x813338, 0x75cec8, 0x8e3c97, 0x56ac4d, 0x2e2c9b, 0xedf171,
    0x8e5029, 0x553800, 0xc46c71, 0x4a4a4a, 0x7b7b7b, 0xa9ff9f, 0x706deb, 0xb2b2b2,
  ],
  vice: [
    0x000000, 0xffffff, 0x880000, 0xaaffee, 0xcc44cc, 0x00cc55, 0x0000aa, 0xeeee77,
    0xdd8855, 0x664400, 0xff7777, 0x333333, 0x777777, 0xaaff66, 0x0088ff, 0xbbbbbb,
  ],
} as const;
export type PaletteName = keyof typeof PALETTES;

export function paletteRgba(name: PaletteName): Uint32Array {
  const src = PALETTES[name] ?? PALETTES.pepto;
  const out = new Uint32Array(16);
  for (let i = 0; i < 16; i++) {
    const c = src[i];
    // RGBA bytes in memory order (little-endian Uint32 => 0xAABBGGRR).
    out[i] = (0xff000000 | ((c & 0xff) << 16) | (c & 0xff00) | ((c >> 16) & 0xff)) >>> 0;
  }
  return out;
}

export interface SpriteOffset {
  /** Sub-frame horizontal displacement of a sprite, in pixels. */
  dx: number;
}

export class ScreenRenderer {
  readonly frame = new Uint32Array(SCREEN_W * SCREEN_H);
  private palette = paletteRgba('pepto');
  private readonly lineCol = new Uint32Array(SCREEN_W);
  private readonly fg = new Uint8Array(SCREEN_W);
  private readonly occ = new Int8Array(SCREEN_W);
  private readonly sprCol = new Uint32Array(SCREEN_W);
  private readonly sprPri = new Uint8Array(SCREEN_W);
  /** Sprite DMA state per sprite: current row (0..20) or -1 when idle; Y-expansion toggle. */
  private readonly sprRow = new Int8Array(8);
  private readonly sprExp = new Uint8Array(8);
  /** Sub-frame sprite positions extrapolated per band (grown on demand). */
  private extX = new Int16Array(64);
  private extY = new Int16Array(64);

  setPalette(name: PaletteName): void {
    this.palette = paletteRgba(name);
  }

  /**
   * @param mem      64 KB game memory
   * @param colorRam colour RAM ($d800-$dbff)
   * @param bands    display state per raster band; bands[0] applies from the top of the frame
   * @param offsets  optional per-sprite sub-frame displacement (motion interpolation)
   */
  render(
    mem: Uint8Array, colorRam: Uint8Array, bands: readonly DisplayBand[], offsets?: readonly (SpriteOffset | null)[],
    interp?: { alpha: number; prev: readonly DisplayBand[]; prev2: readonly DisplayBand[] },
  ): void {
    const ext = this.prepareInterp(bands, interp);
    let bi = 0;
    let vcBase = 0, rc = 0, display = 0, vBorder = 1;
    const sprRow = this.sprRow, sprExp = this.sprExp;
    sprRow.fill(-1);
    for (let L = 0; L < LAST_LINE; L++) {
      while (bi + 1 < bands.length && bands[bi + 1].line <= L) bi++;
      const b = bands[bi];
      const v = b.vic;
      const d011 = v[0x11];
      const den = d011 & 0x10;
      // Video matrix counters: a bad line (re)starts display state with RC=0; after RC=7 the
      // VIC goes idle unless another bad line follows (relevant when YSCROLL changes late).
      if (L === 0) { vcBase = 0; display = 0; }
      const bad = den && L >= 0x30 && L <= 0xf7 && (L & 7) === (d011 & 7);
      if (bad) { rc = 0; display = 1; }
      const vc = vcBase, prc = rc, disp = display;
      if (display) {
        if (rc === 7) { vcBase = (vc + 40) & 0x3ff; if (!bad) display = 0; }
        if (display) rc = (rc + 1) & 7;
      }
      const rsel = d011 & 8;
      const top = rsel ? 0x33 : 0x37, bot = rsel ? 0xfb : 0xf7;
      // Vertical border flip-flop (opening the lower border needs RSEL switched before `bot`).
      if (L === bot) vBorder = 1;
      else if (L === top && den) vBorder = 0;
      // Sprite DMA: a sprite starts on the line after its Y position matches the raster line
      // and then shows 21 rows whatever happens to the Y register meanwhile (as on the VIC-II;
      // the highscore starfield reuses two sprites every 21 lines this way).
      for (let s = 0; s < 8; s++) {
        if (!((v[0x15] >> s) & 1)) { sprRow[s] = -1; continue; }
        const ey = ext ? ext[bi * 8 + s] : v[1 + s * 2];
        if (sprRow[s] < 0 && ey === ((L - 1) & 0xff)) { sprRow[s] = 0; sprExp[s] = 0; }
      }
      if (L >= FIRST_LINE) this.renderLine(mem, colorRam, b, bi, L - FIRST_LINE, vc, prc, disp, !vBorder, offsets, ext);
      for (let s = 0; s < 8; s++) {
        if (sprRow[s] < 0) continue;
        if ((v[0x17] >> s) & 1) { sprExp[s] ^= 1; if (sprExp[s]) continue; }
        if (++sprRow[s] >= 21) sprRow[s] = -1;
      }
    }
  }

  private renderLine(
    mem: Uint8Array, colorRam: Uint8Array, b: DisplayBand, bi: number, y: number,
    vc: number, rc: number, display: number, inY: boolean, offsets?: readonly (SpriteOffset | null)[],
    ext?: Int16Array | null,
  ): void {
    const v = b.vic;
    const pal = this.palette;
    const W = SCREEN_W;
    const out = this.frame;
    const row = y * W;
    const border = pal[v[0x20] & 15];
    const d011 = v[0x11], d016 = v[0x16], d018 = v[0x18];
    const csel = d016 & 8;
    const bankBase = b.bank * 0x4000;
    const vicRead = (addr: number): number => {
      const a = bankBase + (addr & 0x3fff);
      // Character ROM shadow in banks 0/2 — not used by the game screens.
      if ((b.bank === 0 || b.bank === 2) && (a & 0x7000) === 0x1000) return 0;
      return mem[a];
    };
    const lineCol = this.lineCol;
    const fg = this.fg;
    lineCol.fill(border);
    fg.fill(0);
    if (!inY) {
      out.fill(border, row, row + W);
      return;
    }
    const xs = d016 & 7;
    const ecm = d011 & 0x40, bmm = d011 & 0x20, mcm = d016 & 0x10;
    const scr = ((d018 >> 4) & 15) * 0x400;
    const chr = ((d018 >> 1) & 7) * 0x800;
    const bmp = ((d018 >> 3) & 1) * 0x2000;
    const b0i = v[0x21] & 15;
    const b0 = pal[b0i];
    const invalid = ecm && (bmm || mcm);
    const black = pal[0];
    const idleByte = vicRead(ecm ? 0x39ff : 0x3fff);
    for (let x = 0; x < 320; x++) {
      const cx = 32 + x + xs;
      if (cx >= 32 + 320 + 8) break;
      if (!display) {
        const ib = 7 - (x & 7);
        const on = (idleByte >> (mcm ? ib & 6 : ib)) & (mcm ? 3 : 1);
        lineCol[cx] = on || bmm || invalid ? black : b0;
        fg[cx] = mcm ? (on >= 2 ? 1 : 0) : on;
        continue;
      }
      const col = x >> 3;
      const bit = 7 - (x & 7);
      const ci = (vc + col) & 0x3ff;
      const sc = vicRead(scr + ci);
      const cr = colorRam[ci] & 15;
      let c: number;
      let isFg: number;
      if (bmm) {
        const byte = vicRead(bmp + ci * 8 + rc);
        if (mcm) {
          const bits = (byte >> (bit & 6)) & 3;
          c = bits === 0 ? b0i : bits === 1 ? sc >> 4 : bits === 2 ? sc & 15 : cr;
          isFg = bits >= 2 ? 1 : 0;
        } else {
          const on = (byte >> bit) & 1;
          c = on ? sc >> 4 : sc & 15;
          isFg = on;
        }
      } else {
        const ch = ecm ? sc & 0x3f : sc;
        const byte = vicRead(chr + ch * 8 + rc);
        if (mcm && (cr & 8)) {
          const bits = (byte >> (bit & 6)) & 3;
          c = bits === 0 ? b0i : bits === 1 ? v[0x22] & 15 : bits === 2 ? v[0x23] & 15 : cr & 7;
          isFg = bits >= 2 ? 1 : 0;
        } else {
          const on = (byte >> bit) & 1;
          const bg = ecm ? v[0x21 + (sc >> 6)] & 15 : b0i;
          c = on ? cr : bg;
          isFg = on;
        }
      }
      lineCol[cx] = invalid ? black : pal[c];
      fg[cx] = isFg;
    }
    for (let cx = 32; cx < 32 + xs; cx++) {
      lineCol[cx] = b0; fg[cx] = 0;
    }
    this.drawSprites(b, bi, vicRead, fg, offsets, ext);
    const left = csel ? 32 : 39, right = csel ? 352 : 343;
    for (let cx = 0; cx < W; cx++) out[row + cx] = (cx < left || cx >= right) ? border : lineCol[cx];
  }

  /**
   * Extrapolates each band's sprite registers to the display moment (no lag: the picture shows
   * where the objects are between two 50 Hz steps). A band is extrapolated only while its
   * per-frame velocity is unchanged (a bounce makes it unstable -> the crisp current position),
   * so fast objects never poke through walls and multiplexed bands (starfield) glide smoothly.
   * Returns the Int16Array of per-band Y positions, or null when there is nothing to interpolate.
   */
  private prepareInterp(
    bands: readonly DisplayBand[],
    interp?: { alpha: number; prev: readonly DisplayBand[]; prev2: readonly DisplayBand[] },
  ): Int16Array | null {
    if (!interp || interp.alpha <= 0 || bands.length === 0) return null;
    // Bands come from fixed raster handlers, so the structure is identical frame to frame and
    // band i is the same handler output as band i of the earlier frames. On a structure change
    // (mode switch) skip the interpolation for this frame — stepping once is harmless.
    if (interp.prev.length !== bands.length || interp.prev2.length !== bands.length) return null;
    const n = bands.length * 8;
    if (this.extX.length < n) {
      this.extX = new Int16Array(n);
      this.extY = new Int16Array(n);
    }
    const a = interp.alpha;
    for (let bi = 0; bi < bands.length; bi++) {
      const v = bands[bi].vic;
      const pv = interp.prev[bi].vic;
      const pv2 = interp.prev2[bi].vic;
      for (let s = 0; s < 8; s++) {
        const cx = v[s * 2] | (((v[0x10] >> s) & 1) << 8), cy = v[1 + s * 2];
        const px = pv[s * 2] | (((pv[0x10] >> s) & 1) << 8), py = pv[1 + s * 2];
        const qx = pv2[s * 2] | (((pv2[0x10] >> s) & 1) << 8), qy = pv2[1 + s * 2];
        const vx = cx - px, vy = cy - py;
        const d0x = px - qx, d0y = py - qy;
        let ex = cx, ey = cy;
        // Extrapolate while the per-frame displacement is stable (<=1 px/frame of change).
        // A bounce or the plunger launch flips the displacement direction in one step — that is
        // the NEW stable velocity, so treat it as such immediately: holding the sprite still
        // for a frame after every velocity change made the fast ball visibly skip frames.
        const fresh = (d0x === 0 && vx !== 0) || (d0y === 0 && vy !== 0) ||
          (vx * d0x < 0) || (vy * d0y < 0);
        if ((fresh || (Math.abs(vx - d0x) <= 1 && Math.abs(vy - d0y) <= 1)) && (vx !== 0 || vy !== 0)) {
          ex = Math.round(cx + vx * a);
          ey = cy + Math.round(vy * a);
          if (ex < 0 || ex > 511) ex = cx;
          if (ey < 0 || ey > 255) ey = cy;
        }
        this.extX[bi * 8 + s] = ex;
        this.extY[bi * 8 + s] = ey;
      }
    }
    return this.extY.subarray(0, n);
  }

  private drawSprites(
    b: DisplayBand, bi: number, vicRead: (addr: number) => number, fg: Uint8Array,
    offsets?: readonly (SpriteOffset | null)[], ext?: Int16Array | null,
  ): void {
    const v = b.vic;
    const pal = this.palette;
    const W = SCREEN_W;
    const lineCol = this.lineCol;

    // Sprites: the lowest-numbered sprite wins a pixel; its priority bit decides whether the
    // background foreground (bitmap colours 2/3, text '1' bits) covers it.
    const sprOn = v[0x15];
    if (sprOn) {
      const occ = this.occ;
      const sprCol = this.sprCol;
      const sprPri = this.sprPri;
      occ.fill(-1);
      for (let s = 0; s < 8; s++) {
        if (!(sprOn & (1 << s))) continue;
        const off = offsets?.[s];
        const dy = this.sprRow[s];
        if (dy < 0) continue;
        const rawX = ext ? this.extX[bi * 8 + s] : (v[s * 2] | (((v[0x10] >> s) & 1) << 8));
        const sx = Math.round(rawX + (off ? off.dx : 0));
        const xexp = (v[0x1d] >> s) & 1;
        const mc = (v[0x1c] >> s) & 1;
        const ptr = b.ptrs[s] * 64;
        const d = (vicRead(ptr + dy * 3) << 16) | (vicRead(ptr + dy * 3 + 1) << 8) | vicRead(ptr + dy * 3 + 2);
        if (!d) continue;
        const pri = (v[0x1b] >> s) & 1;
        for (let i = 0; i < 24; i++) {
          let colIdx = -1;
          if (mc) {
            const bb = (d >> (22 - (i & ~1))) & 3;
            if (bb) colIdx = bb === 1 ? v[0x25] : bb === 2 ? v[0x27 + s] : v[0x26];
          } else if ((d >> (23 - i)) & 1) colIdx = v[0x27 + s];
          if (colIdx < 0) continue;
          for (let e = 0; e <= xexp; e++) {
            let cx = sx + 8 + i * (1 + xexp) + e;
            if (cx >= 504) cx -= 504;
            if (cx < 0 || cx >= W || occ[cx] >= 0) continue;
            occ[cx] = s;
            sprCol[cx] = pal[colIdx & 15];
            sprPri[cx] = pri;
          }
        }
      }
      for (let cx = 0; cx < W; cx++) {
        if (occ[cx] < 0 || (sprPri[cx] && fg[cx])) continue;
        lineCol[cx] = sprCol[cx];
      }
    }
  }
}
