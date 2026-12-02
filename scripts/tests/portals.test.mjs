import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { GROUPS, PORTALS, TARGETS } from '../lib/targets.mjs';

const template = await readFile(new URL('../templates/portal-adapter.js', import.meta.url), 'utf8');

test('all five multifile portals have distinct folders and root ZIP packages', () => {
  assert.deepEqual(PORTALS, ['yandex', 'itch', 'crazygames', 'poki', 'gryfek']);
  assert.deepEqual(GROUPS.portals, PORTALS);
  assert.equal(new Set(PORTALS.map((p) => TARGETS[p].outDir)).size, 5);
  for (const name of PORTALS) assert.equal(TARGETS[name].zip, `dist-portals/mechanicus-${name}.zip`);
  assert.equal(TARGETS.gryfek.sdkSrc, null);
});

for (const portal of ['yandex', 'crazygames', 'poki']) {
  test(`${portal}: loading and gameplay lifecycle, pause, visibility, no duplicate reports`, async () => {
    const calls = [];
    const listeners = new Map();
    const addEventListener = (name, fn) => listeners.set(name, fn);
    const document = { documentElement: { dataset: { scene: 'TitleScene' } }, hidden: false, addEventListener };
    const context = {
      document, window: { addEventListener },
      YaGames: { init: async () => ({ features: {
        LoadingAPI: { ready: () => calls.push('ready') },
        GameplayAPI: { start: () => calls.push('start'), stop: () => calls.push('stop') },
      } }) },
      PokiSDK: { init: async () => {}, gameLoadingFinished: () => calls.push('ready'),
        gameplayStart: () => calls.push('start'), gameplayStop: () => calls.push('stop') },
    };
    context.window.CrazyGames = { SDK: { init: async () => {}, game: {
      loadingStart() {}, loadingStop: () => calls.push('ready'),
      gameplayStart: () => calls.push('start'), gameplayStop: () => calls.push('stop'),
    } } };
    vm.runInNewContext(template.replace("'__PORTAL__'", JSON.stringify(portal)), context);
    await new Promise((resolve) => setImmediate(resolve));
    const emit = (detail) => listeners.get('mechanicus:scene')({ detail });
    emit('GameScene');
    emit('GameScene');
    emit('PausedScene');
    emit('GameScene');
    document.hidden = true;
    listeners.get('visibilitychange')();
    document.hidden = false;
    listeners.get('visibilitychange')();
    emit('TitleScene');
    assert.deepEqual(calls, ['ready', 'start', 'stop', 'start', 'stop', 'start', 'stop']);
  });
}

test('missing SDK is safe outside the portal', () => {
  const document = { documentElement: { dataset: {} }, addEventListener() {} };
  for (const portal of ['yandex', 'crazygames', 'poki']) {
    assert.doesNotThrow(() => vm.runInNewContext(
      template.replace("'__PORTAL__'", JSON.stringify(portal)),
      { document, window: { addEventListener() {} } },
    ));
  }
});
