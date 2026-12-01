import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { inflateSync } from 'fflate';

// Load the actual TypeScript in Node; renderer/audio are stubbed, not game logic.
function load(path, dependencies = {}) {
  const source = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', source)(
    (name) => dependencies[name] ?? {}, module, module.exports,
  );
  return module.exports;
}
const levels = load('src/wozzle/data/originalLevels.ts');
const engine = load('src/wozzle/logic/wozzleEngine.ts', { '../data/originalLevels': levels });
const { WozzleScene } = load('src/wozzle/phaser/WozzleScene.ts', {
  phaser: { Scene: class {} },
  '../logic/wozzleEngine': engine,
  '../data/originalLevels': levels,
  '../data/originalTilesets': { THEME_PALETTES: Array(6).fill([]) },
  '../audio/sidAudio': { sidAudio: { unlock() {}, playMusic() {}, sfxUiClick() {}, sfxStart() {}, sfxTimeOut() {}, sfxRotate() {}, sfxBonusClear() {}, sfxEditorClick() {} } },
  './textureFactory': { cursorFrameKey: () => '' },
});
function scene(style = 'c64', bonus = false, fast = false) {
  const s = Object.create(WozzleScene.prototype);
  Object.assign(s, {
    mode: 'playing', settings: { ...engine.DEFAULT_SETTINGS, animateShuffle: true,
      visualStyle: style, authenticBonusSpeed: fast, trainer: { infiniteTime: false } },
    isBonus: bonus, timerTicks: 248, frameAccumulatorMs: 0, framesUntilTick: bonus ? (fast ? 2 : 4) : 30,
    cursorAnimAccumMs: 0, cursorAnimFrame: 0, cursorSprite: { setTexture() {} },
    solvedBoard: Array(64).fill(3), refreshAllTileTextures() {}, updateCursorVisuals() {}, animateRotationEffects() {},
    emitState() {}, drawTimeBarOnly() {}, handleTimeOut() { this.mode = 'banner'; },
  });
  return s;
}
function frames(s, count) { for (let i = 0; i < count; i++) s.update(0, 20); }

for (const style of ['c64', 'hd']) {
  test(`${style}: 256 shuffle frames, frozen timer, pause and exact boundary`, () => {
    const s = scene(style);
    s.beginStageShuffle();
    frames(s, 255);
    assert.equal(s.mode, 'shuffling');
    assert.equal(s.timerTicks, 248);
    s.uiPaused = true;
    frames(s, 100);
    assert.equal(s.shuffleFramesLeft, 1);
    s.uiPaused = false;
    frames(s, 1);
    assert.equal(s.mode, 'playing');
    assert.equal(s.framesUntilTick, 30);
    frames(s, 29);
    assert.equal(s.timerTicks, 248);
    frames(s, 1);
    assert.equal(s.timerTicks, 247);
  });
}
for (const [bonus, fast, interval] of [[false, false, 30], [true, true, 2], [true, false, 4]]) {
  test(`Timeout only after interval 249 (${interval} frames per tick)`, () => {
    const s = scene('c64', bonus, fast);
    frames(s, 248 * interval);
    assert.equal(s.timerTicks, 0);
    assert.equal(s.mode, 'playing');
    frames(s, interval - 1);
    assert.equal(s.mode, 'playing');
    frames(s, 1);
    assert.equal(s.mode, 'banner');
  });
}
test('infinite time does not prevent shuffle; instant option skips animation', () => {
  const s = scene();
  s.settings.trainer.infiniteTime = true;
  s.beginStageShuffle();
  frames(s, 256 + 100);
  assert.equal(s.mode, 'playing');
  assert.equal(s.timerTicks, 248);
  s.settings.animateShuffle = false;
  s.beginStageShuffle();
  assert.equal(s.mode, 'playing');
});
test('render update carries leftover PAL frames across shuffle boundary', () => {
  const s = scene();
  s.beginStageShuffle();
  frames(s, 255);
  s.update(0, 60);
  assert.equal(s.mode, 'playing');
  assert.equal(s.framesUntilTick, 28);
});
test('shuffle is deterministic with injected RNG, immutable and 256 frames even for empty boards', () => {
  for (const board of [Array(64).fill(0), Array(64).fill(3)]) {
    const original = board.slice();
    const a = [...engine.scrambleFrames(board, () => 0.25)];
    const b = [...engine.scrambleFrames(board, () => 0.25)];
    assert.equal(a.length, 256);
    assert.deepEqual(a, b);
    assert.deepEqual(board, original);
  }
});

