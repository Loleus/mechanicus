import fs from 'node:fs/promises';
import { iconPng, iconSvg } from './lib/icons.mjs';
const dir = new URL('../public/icons/', import.meta.url);
await fs.mkdir(dir, { recursive: true });
for (const [file, size, maskable] of [
  ['favicon-16.png', 16, false], ['favicon-32.png', 32, false],
  ['apple-touch-icon.png', 180, true], ['icon-192.png', 192, false],
  ['icon-512.png', 512, false], ['icon-maskable-512.png', 512, true],
]) await fs.writeFile(new URL(file, dir), iconPng(size, maskable));
await fs.writeFile(new URL('icon.svg', dir), iconSvg());
console.log('MECHANICUS logo icons generated in public/icons/');
