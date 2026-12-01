// Captures the ORIGINAL bitmap logo from the Mechanicus menu (run on the emulated C64) into
// scripts/lib/mechanicus-logo.json — the source for favicons / PWA icons (scripts/lib/icons.mjs).
//   node tools/build-logo.mjs
import fs from 'node:fs';
import zlib from 'node:zlib';
import { load } from '../scripts/tests/helpers/tsload.mjs';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const root = new URL('../', import.meta.url);
const { MechanicusMachine } = load(new URL('src/mechanicus/emu/mechanicusMachine.ts', root).pathname);
const { SCREEN_W, PALETTES } = load(new URL('src/mechanicus/emu/c64.ts', root).pathname);

const m = new MechanicusMachine('pepto');
m.boot();
for (let i = 0; i < 150; i++) m.runFrame();
m.tap('SPACE', 6);
for (let i = 0; i < 150; i++) m.runFrame();
if (m.mode !== 'menu') throw new Error(`expected menu, got ${m.mode}`);

const X0 = 34, Y0 = 34, W = 316, H = 58; // logo bounding box in the 384x272 PAL frame
const rgb = Array.from(PALETTES.pepto); // 0xRRGGBB
const pal = rgb.map((c) => (0xff000000 | ((c & 0xff) << 16) | (c & 0xff00) | ((c >> 16) & 0xff)) >>> 0);
const idx = new Uint8Array(W * H);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const c = pal.indexOf(m.c64.frame[(Y0 + y) * SCREEN_W + X0 + x]);
    if (c < 0) throw new Error('pixel outside palette');
    idx[y * W + x] = c;
  }
}
const hex = rgb.map((c) => '#' + c.toString(16).padStart(6, '0'));
const out = { width: W, height: H, split: 177, palette: hex, pixels: zlib.deflateRawSync(idx, { level: 9 }).toString('base64') };
fs.writeFileSync(new URL('scripts/lib/mechanicus-logo.json', root), JSON.stringify(out) + '\n');
console.log('scripts/lib/mechanicus-logo.json', W, 'x', H);
