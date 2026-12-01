import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
function load(path, dependencies = {}) {
  const module = { exports: {} };
  new Function('require', 'module', 'exports', ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText)((name) => dependencies[name] ?? {}, module, module.exports);
  return module.exports;
}
const gfx = load('src/wozzle/data/originalIntroGfx.ts');

test('intro reveals logo at original $02 cue: PAL frame 600 (12 seconds), not before', () => {
  const saved = { window: globalThis.window, document: globalThis.document, performance: globalThis.performance };
  const effects = [];
  let nextFrame;
  let frame = 0;
  let firstLogoFrame;
  const logo = {};
  const ctx = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {}, fillRect() {}, clearRect() {}, save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    drawImage(image) { if (image === logo && firstLogoFrame === undefined) firstLogoFrame = frame; },
  };
  const canvas = { getContext: () => ctx };
  let refs = 0;
  try {
    globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
    globalThis.window = { requestAnimationFrame: (fn) => { nextFrame = fn; return 1; }, cancelAnimationFrame() {} };
    globalThis.performance = { now: () => 0 };
    const { WozzleIntroOverlay } = load('src/wozzle/components/WozzleIntroOverlay.tsx', {
      react: { useEffect: (fn) => effects.push(fn), useRef: (initial) => ({ current: refs++ === 0 ? canvas : initial }) },
      'react/jsx-runtime': { jsx() {}, jsxs() {} },
      '../data/originalIntroGfx': gfx,
      './C64BitmapText': { getWozzleLogoCanvas: () => logo, getIntroSparkleSpriteCanvases: () => Array(16).fill({}) },
    });
    WozzleIntroOverlay({ settings: {}, onClose() {} });
    const cleanup = effects.at(-1)();
    for (frame = 1; frame <= 599; frame++) nextFrame(frame * 20);
    assert.equal(firstLogoFrame, undefined);
    nextFrame(600 * 20);
    assert.equal(firstLogoFrame, 600);
    cleanup();
  } finally { Object.assign(globalThis, saved); }
});

test('shared intro/highscores bitmap rows use blue, light blue and Color RAM purple, not cyan', () => {
  const saved = globalThis.document;
  let pixels;
  try {
    globalThis.document = { createElement: () => ({ getContext: () => ({
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: (image) => { pixels = image.data; },
    }) }) };
    const { renderIntroRowCanvas, C64_SCREEN_TEXT_COLORS } = load('src/wozzle/components/WozzleIntroOverlay.tsx', {
      '../data/originalIntroGfx': gfx,
    });
    assert.deepEqual(C64_SCREEN_TEXT_COLORS, ['#2e2c9b', '#706deb', '#8e3c97']);
    renderIntroRowCanvas('DARK MIGHTS      8000');
    const colors = new Set();
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3]) colors.add([...pixels.slice(i, i + 3)].join(','));
    }
    assert.ok([...colors].every((color) => ['46,44,155', '112,109,235', '142,60,151'].includes(color)));
    assert.ok(!colors.has('117,206,200'));
    assert.ok(colors.size >= 2);
  } finally { globalThis.document = saved; }
});
