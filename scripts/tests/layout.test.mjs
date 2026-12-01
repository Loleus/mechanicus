import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const exports = {};
new Function('exports', ts.transpileModule(fs.readFileSync('src/wozzle/phaser/boardLayout.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText)(exports);
const { boardLayout } = exports;
const close = (a, b) => assert.ok(Math.abs(a - b) < 0.00001, `${a} != ${b}`);
for (const [w, h] of [[1920, 1080], [844, 390], [390, 844], [768, 1024], [800, 810], [180, 320], [320, 180]]) {
  for (const reserve of [0, 92, 144, 180]) {
    test(`fixed artwork proportions at ${w}x${h}, dock ${reserve}`, () => {
      const l = boardLayout(w, h, reserve);
      close(l.playFrame.width, l.playFrame.height);
      close(l.targetFrame.width, l.playFrame.width);
      close(l.targetFrame.height, l.playFrame.height);
      close(l.hud.width / l.hud.height, 8);
      if (!l.portrait) close(l.screen.width / l.screen.height, 1.6);
      else close(l.playFrame.y, l.targetFrame.y + l.targetFrame.height);
      for (const rect of [l.screen, l.playFrame, l.targetFrame, l.hud]) {
        assert.ok(rect.x >= -0.00001 && rect.y >= -0.00001);
        assert.ok(rect.x + rect.width <= w + 0.00001);
        assert.ok(rect.y + rect.height <= h + 0.00001);
      }
    });
  }
}