test('menu preview never consumes randomness or scrambles a level', () => {
  const s = scene();
  s.levels = engine.loadLevelBank();
  const random = Math.random;
  Math.random = () => { throw new Error('Menu must not shuffle'); };
  try {
    for (const stage of [0, 5]) {
      s.loadStageForTitlePreview(stage);
      assert.deepEqual(s.playBoard, s.solvedBoard);
    }
  } finally { Math.random = random; }
});
test('return to menu cancels animation without replacing the visible board', () => {
  const s = scene();
  s.relayout = () => {};
  s.beginStageShuffle();
  frames(s, 10);
  const board = s.playBoard.slice();
  s.handleCommand({ type: 'return_title' });
  assert.equal(s.mode, 'title');
  assert.equal(s.shuffle, null);
  frames(s, 300);
  assert.deepEqual(s.playBoard, board);
});
test('Retry starts a fresh 256-frame shuffle, not an instant scramble', () => {
  const s = scene();
  s.stageIndex = 0;
  s.levels = engine.loadLevelBank();
  s.relayout = () => {};
  s.handleCommand({ type: 'restart_level' });
  assert.equal(s.mode, 'shuffling');
  assert.equal(s.shuffleFramesLeft, 256);
  assert.deepEqual(s.playBoard, s.solvedBoard);
  frames(s, 256);
  assert.equal(s.mode, 'playing');
});
test('settings enable animation by default and migrate v3, respecting explicit v4 OFF', () => {
  const storage = globalThis.localStorage;
  try {
    globalThis.localStorage = { getItem: () => null };
    assert.equal(engine.loadSettings().animateShuffle, true);
    globalThis.localStorage = { getItem: (key) => key.endsWith('v3') ? JSON.stringify({ animateShuffle: false, visualStyle: 'hd' }) : null };
    assert.equal(engine.loadSettings().animateShuffle, true);
    assert.equal(engine.loadSettings().visualStyle, 'hd');
    globalThis.localStorage = { getItem: (key) => key.endsWith('v4') ? JSON.stringify({ animateShuffle: false }) : null };
    assert.equal(engine.loadSettings().animateShuffle, false);
  } finally { globalThis.localStorage = storage; }
});

test('real WebSid WASM: chip profiles survive subtune changes', async () => {
  const wasm = load('src/wozzle/data/webSidWasmBinary.ts');
  const sid = load('src/wozzle/data/wozzleSidBinary.ts');
  const { WebSid6581Core } = load('src/wozzle/audio/webSid6581Core.ts', {
    fflate: { inflateSync }, '../data/webSidWasmBinary': wasm,
  });
  const core = await WebSid6581Core.create(44100,
    inflateSync(Buffer.from(sid.WOZZLE_SID_DEFLATED_BASE64, 'base64')));
  const config = () => Array.from(new Float64Array(
    core.heap16.buffer, core.exports._emu_get_filter_cfg_6581(), 9));
  assert.equal(config()[3], 957); // Existing DeepSID R2 remains default.
  for (const profile of ['6581-r4', '8580', '6581-r2']) {
    core.setProfile(profile);
    for (const tune of [0, 2]) {
      core.selectSubtune(tune);
      assert.equal(core.exports._emu_is_6581(), profile === '8580' ? 0 : 1);
      const samples = new Float32Array(4410);
      core.render(samples);
      assert.ok(samples.every(Number.isFinite));
      assert.ok(samples.some((sample) => sample !== 0));
      if (profile !== '8580') assert.deepEqual(config(),
        profile === '6581-r4' ? core.r4Filter : [0.02387, 0.92, 360, 957, 9.36, 118400, 66.1125, 974, 325]);

    }
  }
  core.stop();
});

