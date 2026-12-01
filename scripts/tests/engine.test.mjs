import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load } from './helpers/tsload.mjs';
import { translate } from '../../tools/recomp.mjs';

const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { ScreenRenderer, SCREEN_W, SCREEN_H } = load('src/mechanicus/graphics/screenRenderer.ts');
const { GameMemory } = load('src/mechanicus/logic/memory.ts');

/** Engine in the title menu, without browser storage. */
function newEngine(opts = {}) {
  return new MechanicusEngine({ start: 'menu', highscores: null, ...opts });
}

/** Starts a table (the same entry SPACE reaches after the menu countdown). */
function startTable(table, trainer = {}) {
  const e = newEngine();
  e.trainer = { infiniteBalls: false, infiniteTime: false, ...trainer };
  e.setTable(table);
  e.step();
  e.startTable();
  assert.equal(e.mode, 'playing');
  assert.equal(e.table, table - 1);
  return e;
}

function steps(e, n) {
  for (let i = 0; i < n; i++) e.step();
}

function tapKey(e, k, hold = 3) {
  e.keyDown(k);
  steps(e, hold);
  e.keyUp(k);
  steps(e, 3);
}

function run(e, frames, each) {
  for (let f = 0; f < frames && e.mode === 'playing'; f++) {
    each?.(f);
    e.step();
  }
}

/** Launches at frame 100 and drops the ball into the outlane at frame 350. */
function loseOneBall(e) {
  const m = e.mem.m;
  run(e, 900, (f) => {
    if (f === 100) e.keyDown('F1');
    if (f === 104) e.keyUp('F1');
    if (f === 350) m[0x52] = 0xce;
  });
}

test('generated table logic is plain TypeScript (no CPU interpreter in the game)', () => {
  const dir = 'src/mechanicus/logic/generated';
  for (const f of ['table1.ts', 'table2.ts', 'table3.ts', 'music.ts', 'menu.ts', 'highscores.ts']) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.match(src, /export function bind(Table\d|Music|Menu|Highscores)\(bus: GameMemory\)/);
    assert.doesNotMatch(src, /opcode|fetch\(|decode/i);
  }
  assert.equal(fs.existsSync('src/mechanicus/emu'), false, 'no emulator sources');
});

test('all three tables run, launch the ball and score (about 0.1 ms per frame)', () => {
  for (let t = 1; t <= 3; t++) {
    const e = startTable(t);
    const m = e.mem.m;
    const rest = [m[0x51], m[0x52]];
    const t0 = performance.now();
    let moved = false;
    run(e, 600, (f) => {
      if (f === 100) e.keyDown('F1');
      if (f === 104) e.keyUp('F1');
      if (f > 110 && (m[0x51] !== rest[0] || m[0x52] !== rest[1])) moved = true;
    });
    const ms = (performance.now() - t0) / 600;
    assert.ok(moved, `table ${t}: ball left the launcher`);
    assert.ok(ms < 2, `table ${t}: ${ms.toFixed(3)} ms per frame`);
    assert.ok(e.bands.length >= 5, 'raster bands recorded');
  }
});

test('a key press reaches the game in the very next frame (no input buffering)', () => {
  const e = startTable(1);
  run(e, 120);
  assert.equal(e.mem.m[0x5f], 0, 'left flipper down');
  e.keyDown('LSHIFT');
  e.step();
  assert.ok(e.mem.m[0x5f] > 0, 'left flipper moves in the same frame the key went down');
  e.keyUp('LSHIFT');
  e.keyDown('RSHIFT');
  e.step();
  assert.ok(e.mem.m[0x60] > 0, 'right flipper moves immediately');
});

test('losing a ball costs a ball; INFINITE BALLS keeps the counter', () => {
  for (let t = 1; t <= 3; t++) {
    const plain = startTable(t);
    loseOneBall(plain);
    assert.equal(plain.mem.m[0x1f87], 2, `table ${t}: 3 -> 2 balls`);
    const cheat = startTable(t, { infiniteBalls: true });
    loseOneBall(cheat);
    assert.equal(cheat.mem.m[0x1f87], 3, `table ${t}: trainer keeps 3 balls`);
  }
});

