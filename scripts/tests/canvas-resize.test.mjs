import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const exports = {};
new Function('exports', ts.transpileModule(fs.readFileSync('src/mechanicus/phaser/canvasResize.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText)(exports);

test('desktop width-only resizing synchronizes CSS and backing size without a game step', () => {
  const previous = globalThis.ResizeObserver;
  let notify;
  let disconnected = false;
  globalThis.ResizeObserver = class {
    constructor(fn) { notify = fn; }
    observe() {}
    disconnect() { disconnected = true; }
  };
  try {
    let viewport = { width: 1920, height: 1080 };
    const sizes = [];
    const game = { isBooted: true, canvas: { style: {}, width: 1920, height: 1080 }, scale: {
      width: 1920, height: 1080, updateBounds() {},
      setParentSize(w, h) {
        this.width = game.canvas.width = w;
        this.height = game.canvas.height = h;
        sizes.push([w, h]);
      },
    } };
    const disconnect = exports.observeGameViewport(game, { getBoundingClientRect: () => viewport });
    // No Phaser update/PRE_STEP is invoked, as in title screen and pause.
    for (const width of [1600, 1400, 1200, 1100, 900, 700, 390, 1200, 1920]) {
      viewport = { width, height: 1080 };
      notify();
      assert.equal(game.canvas.width, width);
      assert.equal(game.canvas.height, 1080);
      assert.equal(game.canvas.style.width, `${width}px`);
      assert.equal(game.canvas.style.height, '1080px');
      assert.equal(Number.parseFloat(game.canvas.style.width) / game.canvas.width,
        Number.parseFloat(game.canvas.style.height) / game.canvas.height);
    }
    assert.equal(sizes.length, 9);
    disconnect();
    assert.equal(disconnected, true);
  } finally { globalThis.ResizeObserver = previous; }
});