test('SID profile switch flushes queued old-chip audio without stopping the core', () => {
  const { sidAudio } = load('src/wozzle/audio/sidAudio.ts', {
    fflate: { inflateSync },
  });
  const calls = [];
  const source = () => ({ onended() {}, stop() { calls.push('source.stop'); },
    disconnect() { calls.push('source.disconnect'); } });
  sidAudio.sidCore = { setProfile(profile) { calls.push(profile); },
    stop() { throw new Error('Must not stop emulator'); },
    selectSubtune() { throw new Error('Must not restart tune'); } };
  sidAudio.playingTrack = sidAudio.currentTrack = 'game';
  sidAudio.schedulerTimer = 123;
  sidAudio.activeSources.add(source());
  sidAudio.nextChunkTime = 999;
  // Verify refill sees an empty queue immediately, not 600ms later.
  sidAudio.syncPowerState = () => {
    assert.equal(sidAudio.activeSources.size, 0);
    assert.equal(sidAudio.nextChunkTime, 0);
    calls.push('refill');
  };
  sidAudio.setAudioConfig(true, true, false, '8580');
  assert.deepEqual(calls, ['8580', 'source.stop', 'source.disconnect', 'refill']);
  assert.equal(sidAudio.playingTrack, 'game');
  assert.equal(sidAudio.schedulerTimer, 123);
});

test('fresh settings select the existing R2 profile, even without stored settings', () => {
  assert.equal(engine.DEFAULT_SETTINGS.sidProfile, '6581-r2');
  const previous = globalThis.localStorage;
  try {
    globalThis.localStorage = { getItem: () => null };
    assert.equal(engine.loadSettings().sidProfile, '6581-r2');
    globalThis.localStorage = { getItem: () => '{}' };
    assert.equal(engine.loadSettings().sidProfile, '6581-r2');
  } finally { globalThis.localStorage = previous; }
});

for (const style of ['c64', 'hd']) {
  for (const bonus of [false, true]) {
    test(`undo restores only board: ${style}, bonus=${bonus}`, () => {
      const s = scene(style, bonus);
      Object.assign(s, {
        moveHistory: [], playBoard: Array(64).fill(3), cursorX: 1, cursorY: 1,
        currentBonusIndex: 0, score: 123, lives: 7, playSprites: [{ angle: 90 }],
        tweens: { killTweensOf() {} }, animateRotationEffects() {},
        drawHud() {}, flashBonusClears() {},
      });
      const original = s.playBoard.slice();
      s.performPlayFire();
      assert.equal(s.moveHistory.length, 1);
      const unchanged = [s.score, s.lives, s.timerTicks, s.framesUntilTick,
        s.frameAccumulatorMs, s.cursorX, s.cursorY, s.mode];
      s.handleCommand({ type: 'undo_move' });
      assert.deepEqual(s.playBoard, original);
      assert.equal(s.moveHistory.length, 0);
      assert.equal(s.playSprites[0].angle, 0);
      assert.deepEqual([s.score, s.lives, s.timerTicks, s.framesUntilTick,
        s.frameAccumulatorMs, s.cursorX, s.cursorY, s.mode], unchanged);
      s.undoMove(); // Empty history must be a no-op.
      assert.deepEqual(s.playBoard, original);
    });
  }
}
test('undo is blocked while paused or shuffling, and Retry clears history', () => {
  const s = scene();
  s.moveHistory = [Array(64).fill(1)];
  s.playBoard = Array(64).fill(3);
  s.uiPaused = true;
  s.undoMove();
  assert.equal(s.moveHistory.length, 1);
  s.uiPaused = false;
  s.mode = 'shuffling';
  s.undoMove();
  assert.equal(s.moveHistory.length, 1);
  s.beginStageShuffle();
  assert.equal(s.moveHistory.length, 0);
});

test('undo animates the original rotations in the opposite direction', () => {
  const s = scene();
  const animations = [];
  Object.assign(s, {
    moveHistory: [], playBoard: Array(64).fill(3), cursorX: 1, cursorY: 1,
    playSprites: [], animateRotationEffects(effects) { animations.push(effects); },
  });
  s.performPlayFire();
  s.undoMove();
  assert.equal(animations.length, 2);
  assert.ok(animations[0].length > 0);
  assert.deepEqual(animations[1], animations[0].map((effect) => ({
    ...effect, direction: effect.direction === 'cw' ? 'ccw' : 'cw',
    oldMask: effect.newMask, newMask: effect.oldMask,
  })));
});

for (const style of ['c64', 'hd']) {
  test(`shuffle lets each rotation finish before the next move in ${style}`, () => {
    const s = scene(style);
    const animations = [];
    s.animateRotationEffects = (effects) => animations.push(effects);
    s.beginStageShuffle();
    frames(s, 256);
    assert.ok(animations.length <= 32);
    assert.ok(animations.every((effects) => effects.length > 0));
    assert.equal(s.mode, 'playing');
    assert.equal(s.timerTicks, 248);
    assert.equal(s.moveHistory.length, 0);
  });
}