test('INFINITE TIME stops the per-second countdown of the time mode', () => {
  for (const infiniteTime of [false, true]) {
    const e = startTable(1, { infiniteTime });
    run(e, 50);
    const m = e.mem.m;
    m[0x2f] = 1; // time mode
    m[0x6c] = 0x01; // 1:00
    m[0x6d] = 0x00;
    run(e, 160);
    if (infiniteTime) assert.deepEqual([m[0x6c], m[0x6d]], [0x01, 0x00]);
    else assert.ok(m[0x6c] === 0x00 && m[0x6d] >= 0x55 && m[0x6d] <= 0x57, `time ${m[0x6c].toString(16)}:${m[0x6d].toString(16)}`);
  }
});

test('last ball lost -> original GAME OVER / highscore screen, then back to the menu', () => {
  const e = startTable(1);
  e.mem.m[0x1f87] = 1;
  loseOneBall(e);
  assert.equal(e.mode, 'highscores');
  steps(e, 400);
  assert.equal(e.mode, 'menu', 'score too low for the best ten: GAME OVER times out to the menu');
});

test('a best-ten score asks for the name (typed with the C64 keys) and is saved', () => {
  let saved = null;
  const e = newEngine({ highscores: { load: () => null, save: (b) => { saved = b; } } });
  e.step();
  e.startTable();
  const m = e.mem.m;
  run(e, 900, (f) => {
    if (f === 100) e.keyDown('F1');
    if (f === 104) e.keyUp('F1');
    // 0020xxxx points (first place) once the last ball is gone (no replay balls any more).
    if (f > 350 && m[0x1f87] === 0) m[0x1f8f] = 0x20;
    if (f === 350) {
      m[0x1f87] = 1; // last ball
      m[0x52] = 0xce; // into the outlane
    }
  });
  assert.equal(e.mode, 'highscores');
  for (let i = 0; i < 300 && !e.nameEntry; i++) e.step();
  assert.equal(e.nameEntry, true);
  for (const k of ['A', 'B', 'C']) tapKey(e, k);
  tapKey(e, 'RETURN');
  steps(e, 60);
  assert.equal(e.mode, 'menu');
  assert.ok(saved, 'highscores stored');
  const at = Buffer.from(saved).indexOf(Buffer.from([1, 2, 3, 32]));
  assert.ok(at >= 0 && at < 8, 'name ABC (screen codes) in the first entry');
  const again = newEngine({ highscores: { load: () => saved, save() {} } });
  assert.deepEqual([...again.mem.m.slice(0xfdd2 + at, 0xfdd2 + at + 3)], [1, 2, 3], 'loaded on the next start');
});

test('intro: plays first, SPACE / RESTORE slides it out into the title menu; I shows it again', () => {
  const e = new MechanicusEngine({ highscores: null });
  assert.equal(e.mode, 'intro');
  steps(e, 60);
  e.restoreKey();
  steps(e, 80);
  assert.equal(e.mode, 'menu');
  tapKey(e, 'I');
  assert.equal(e.mode, 'intro');
  steps(e, 30);
  tapKey(e, 'SPACE');
  steps(e, 80);
  assert.equal(e.mode, 'menu');
});

test('H in the title menu shows the original best ten; SPACE returns', () => {
  const e = newEngine();
  steps(e, 10);
  tapKey(e, 'H');
  steps(e, 200);
  assert.equal(e.mode, 'highscores');
  assert.ok(e.bands.length > 100, 'starfield raster bands');
  e.restoreKey();
  steps(e, 120); // the original fades the music out first
  assert.equal(e.mode, 'menu');
});

test('a click / Esc right after opening the highscores closes them as soon as the original allows', () => {
  const e = newEngine();
  steps(e, 10);
  tapKey(e, 'H');
  for (let i = 0; i < 100 && e.mode !== 'highscores'; i++) e.step();
  assert.equal(e.mode, 'highscores');
  e.restoreKey(); // still printing the list
  steps(e, 300);
  assert.equal(e.mode, 'menu');
});

