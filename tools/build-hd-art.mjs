// Builds the data the MODERN HD mode needs to place its painted artwork over the live game.
//
// For every screen (intro, menu, highscores, tables 1-3) the engine is run to a stable moment and
// the screen is rendered without sprites. From that "baseline" frame the script writes:
//   art/hd/ref/<screen>.png              the classic picture (384x272) the artwork was painted from
//   src/mechanicus/assets/hd/<screen>-base.png
//                                        per-pixel baseline map (grey value = colour index | flags)
//   src/mechanicus/graphics/hdArtData.ts which video-memory line every raster line shows
//
// At run time a pixel shows the painting only while the live screen still has the baseline colour
// there (anything that changes, lights, scores, ball, flippers, is drawn live on top).
//
// Usage: node tools/build-hd-art.mjs

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { load } from '../scripts/tests/helpers/tsload.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { ScreenRenderer, SCREEN_W, SCREEN_H, LAYER_FLOOR, LAYER_BORDER } = load('src/mechanicus/graphics/screenRenderer.ts');

/** Flags stored next to the colour index in the baseline map. */
const FLAG_FULL = 16; // the painting may replace this pixel (otherwise only floor pixels)
const FLAG_FLOOR = 32; // background / floor pixel in the baseline

/**
 * Areas that stay live even when unchanged (painted versions of digits and letters would not
 * match the changing values): [x0, y0, x1, y1] in frame pixels.
 */
const TABLE_LIVE = [
  [287, 0, 384, 272], // score / balls / timer panel
  [0, 232, 384, 272], // lower border messages
];

const SCREENS = [
  {
    name: 'intro',
    setup: () => {
      const e = new MechanicusEngine({ highscores: null });
      for (let i = 0; i < 60; i++) e.step();
      return e;
    },
    live: [],
  },
  {
    name: 'menu',
    setup: () => {
      const e = new MechanicusEngine({ start: 'menu', highscores: null });
      for (let i = 0; i < 200; i++) e.step();
      return e;
    },
    // Text lines (character mode) stay live; logos are painted.
    textModeLive: true,
    live: [],
  },
  {
    name: 'scores',
    setup: () => {
      const e = new MechanicusEngine({ start: 'menu', highscores: null });
      for (let i = 0; i < 50; i++) e.step();
      e.startHighscores();
      for (let i = 0; i < 100; i++) e.step();
      return e;
    },
    textModeLive: true,
    live: [],
  },
  ...[0, 1, 2].map((t) => ({
    name: `table${t + 1}`,
    setup: () => {
      const e = new MechanicusEngine({ start: 'menu', highscores: null });
      for (let i = 0; i < 50; i++) e.step();
      e.setTable(t + 1); // 1-based, like the menu
      for (let i = 0; i < 20; i++) e.step();
      e.startTable();
      for (let i = 0; i < 100; i++) e.step();
      return e;
    },
    live: TABLE_LIVE,
  })),
];

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
/** Minimal PNG writer: `channels` 1 (grey) or 3 (RGB), 8 bits. */
function png(pixels, w, h, channels) {
  const raw = Buffer.alloc((w * channels + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * channels + 1)] = 0;
    pixels.copy(raw, y * (w * channels + 1) + 1, y * w * channels, (y + 1) * w * channels);
  }
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, 'ascii');
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length);
    return b;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 1 ? 0 : 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const refDir = path.join(ROOT, 'art/hd/ref');
const baseDir = path.join(ROOT, 'src/mechanicus/assets/hd');
fs.mkdirSync(refDir, { recursive: true });
fs.mkdirSync(baseDir, { recursive: true });

const keysOut = {};
for (const sc of SCREENS) {
  const e = sc.setup();
  // Baseline without sprites: the painting must not contain the ball, flippers or messages.
  const bands = e.bands.map((b) => ({ ...b, vic: Uint8Array.from(b.vic) }));
  for (const b of bands) b.vic[0x15] = 0;
  const r = new ScreenRenderer();
  r.hdMapEnabled = true;
  r.render(e.screenMem, e.colorRam, bands);

  const rgb = Buffer.alloc(SCREEN_W * SCREEN_H * 3);
  for (let p = 0; p < SCREEN_W * SCREEN_H; p++) {
    const c = r.frame[p]; // 0xAABBGGRR
    rgb[p * 3] = c & 255;
    rgb[p * 3 + 1] = (c >> 8) & 255;
    rgb[p * 3 + 2] = (c >> 16) & 255;
  }
  fs.writeFileSync(path.join(refDir, `${sc.name}.png`), png(rgb, SCREEN_W, SCREEN_H, 3));

  // Text-mode lines of the band layout (menu text, highscore list).
  const textLine = new Uint8Array(SCREEN_H);
  if (sc.textModeLive) {
    for (let y = 0; y < SCREEN_H; y++) {
      const L = y + 19;
      let b = bands[0];
      for (const x of bands) if (x.line <= L) b = x;
      textLine[y] = (b.vic[0x11] & 0x20) === 0 ? 1 : 0;
    }
  }
  const map = Buffer.alloc(SCREEN_W * SCREEN_H);
  for (let y = 0; y < SCREEN_H; y++) {
    for (let x = 0; x < SCREEN_W; x++) {
      const p = y * SCREEN_W + x;
      const idx = r.hdMap[p * 4];
      const lay = r.hdMap[p * 4 + 1];
      const floor = lay === LAYER_BORDER || (lay <= 3 && idx === 0) || lay === LAYER_FLOOR;
      const live = textLine[y] || sc.live.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1);
      map[p] = idx | (live ? 0 : FLAG_FULL) | (floor ? FLAG_FLOOR : 0);
    }
  }
  fs.writeFileSync(path.join(baseDir, `${sc.name}-base.png`), png(map, SCREEN_W, SCREEN_H, 1));
  keysOut[sc.name] = Array.from(r.lineKey);
  console.log(`${sc.name}: ${Array.from(r.lineKey).filter((k) => k >= 0).length} display lines`);
}

const ts = `// Generated by tools/build-hd-art.mjs — do not edit.
// Video-memory line shown by every raster line of each HD artwork baseline (-1 = border / idle).

export const HD_ART_LINE_KEYS: Record<string, readonly number[]> = ${JSON.stringify(keysOut)};
`;
fs.writeFileSync(path.join(ROOT, 'src/mechanicus/graphics/hdArtData.ts'), ts);