test('JSON level bank round-trips exactly, without sharing input arrays', () => {
  const bank = engine.cloneOriginalLevels();
  bank[6][0] = 15;
  const serialized = engine.exportLevelsJson(bank);
  assert.equal(JSON.parse(serialized).version, 1);
  const restored = engine.importLevelsJson(serialized);
  assert.deepEqual(restored, bank);
  restored[6][0] = 0;
  assert.equal(bank[6][0], 15);
});
test('JSON rejects invalid files, dimensions, versions and tile masks', () => {
  const valid = JSON.parse(engine.exportLevelsJson(engine.cloneOriginalLevels()));
  for (const text of ['invalid', 'null', '[]', '{}']) assert.equal(engine.importLevelsJson(text), null);
  for (const patch of [{ version: 2 }, { format: 'other' }, { levels: valid.levels.slice(1) }]) {
    assert.equal(engine.importLevelsJson(JSON.stringify({ ...valid, ...patch })), null);
  }
  for (const mask of [-1, 16, 1.5, '3', null]) {
    const data = structuredClone(valid);
    data.levels[0][0] = mask;
    assert.equal(engine.importLevelsJson(JSON.stringify(data)), null);
  }
  valid.levels[0].pop();
  assert.equal(engine.importLevelsJson(JSON.stringify(valid)), null);
});
test('SAVE LVL overwrites only the selected slot and persists it in the browser', () => {
  const s = scene();
  const original = engine.cloneOriginalLevels();
  Object.assign(s, { mode: 'editor', stageIndex: levels.STAGE_PROGRESSION.findIndex(
    (stage) => stage.kind === 'level' && stage.index === 6),
    levels: structuredClone(original), playBoard: Array(64).fill(5), editorDirty: true });
  const storage = globalThis.localStorage;
  let saved;
  globalThis.localStorage = { setItem(_key, value) { saved = JSON.parse(value); } };
  try {
    s.handleCommand({ type: 'editor_save_level' });
    assert.deepEqual(saved[6], Array(64).fill(5));
    assert.deepEqual(saved[5], original[5]);
    assert.deepEqual(saved[7], original[7]);
    assert.equal(s.editorDirty, false);
  } finally { globalThis.localStorage = storage; }
});

function editorScene() {
  const s = scene();
  Object.assign(s, { mode: 'editor', stageIndex: 0,
    levels: engine.cloneOriginalLevels(), levelSource: engine.cloneOriginalLevels(),
    playBoard: Array(64).fill(5), editorDirty: true, relayout() {} });
  return s;
}
test('RESTORE uses imported source even after SAVE; reset 100 always restores C64', () => {
  const s = editorScene();
  const storage = globalThis.localStorage;
  const saved = new Map();
  globalThis.localStorage = { setItem: (k, v) => saved.set(k, v),
    getItem: (k) => saved.get(k) ?? null, removeItem: (k) => saved.delete(k) };
  try {
    const imported = engine.cloneOriginalLevels();
    imported[0] = Array(64).fill(6);
    s.handleCommand({ type: 'editor_import_levels', levels: imported });
    s.playBoard = Array(64).fill(5);
    s.handleCommand({ type: 'editor_save_level' });
    s.handleCommand({ type: 'editor_restore_level' });
    assert.deepEqual(s.playBoard, imported[0]);
    assert.deepEqual(s.levels[0], Array(64).fill(5));
    assert.equal(s.editorDirty, true);
    assert.deepEqual(engine.loadLevelSource(), imported);
    s.handleCommand({ type: 'editor_reset_originals' });
    assert.deepEqual(s.levels, engine.cloneOriginalLevels());
    assert.deepEqual(s.levelSource, engine.cloneOriginalLevels());
    assert.deepEqual(engine.loadLevelSource(), engine.cloneOriginalLevels());
  } finally { globalThis.localStorage = storage; }
});
test('TEST PLAY uses a temporary draft and returns without saving or losing edits', () => {
  const s = editorScene();
  const bank = structuredClone(s.levels);
  const draft = s.playBoard.slice();
  const storage = globalThis.localStorage;
  globalThis.localStorage = { setItem() { throw new Error('Test Play must not save'); } };
  try {
    s.handleCommand({ type: 'editor_test_play' });
    assert.equal(s.isTestPlay, true);
    assert.deepEqual(s.solvedBoard, draft);
    assert.deepEqual(s.levels, bank);
    s.playBoard = Array(64).fill(0);
    s.handleCommand({ type: 'editor_stop_test_play' });
    assert.equal(s.mode, 'editor');
    assert.equal(s.editorDirty, true);
    assert.deepEqual(s.playBoard, draft);
    assert.deepEqual(s.levels, bank);
  } finally { globalThis.localStorage = storage; }
});

