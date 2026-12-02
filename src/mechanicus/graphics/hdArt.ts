// Painted artwork of the MODERN HD mode, one picture per screen (same order as HD_THEMES).
//
// Each painting is a new hi-tech illustration of the classic screen (art/hd/paint, aligned to the
// game view by art/hd/align.py). `base` is the classic baseline map the painting was made from
// (tools/build-hd-art.mjs): the painting is shown where the live screen still looks like the
// baseline, everything that changes (ball, flippers, lights, scores, texts) is drawn live on top.

import introArt from '../assets/hd/intro-art.webp';
import menuArt from '../assets/hd/menu-art.webp';
import scoresArt from '../assets/hd/scores-art.webp';
import table1Art from '../assets/hd/table1-art.webp';
import table2Art from '../assets/hd/table2-art.webp';
import table3Art from '../assets/hd/table3-art.webp';
import introBase from '../assets/hd/intro-base.png';
import menuBase from '../assets/hd/menu-base.png';
import scoresBase from '../assets/hd/scores-base.png';
import table1Base from '../assets/hd/table1-base.png';
import table2Base from '../assets/hd/table2-base.png';
import table3Base from '../assets/hd/table3-base.png';
import { HD_ART_LINE_KEYS } from './hdArtData';

/** Part of the 384x272 frame the paintings cover (the trimmed game view). */
export const HD_ART_RECT = { x: 32, y: 32, width: 320, height: 223 } as const;

export interface HdArtEntry {
  name: string;
  art: string;
  base: string;
  /** Part of the 384x272 frame the painting is mapped onto (u_artRect). */
  rect: { x: number; y: number; width: number; height: number };
  /** Raster line -> baseline line, built from the baseline's video-memory line keys. */
  lineOf: ReadonlyMap<number, number>;
  /**
   * Border / idle lines keep their own position (static screens). Off for the intro, whose
   * picture slides in, so lines that are empty now never show the painting of the full picture.
   */
  identity: boolean;
  /** Intro: idle lines ABOVE the picture window keep their own position, so the painting fills
   * the view right up to the top edge (there is no black stripe over the picture).
   */
  topOnly: boolean;
  /** Sprites below this native line stay live (0 = none suppressed, 272 = all suppressed).
   * The menu's logo animation and the highscores/intro starfields are original sprites that
   * the painting replaces; gameplay sprites (tables) are never suppressed.
   */
  spriteMaxY: number;
}

function lineMap(name: string): Map<number, number> {
  const keys = HD_ART_LINE_KEYS[name] ?? [];
  const m = new Map<number, number>();
  keys.forEach((k, y) => {
    if (k >= 0 && !m.has(k)) m.set(k, y);
  });
  return m;
}

const SPRITE_MAX: Record<string, number> = { menu: 110, scores: 272, intro: 272 };

const entry = (name: string, art: string, base: string, identity = true, topOnly = false): HdArtEntry => ({
  name, art, base, rect: rectOf(name), lineOf: lineMap(name), identity, topOnly,
  spriteMaxY: SPRITE_MAX[name] ?? 0,
});

/** The intro's painting covers exactly its raster window (lines 36-227); the others the view. */
function rectOf(name: string): { x: number; y: number; width: number; height: number } {
  if (name !== 'intro') return { ...HD_ART_RECT };
  const keys = HD_ART_LINE_KEYS[name] ?? [];
  const rows = keys.map((k, y) => ({ k, y })).filter((r) => r.k >= 0);
  const last = rows[rows.length - 1]?.y ?? HD_ART_RECT.y + HD_ART_RECT.height - 1;
  // From the top of the view down to the last display line of the intro window.
  return { x: HD_ART_RECT.x, y: HD_ART_RECT.y, width: HD_ART_RECT.width, height: last - HD_ART_RECT.y + 1 };
}

/** Indexed like HD_THEMES: intro, menu, scores, table 1-3. */
export const HD_ART: readonly HdArtEntry[] = [
  entry('intro', introArt, introBase, false, true),
  entry('menu', menuArt, menuBase),
  entry('scores', scoresArt, scoresBase),
  entry('table1', table1Art, table1Base),
  entry('table2', table2Art, table2Base),
  entry('table3', table3Art, table3Base),
];

/**
 * Fills `out` (SCREEN_H x 4 bytes, RGBA) with the baseline line of every raster line:
 * R/G = line (16 bit), B = 255 when the line has a painting.
 */
export function buildLineRemap(art: HdArtEntry, lineKeys: Int32Array, out: Uint8Array): void {
  let first = -1;
  if (art.topOnly) {
    for (let y = 0; y < lineKeys.length; y++) {
      if (lineKeys[y] >= 0) { first = y; break; }
    }
  }
  for (let y = 0; y < lineKeys.length; y++) {
    const k = lineKeys[y];
    let by = k >= 0 ? art.lineOf.get(k) : undefined;
    if (by === undefined && k < 0 && art.identity) by = y;
    if (by === undefined && k < 0 && art.topOnly && first >= 0 && y < first) by = y;
    const o = y * 4;
    if (by === undefined) {
      out[o] = 0; out[o + 1] = 0; out[o + 2] = 0;
    } else {
      out[o] = by & 255; out[o + 1] = by >> 8; out[o + 2] = 255;
    }
    out[o + 3] = 255;
  }
}
