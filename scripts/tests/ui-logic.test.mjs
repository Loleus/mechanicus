import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helpers/tsload.mjs';

const { C64_KEYS } = load('src/mechanicus/input/c64Keys.ts');
const { mapKeyboardCode, mapSpecialCode } = load('src/mechanicus/input/keyboardMap.ts');
const { computeScreenLayout, FULL_BORDER, TRIMMED_BORDER } = load('src/mechanicus/phaser/screenLayout.ts');
const { sanitizeSettings, DEFAULT_SETTINGS, CRT_MODE_DEFAULTS } = load('src/mechanicus/settings.ts');
const { mechanicusBridge } = load('src/mechanicus/phaser/MechanicusBridge.ts');

const CODES = [
  'Space', 'Enter', 'Backspace', 'ShiftLeft', 'ShiftRight', 'F1', 'F2', 'F3', 'F5', 'F7', 'F8', 'Backquote', 'Tab',
  'Home', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Semicolon', 'Quote', 'Backslash', 'Comma', 'Period',
  'Slash', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyA', 'KeyZ', 'Digit0', 'Numpad9',
];

test('every mapped PC key resolves to a real C64 matrix key in every mode', () => {
  for (const mode of ['menu', 'gameover', 'playing']) {
    for (const code of CODES) {
      const keys = mapKeyboardCode(code, mode);
      assert.ok(keys && keys.length, `${code} in ${mode}`);
      for (const k of keys) assert.ok(k in C64_KEYS, `${k} exists in the matrix`);
    }
  }
});

test('table controls: both SHIFTs are flippers, F1 launches, SPACE nudges, Esc = RESTORE', () => {
  assert.deepEqual(mapKeyboardCode('ShiftLeft', 'playing'), ['LSHIFT']);
  assert.deepEqual(mapKeyboardCode('ShiftRight', 'playing'), ['RSHIFT']);
  assert.deepEqual(mapKeyboardCode('ArrowLeft', 'playing'), ['LSHIFT']);
  assert.deepEqual(mapKeyboardCode('ArrowRight', 'playing'), ['RSHIFT']);
  assert.deepEqual(mapKeyboardCode('ArrowUp', 'playing'), ['F1']);
  assert.deepEqual(mapKeyboardCode('ArrowDown', 'playing'), ['SPACE']);
  // outside a table letters stay letters
  assert.deepEqual(mapKeyboardCode('KeyZ', 'menu'), ['Z']);
  assert.equal(mapSpecialCode('Escape'), 'restore');
  assert.equal(mapKeyboardCode('F9', 'playing'), null); // reserved for pause
});

test('screen layout keeps square pixels, fills the full height (no top border) and honours reserved bars', () => {
  assert.deepEqual(TRIMMED_BORDER, { cropX: 32, cropY: 32, width: 320, height: 223 });
  const a = computeScreenLayout(1450, 960, TRIMMED_BORDER); // 4.3x: no shrinking to 4x
  assert.ok(Math.abs(a.height - 960) < 1e-9 && a.y === 0);
  const hd = computeScreenLayout(1920, 1080, TRIMMED_BORDER);
  assert.ok(Math.abs(hd.height - 1080) < 1e-9);
  const exact = computeScreenLayout(1280, 892, TRIMMED_BORDER); // exactly 4x
  assert.equal(exact.scale, 4);
  const b = computeScreenLayout(390, 844, FULL_BORDER, 44, 200);
  assert.ok(b.width <= 390 && b.y >= 44 && b.y + b.height <= 844 - 200);
  const c = computeScreenLayout(1000, 700, FULL_BORDER);
  assert.ok(c.scale > 2.5 && c.scale < 2.6); // no snap: 2 would lose too much
});

test('settings are sanitised; sound never starts enabled', () => {
  const s = sanitizeSettings({ soundEnabled: true, palette: 'bogus', crtIntensity: 7, trainer: { infiniteBalls: true } });
  assert.equal(s.soundEnabled, false);
  assert.equal(s.palette, DEFAULT_SETTINGS.palette);
  assert.equal(s.crtIntensity, 1);
  assert.deepEqual(s.trainer, { infiniteBalls: true, infiniteTime: false });
  assert.deepEqual(Object.keys(CRT_MODE_DEFAULTS).sort(), ['bw', 'color', 'mono']);
});

test('bridge replays pause/reserved state to a scene that subscribes late', () => {
  mechanicusBridge.send({ type: 'set_reserved', top: 44, bottom: 120 });
  mechanicusBridge.send({ type: 'set_paused', paused: true });
  mechanicusBridge.send({ type: 'tap_key', key: 'SPACE' });
  const got = [];
  const off = mechanicusBridge.onCommand((c) => got.push(c.type));
  off();
  assert.deepEqual(got.sort(), ['set_paused', 'set_reserved']);
  mechanicusBridge.send({ type: 'set_paused', paused: false });
});

test('visual style setting defaults to the classic C64 picture and only accepts c64/hd', () => {
  assert.equal(DEFAULT_SETTINGS.visualStyle, 'c64');
  assert.equal(sanitizeSettings({ visualStyle: 'hd' }).visualStyle, 'hd');
  assert.equal(sanitizeSettings({ visualStyle: 'bogus' }).visualStyle, 'c64');
  assert.equal(sanitizeSettings({}).visualStyle, 'c64');
});

test('HD themes cover every screen and build a complete material LUT', () => {
  const { HD_THEMES, buildThemeLut, LUT_W, LUT_H, LUT_ROWS, THEME_INTRO, THEME_MENU, THEME_SCORES, THEME_TABLE1 } =
    load('src/mechanicus/graphics/hdThemes.ts');
  assert.equal(HD_THEMES.length, 6);
  assert.deepEqual([THEME_INTRO, THEME_MENU, THEME_SCORES, THEME_TABLE1], [0, 1, 2, 3]);
  for (const th of HD_THEMES) assert.equal(th.materials.length, 16, th.name);
  const lut = buildThemeLut();
  assert.equal(LUT_W, 16);
  assert.equal(LUT_H, HD_THEMES.length * LUT_ROWS);
  assert.equal(lut.length, LUT_W * LUT_H * 4);
  // The three tables are distinct repaints, not one recoloured theme.
  const row = (t) => Array.from(lut.slice(t * LUT_ROWS * LUT_W * 4, (t * LUT_ROWS + 1) * LUT_W * 4)).join(',');
  assert.notEqual(row(THEME_TABLE1), row(THEME_TABLE1 + 1));
  assert.notEqual(row(THEME_TABLE1 + 1), row(THEME_TABLE1 + 2));
});

test('HD art line keys map every screen of the painting baseline', () => {
  const { HD_ART_LINE_KEYS } = load('src/mechanicus/graphics/hdArtData.ts');
  assert.deepEqual(Object.keys(HD_ART_LINE_KEYS).sort(),
    ['intro', 'menu', 'scores', 'table1', 'table2', 'table3']);
  for (const [name, keys] of Object.entries(HD_ART_LINE_KEYS)) {
    assert.equal(keys.length, 272, `${name}: one entry per raster line`);
    const active = keys.filter((k) => k >= 0);
    assert.ok(active.length >= 190, `${name}: display lines are mapped (${active.length})`);
    assert.equal(new Set(active).size, active.length, `${name}: a video line belongs to one raster line`);
  }
});