test('JSON export includes draft but never saves or changes editor state', () => {
  const s = editorScene();
  const bank = structuredClone(s.levels);
  const draft = s.playBoard.slice();
  const storage = globalThis.localStorage;
  let writes = 0;
  globalThis.localStorage = { setItem() { writes++; } };
  try {
    const exported = engine.importLevelsJson(engine.exportLevelsJson(s.copyLevelBankForExport()));
    assert.deepEqual(exported[0], draft);
    assert.deepEqual(s.levels, bank);
    assert.deepEqual(s.playBoard, draft);
    assert.equal(s.editorDirty, true);
    assert.equal(writes, 0);
    exported[0][0] = 0;
    assert.deepEqual(s.playBoard, draft);
    s.mode = 'title';
    assert.deepEqual(s.copyLevelBankForExport(), bank);
  } finally { globalThis.localStorage = storage; }
});

function memoryStorage() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) };
}
test('Unlock All does not become permanent after selecting level 100 and reloading', () => {
  const previous = globalThis.localStorage;
  globalThis.localStorage = memoryStorage();
  try {
    engine.saveProgress({ ...engine.createDefaultProgress(), maxUnlockedStageIndex: 3,
      stageIndex: 118, allLevelsUnlocked: true });
    const loaded = engine.loadProgress();
    assert.equal(loaded.maxUnlockedStageIndex, 3);
    assert.equal(engine.getMaxUnlockedLevelNumber(loaded), 100);
    const s = scene();
    Object.assign(s, { savedProgress: loaded, mode: 'editor' });
    s.handleCommand({ type: 'set_unlock_all_levels', unlocked: false });
    assert.equal(s.savedProgress.maxUnlockedStageIndex, 3);
    assert.equal(s.savedProgress.stageIndex, 3);
    assert.equal(engine.isStageUnlocked(118, s.savedProgress), false);
    assert.equal(engine.loadProgress().maxUnlockedStageIndex, 3);
  } finally { globalThis.localStorage = previous; }
});
test('imported banks keep separate progress; reset maps restores original C64 progress', () => {
  const previous = globalThis.localStorage;
  globalThis.localStorage = memoryStorage();
  try {
    const original = engine.saveProgress({ ...engine.createDefaultProgress(),
      stageIndex: 4, maxUnlockedStageIndex: 4, score: 123, completedLevels: 4 });
    const s = editorScene();
    s.savedProgress = original;
    const imported = engine.cloneOriginalLevels();
    imported[0] = Array(64).fill(6);
    s.handleCommand({ type: 'editor_import_levels', levels: imported });
    assert.equal(s.savedProgress.maxUnlockedStageIndex, 0);
    engine.saveProgress({ ...s.savedProgress, stageIndex: 118, allLevelsUnlocked: true });
    s.handleCommand({ type: 'editor_reset_originals' });
    assert.deepEqual(s.levels, engine.cloneOriginalLevels());
    assert.deepEqual(s.savedProgress, original);
    assert.deepEqual(engine.loadProgress(), original);
    s.handleCommand({ type: 'editor_import_levels', levels: imported });
    assert.equal(s.savedProgress.allLevelsUnlocked, true);
    assert.equal(s.savedProgress.maxUnlockedStageIndex, 0);
  } finally { globalThis.localStorage = previous; }
});
test('timeout while playing an artificially unlocked stage does not unlock it permanently', () => {
  const previous = globalThis.localStorage;
  globalThis.localStorage = memoryStorage();
  try {
    const s = scene();
    Object.assign(s, { stageIndex: 118, lives: 3, drawHud() {},
      savedProgress: { ...engine.createDefaultProgress(), allLevelsUnlocked: true },
      isTestPlay: false, isBonus: false, playerName: 'PLAYER' });
    WozzleScene.prototype.handleTimeOut.call(s);
    assert.equal(engine.loadProgress().maxUnlockedStageIndex, 0);
  } finally { globalThis.localStorage = previous; }
});


