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

/** Starts a table and launches the ball (F1 = full power) once the table is ready. */
function startTable(table, trainer = {}) {
  const e = new MechanicusEngine();
  e.trainer = { infiniteBalls: false, infiniteTime: false, ...trainer };
  e.setTable(table);
  e.keyDown('SPACE');
  e.step(); // menu: SPACE starts the table
  e.keyUp('SPACE');
  assert.equal(e.mode, 'playing');
  return e;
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
  for (const f of ['table1.ts', 'table2.ts', 'table3.ts', 'music.ts']) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.match(src, /export function bind(Table\d|Music)\(bus: GameMemory\)/);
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

test('last ball lost -> game over screen with the score, SPACE returns to the menu', () => {
  const e = startTable(1);
  e.mem.m[0x1f87] = 1;
  loseOneBall(e);
  run(e, 400);
  assert.equal(e.mode, 'gameover');
  assert.equal(e.lastResults.length, 1);
  assert.match(e.lastResults[0].score, /^\d{8}$/);
  e.keyDown('SPACE');
  e.step();
  assert.equal(e.mode, 'menu');
});

test('RESTORE (Esc) leaves the table to the menu', () => {
  const e = startTable(2);
  run(e, 60);
  e.restoreKey();
  run(e, 5);
  assert.equal(e.mode, 'menu');
});

test('menu keys F1/F3/F5/F7 switch music, FX, players and table', () => {
  const e = new MechanicusEngine();
  const tap = (k) => { e.keyDown(k); e.step(); e.keyUp(k); e.step(); };
  tap('F1'); assert.equal(e.music, false);
  tap('F3'); assert.equal(e.fx, false);
  tap('F5'); assert.equal(e.players, 2);
  tap('F7'); assert.equal(e.table, 1);
  tap('F7'); tap('F7'); assert.equal(e.table, 0);
});

test('original music player: menu tune plays, MUSIC OFF mutes it, table FX play in game', () => {
  const e = new MechanicusEngine();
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
  e.keyDown('SPACE'); e.step(); e.keyUp('SPACE');
  assert.equal(e.mode, 'playing');
  let writes = 0;
  for (let i = 0; i < 150; i++) {
    if (i % 30 === 0) e.keyDown('LSHIFT');
    if (i % 30 === 5) e.keyUp('LSHIFT');
    writes += e.step().length;
  }
  assert.ok(writes > 100, 'table sound effects write the SID');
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
