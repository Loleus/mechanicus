import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const exports = {};
new Function('exports', ts.transpileModule(fs.readFileSync('src/wozzle/graphics/crtShader.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText)(exports);

for (const colorMode of ['color', 'bw', 'mono']) {
  test(`CRT switches immediately to ${colorMode}, including at zero raster intensity`, () => {
    const overlay = Object.create(exports.WozzleCrtOverlay.prototype);
    overlay.params = { enabled: true, colorMode: 'color', intensity: 0, rasterWidth: 1, c64PixelSize: 4, c64OriginY: 0 };
    overlay.sourceCanvas = { style: {} };
    overlay.glCanvas = { style: {} };
    overlay.gl = {};
    let renders = 0;
    overlay.render = () => renders++;
    overlay.updateParams({ colorMode });
    assert.equal(overlay.params.colorMode, colorMode);
    assert.equal(overlay.glCanvas.style.display, colorMode === 'color' ? 'none' : 'block');
    assert.equal(renders, colorMode === 'color' ? 0 : 1);
    overlay.updateParams({ enabled: false });
    assert.equal(overlay.glCanvas.style.display, 'none');
    assert.equal(overlay.sourceCanvas.style.filter, '');
  });
}

test('antialiasing switches hardware sampling without allocating another render pass', () => {
  const overlay = Object.create(exports.WozzleCrtOverlay.prototype);
  overlay.params = { enabled: true, colorMode: 'color', antialiasing: false, intensity: 0.75, rasterWidth: 1.2, c64PixelSize: 4, c64OriginY: 0 };
  overlay.sourceCanvas = { style: {} };
  overlay.glCanvas = { style: {} };
  overlay.texture = {};
  const filters = [];
  overlay.gl = { TEXTURE_2D: 1, TEXTURE_MAG_FILTER: 2, LINEAR: 3, NEAREST: 4,
    bindTexture() {}, texParameteri(target, name, value) { filters.push(value); } };
  overlay.render = () => {};
  overlay.updateParams({ antialiasing: true });
  assert.equal(overlay.glCanvas.style.imageRendering, 'auto');
  overlay.updateParams({ antialiasing: false });
  assert.equal(overlay.glCanvas.style.imageRendering, 'pixelated');
  assert.deepEqual(filters, [3, 4]);
});