test('SPACE in the title menu starts the selected table after the original countdown', () => {
  const e = newEngine();
  e.setTable(3);
  steps(e, 10);
  e.keyDown('SPACE'); steps(e, 3); e.keyUp('SPACE');
  steps(e, 120);
  assert.equal(e.mode, 'playing');
  assert.equal(e.table, 2);
});

test('the title page cycles the original texts plus the new KEYS page', () => {
  const e = newEngine();
  const seen = new Set();
  for (let i = 0; i < 2400; i++) {
    e.step();
    const row = String.fromCharCode(...e.mem.m.slice(0xcd18, 0xcd18 + 480).map((c) => (c & 0x3f) < 27 ? (c & 0x3f) + 64 : (c & 0x3f)));
    if (/THE KEYS/.test(row)) seen.add('keys');
    if (/CREDITS/.test(row)) seen.add('credits');
    if (/WELCOME/.test(row)) seen.add('welcome');
  }
  assert.deepEqual([...seen].sort(), ['credits', 'keys', 'welcome']);
});

test('RESTORE (Esc) leaves the table to the menu', () => {
  const e = startTable(2);
  run(e, 60);
  e.restoreKey();
  run(e, 5);
  assert.equal(e.mode, 'menu');
});

test('sound switches start OFF; menu keys F1/F3/F5/F7 switch music, FX, players and table', () => {
  const e = newEngine();
  assert.equal(e.music, false);
  assert.equal(e.fx, false);
  const tap = (k) => { e.keyDown(k); e.step(); e.keyUp(k); e.step(); };
  tap('F1'); assert.equal(e.music, true);
  tap('F3'); assert.equal(e.fx, true);
  tap('F5'); assert.equal(e.players, 2);
  tap('F7'); assert.equal(e.table, 1);
  tap('F7'); tap('F7'); assert.equal(e.table, 0);
});

test('original music player: menu tune plays, MUSIC OFF mutes it, table FX play in game', () => {
  const e = newEngine();
  e.setMusic(true);
  e.setFx(true);
  const regs = (frames) => {
    const seen = new Map();
    for (let i = 0; i < frames; i++) {
      const w = e.step();
      for (let j = 0; j < w.length; j += 2) {
        if (!seen.has(w[j])) seen.set(w[j], new Set());
        seen.get(w[j]).add(w[j + 1]);
      }
    }
    return seen;
  };
  const menu = regs(200);
  assert.ok(menu.has(0x00) && menu.get(0x00).size > 8, 'menu tune changes voice 1 frequency');
  assert.ok([...menu.get(0x18)].some((v) => (v & 0x0f) === 0x0f), 'menu tune at full volume');
  e.setMusic(false);
  const off = regs(20);
  assert.ok([...off.get(0x18)].every((v) => (v & 0x0f) === 0), 'MUSIC OFF sets volume 0');
  e.setMusic(true);
  e.startTable();
  assert.equal(e.mode, 'playing');
  let writes = 0;
  for (let i = 0; i < 150; i++) {
    if (i % 30 === 0) e.keyDown('LSHIFT');
    if (i % 30 === 5) e.keyUp('LSHIFT');
    writes += e.step().length;
  }
  assert.ok(writes > 100, 'table sound effects write the SID');
});

test('as in the original: the table has no music, only FX; their volume follows FX alone', () => {
  for (const [music, fx, vol] of [[true, false, 0], [false, true, 15], [true, true, 15]]) {
    const e = newEngine();
    e.setMusic(music);
    e.setFx(fx);
    e.step();
    e.startTable();
    steps(e, 5);
    assert.equal(e.mem.m[0x1511], vol, `MUSIC ${music} FX ${fx}`);
  }
});

