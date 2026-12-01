/* Deterministic icons from the original WOZZLE logo pixels, no external assets. */
import zlib from 'node:zlib';
import fs from 'node:fs';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../../src/wozzle/data/originalIntroGfx.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const data = {};
new Function('exports', compiled)(data);
const { WOZZLE_LOGO_MAP: map, WOZZLE_LOGO_CHARSET: charset,
  WOZZLE_LOGO_COLORS: colors, WOZZLE_LOGO_COLS: cols } = data;
const rgb = colors.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));

function logoPixel(x, y) {
  const tile = map[Math.floor(y / 8) * cols + Math.floor(x / 8)];
  const byte = charset[tile * 8 + y % 8];
  const bits = (byte >> (6 - Math.floor((x % 8) / 2) * 2)) & 3;
  return bits ? rgb[bits - 1] : [5, 7, 13];
}

function rasterizeLogo(size, maskable) {
  const pixels = Buffer.alloc(size * size * 4);
  // Stack the two halves of the actual logo for a readable square app icon.
  // Keep all artwork inside the maskable icon's central safe zone.
  const width = size * (maskable ? 0.66 : 0.88);
  const scale = width / 148;
  const height = 120 * scale;
  const left = (size - width) / 2;
  const top = (size - height) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let color = [5, 7, 13];
      const lx = Math.floor((x - left) / scale);
      const ly = Math.floor((y - top) / scale);
      if (lx >= 0 && lx < 148 && ly >= 0 && ly < 120) {
        if (ly < 56) color = logoPixel(lx, ly);
        else if (ly >= 64) color = logoPixel(lx + 148, ly - 64);
      }
      const offset = (y * size + x) * 4;
      pixels.set([...color, 255], offset);
    }
  }
  return pixels;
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