test('shuffle holds each move for 160ms and leaves the final rotation time to settle', () => {
  const sequence = [...engine.scrambleFrames(Array(64).fill(3), () => 0.25)];
  for (let i = 0; i < sequence.length; i++) {
    if (i % 8 !== 0) {
      assert.equal(sequence[i].effects.length, 0);
      assert.strictEqual(sequence[i].board, sequence[i - 1].board);
    }
  }
  assert.deepEqual(sequence.at(-1).board, sequence[248].board);
});

test('CRT modes expose requested presets and COLOR is the initial default', () => {
  assert.deepEqual(engine.CRT_MODE_DEFAULTS, {
    color: { crtAntialiasing: false, crtRasterWidth: 1.4, crtIntensity: 0.70 },
    bw: { crtAntialiasing: true, crtRasterWidth: 1.9, crtIntensity: 0.95 },
    mono: { crtAntialiasing: false, crtRasterWidth: 1.0, crtIntensity: 0.45 },
  });
  assert.equal(engine.DEFAULT_SETTINGS.crtColorMode, 'color');
  for (const [key, value] of Object.entries(engine.CRT_MODE_DEFAULTS.color)) {
    assert.equal(engine.DEFAULT_SETTINGS[key], value);
  }
});

test('fast bonus timer and neighbor hints are enabled by default', () => {
  assert.equal(engine.DEFAULT_SETTINGS.authenticBonusSpeed, true);
  assert.equal(engine.DEFAULT_SETTINGS.showHints, true);
});


test('access code labels use playable level numbers, not progression indices including bonuses', () => {
  for (const entry of levels.ACCESS_CODES) {
    if (entry.isEditor) continue;
    const stage = levels.STAGE_PROGRESSION[entry.stageIndex];
    assert.equal(stage.kind, 'level');
    assert.equal(entry.label, `LEVEL ${stage.index + 1}`);
  }
});


test('shuffle applies all 256 neighbor-only selections with the same instant result', () => {
  const initial = Array.from({ length: 64 }, (_, i) => [1, 3, 7, 5][i % 4]);
  const randoms = Array.from({ length: 256 }, (_, i) => ((i * 37 + 11) % 256) / 256);
  let count = 0;
  const frames = [...engine.scrambleFrames(initial, () => randoms[count++])];
  assert.equal(count, 256);
  const expected = initial.slice();
  for (const rng of randoms) {
    const cell = Math.floor(rng * 64);
    engine.rotateNeighborsCW(expected, cell % 8, Math.floor(cell / 8));
  }
  assert.deepEqual(frames.at(-1).board, expected);
  assert.deepEqual(initial, Array.from({ length: 64 }, (_, i) => [1, 3, 7, 5][i % 4]));
  const savedRandom = Math.random;
  try {
    count = 0;
    Math.random = () => randoms[count++];
    assert.deepEqual(engine.scrambleBoard(initial), expected);
  } finally { Math.random = savedRandom; }
});

test('shuffle never rotates selected tile itself or clears matching bonus blocks', () => {
  const board = Array(64).fill(3);
  const first = engine.scrambleFrames(board, () => 0).next().value;
  assert.equal(first.board[0], 3);
  // Eight CW rotations cancel: do not force a different board or clear matches.
  assert.deepEqual(first.board, board);
  assert.deepEqual(first.effects, []);
});

test('in-game FIRE matches C64 $112F/$1174/$113E for every mask and cursor position', () => {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) for (let mask = 0; mask < 16; mask++) {
    const board = Array.from({ length: 64 }, (_, i) => i % 16);
    const cell = y * 8 + x;
    board[cell] = mask;
    const original = board.slice();
    const expected = board.slice();
    for (const [bit, nx, ny] of [[1, x, y - 1], [2, x + 1, y], [4, x, y + 1], [8, x - 1, y]]) {
      if ((mask & bit) && nx >= 0 && nx < 8 && ny >= 0 && ny < 8) {
        const i = ny * 8 + nx;
        expected[i] = ((board[i] << 1) | (board[i] >> 3)) & 15;
      }
    }
    expected[cell] = ((mask >> 1) | (mask << 3)) & 15;
    const result = engine.applyFireAction(board, x, y);
    assert.deepEqual(result.board, expected);
    assert.deepEqual(board, original);
  }
});