test('renderer draws the table playfield and the lower-border message from another bank', () => {
  const e = startTable(1);
  run(e, 80);
  const r = new ScreenRenderer();
  r.render(e.screenMem, e.colorRam, e.bands);
  assert.equal(r.frame.length, SCREEN_W * SCREEN_H);
  const black = r.frame[0];
  let lit = 0;
  for (let i = 0; i < r.frame.length; i++) if (r.frame[i] !== black) lit++;
  assert.ok(lit > 20000, `playfield pixels: ${lit}`);
  // "GET READY PLAYER 1" lives in the opened lower border (raster lines 252-270)
  let msg = 0;
  for (let y = 252 - 19; y < 270 - 19; y++) for (let x = 100; x < 300; x++) if (r.frame[y * SCREEN_W + x] !== black) msg++;
  assert.ok(msg > 200, `message pixels: ${msg}`);
  assert.ok(e.bands.some((b) => b.bank === 0) && e.bands.some((b) => b.bank === 1), 'two video banks per frame');
});

test('translator: BCD arithmetic, overlapping `bit` skip and patched operands', () => {
  // $c000: sed / lda #$19 / clc / adc #$01 / sta $10 / cld
  //        lda #$01 / .byte $2c (bit $02a9 skips `lda #$02`) / sta $11
  //        lda $c020 (operand patched at run time) / sta $12 / rts
  const prog = [0xf8, 0xa9, 0x19, 0x18, 0x69, 0x01, 0x85, 0x10, 0xd8,
    0xa9, 0x01, 0x2c, 0xa9, 0x02, 0x85, 0x11,
    0xa9, 0x34, 0x8d, 0x16, 0xc0, 0xad, 0x20, 0xc0, 0x85, 0x12, 0x60];
  const mem = new Uint8Array(0x10000);
  mem.set(prog, 0xc000);
  mem[0xc020] = 0x77;
  mem[0xc034] = 0x55;
  const { ts } = translate({ mem, roots: [0xc000], inRange: (a) => a >= 0xc000 && a < 0xc020, exportName: 'bindT', header: 'test' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recomp-'));
  fs.mkdirSync(path.join(dir, 'gen'));
  fs.writeFileSync(path.join(dir, 'gen', 't.ts'), ts.replace("from '../memory'", `from '${path.resolve('src/mechanicus/logic/memory.ts')}'`));
  const { bindT } = load(path.join(dir, 'gen', 't.ts'));
  const gm = new GameMemory();
  gm.m.set(mem);
  gm.install(bindT(gm));
  gm.call(0xc000);
  assert.equal(gm.m[0x10], 0x20, 'BCD 19 + 1 = 20');
  assert.equal(gm.m[0x11], 0x01, 'bit trick skipped lda #$02');
  assert.equal(gm.m[0x12], 0x55, 'self-modified operand ($c020 -> $c034) is honoured');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('HD material map matches the classic frame and does not change it', () => {
  const { LAYER_BORDER, LAYER_FLOOR, LAYER_SPRITE } = load('src/mechanicus/graphics/screenRenderer.ts');
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  for (let i = 0; i < 50; i++) e.step();
  e.setTable(1); e.startTable();
  for (let i = 0; i < 100; i++) e.step();
  const plain = new ScreenRenderer();
  plain.render(e.screenMem, e.colorRam, e.bands);
  const hd = new ScreenRenderer();
  hd.hdMapEnabled = true;
  hd.render(e.screenMem, e.colorRam, e.bands);
  assert.deepEqual(Array.from(hd.frame), Array.from(plain.frame), 'the HD map must not alter the classic picture');
  const m = hd.hdMap;
  assert.equal(m.length, SCREEN_W * SCREEN_H * 4);
  const layers = new Set();
  let mismatched = 0;
  for (let p = 0; p < SCREEN_W * SCREEN_H; p++) {
    layers.add(m[p * 4 + 1]);
    assert.ok(m[p * 4] < 16);
    // Every pixel's colour index reproduces the classic colour (except black floor sentinel pixels).
    if (hd.palette[m[p * 4]] !== hd.frame[p] && m[p * 4] !== 0) mismatched++;
  }
  assert.ok(layers.has(LAYER_BORDER) && layers.has(LAYER_FLOOR) && layers.has(LAYER_SPRITE));
  assert.equal(mismatched, 0);
});
