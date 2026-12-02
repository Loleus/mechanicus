import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { iconPng } from '../lib/icons.mjs';

const root = new URL('../../', import.meta.url);

test('social metadata uses the canonical mechanicus deployment and supplied screenshot', async () => {
  const html = await fs.readFile(new URL('index.html', root), 'utf8');
  assert.match(html, /name="author" content="LUKAMI \(loleus@gmail.com\)"/);
  assert.match(html, /rel="canonical" href="https:\/\/loleus.github.io\/mechanicus\/"/);
  for (const key of ['og:image', 'twitter:image']) {
    assert.ok(html.includes(`${key}" content="https://loleus.github.io/mechanicus/screen.jpg"`));
  }
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  const screenshot = await fs.readFile(new URL('public/screen.jpg', root));
  assert.equal(screenshot.readUInt16BE(0), 0xffd8);
});

test('public app icons match the PWA logo generator in every size', async () => {
  for (const [file, size, maskable] of [
    ['favicon-16.png', 16, false], ['favicon-32.png', 32, false],
    ['apple-touch-icon.png', 180, true], ['icon-192.png', 192, false],
    ['icon-512.png', 512, false], ['icon-maskable-512.png', 512, true],
  ]) {
    const png = await fs.readFile(new URL(`public/icons/${file}`, root));
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
    assert.deepEqual(png, iconPng(size, maskable));
  }
});
