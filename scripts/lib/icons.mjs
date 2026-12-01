/* Deterministic icons from the ORIGINAL Mechanicus menu logo pixels (captured from the emulated
   C64 by tools/build-logo.mjs), no external assets. */
import zlib from 'node:zlib';
import fs from 'node:fs';

const logo = JSON.parse(fs.readFileSync(new URL('./mechanicus-logo.json', import.meta.url), 'utf8'));
const pixels = zlib.inflateRawSync(Buffer.from(logo.pixels, 'base64'));
const rgb = logo.palette.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
const BG = [5, 7, 13];
const W = logo.width;
const H = logo.height;
const SPLIT = logo.split; // "MECHA" | "NICUS" (x = 211 in the PAL frame)
const GAP = 6;
const LINE2 = W - SPLIT;
const BOX_W = Math.max(SPLIT, LINE2);
const BOX_H = H * 2 + GAP;

function logoPixel(x, y) {
  const c = pixels[y * W + x];
  return c === 0 ? BG : rgb[c];
}

/** Two stacked lines of the real logo, centred, inside a square. */
function stackedPixel(lx, ly) {
  if (ly < H) {
    const x = lx - Math.floor((BOX_W - SPLIT) / 2);
    return x >= 0 && x < SPLIT ? logoPixel(x, ly) : BG;
  }
  if (ly >= H + GAP) {
    const x = lx - Math.floor((BOX_W - LINE2) / 2);
    return x >= 0 && x < LINE2 ? logoPixel(SPLIT + x, ly - H - GAP) : BG;
  }
  return BG;
}

function rasterizeLogo(size, maskable) {
  const out = Buffer.alloc(size * size * 4);
  // Keep all artwork inside the maskable icon's central safe zone.
  const width = size * (maskable ? 0.66 : 0.9);
  const scale = width / BOX_W;
  const height = BOX_H * scale;
  const left = (size - width) / 2;
  const top = (size - height) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let color = BG;
      const lx = Math.floor((x - left) / scale);
      const ly = Math.floor((y - top) / scale);
      if (lx >= 0 && lx < BOX_W && ly >= 0 && ly < BOX_H) color = stackedPixel(lx, ly);
      out.set([...color, 255], (y * size + x) * 4);
    }
  }
  return out;
}

export function iconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><image width="512" height="512" href="data:image/png;base64,${iconPng(512).toString('base64')}"/></svg>\n`;
}

const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(buffer) {
  let c = -1;
  for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) rgba.copy(raw, y * stride + 1, y * size * 4, (y + 1) * size * 4);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function iconPng(size, maskable = false) {
  return encodePng(size, rasterizeLogo(size, maskable));
}
