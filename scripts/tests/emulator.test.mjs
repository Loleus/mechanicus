// The ORIGINAL Mechanicus machine code on the embedded C64: boot flow, the three tables and
// the trainer patches (verified by running the real game code).
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helpers/tsload.mjs';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { MechanicusMachine, TRAINER_PATCHES } = load('src/mechanicus/emu/mechanicusMachine.ts');
const { SCREEN_W, SCREEN_H } = load('src/mechanicus/emu/c64.ts');

function machine() {
  const m = new MechanicusMachine('pepto');
  m.persistHighscores = false;
  m.boot();
  return m;
}
const run = (m, n) => { for (let i = 0; i < n; i++) m.runFrame(); };

/** intro → menu → (select table) → playing */
function startTable(m, table) {
  run(m, 200);
  assert.equal(m.mode, 'intro');
  m.tap('SPACE', 6);
  run(m, 100);
  assert.equal(m.mode, 'menu');
  for (let guard = 0; m.selectedLevel !== table && guard < 6; guard++) { m.tap('F7', 6); run(m, 20); }
  assert.equal(m.selectedLevel, table);
  m.tap('SPACE', 6);
  run(m, 300);
  assert.equal(m.mode, 'playing');
}

const matches = (ram, addr, bytes) => bytes.every((b, i) => ram[addr + i] === b);

/** Calls a subroutine of the resident game code and returns when it RTSes. */
function callSub(m, addr) {
  const cpu = m.c64.cpu;
  const pc = cpu.pc, sp = cpu.sp;
  cpu.push(0xff); cpu.push(0xef); // RTS lands on $fff0
  cpu.pc = addr;
  for (let n = 0; cpu.pc !== 0xfff0; n++) { assert.ok(n < 100000, 'subroutine did not return'); cpu.step(); }
  cpu.pc = pc; cpu.sp = sp;
}

test('boots the original intro, menu and renders a full PAL frame', () => {
  const m = machine();
  run(m, 200);
  assert.equal(m.mode, 'intro');
  assert.equal(m.c64.frame.length, SCREEN_W * SCREEN_H);
  assert.ok(new Set(m.c64.frame).size > 2, 'intro shows graphics');
  m.tap('SPACE', 6);
  run(m, 100);
  assert.equal(m.mode, 'menu');
  assert.equal(m.players, 1);
  // F5 cycles players 1..4 in the original menu
  m.tap('F5', 6); run(m, 20);
  assert.equal(m.players, 2);
});

for (const table of [0, 1, 2]) {
  test(`table ${table + 1}: loads from the original data and contains every trainer target`, () => {
    const m = machine();
    startTable(m, table);
    const ram = m.c64.ram;
    const set = TRAINER_PATCHES[table];
    for (const p of [set.balls, set.time, set.timePenalty]) assert.ok(matches(ram, p.addr, p.original), `original bytes at $${p.addr.toString(16)}`);
    m.trainer = { infiniteBalls: true, infiniteTime: true };
    run(m, 2);
    for (const p of [set.balls, set.time, set.timePenalty]) assert.ok(matches(ram, p.addr, p.patched));
    m.trainer = { infiniteBalls: false, infiniteTime: false };
    run(m, 2);
    for (const p of [set.balls, set.time, set.timePenalty]) assert.ok(matches(ram, p.addr, p.original), 'trainer is reversible');
  });

  test(`table ${table + 1}: INFINITE TIME also cancels the 10 second penalty`, () => {
    for (const infiniteTime of [false, true]) {
      const m = machine();
      startTable(m, table);
      m.trainer.infiniteTime = infiniteTime;
      m.applyTrainers();
      const ram = m.c64.ram;
      // time-only phase ($2f), ball just lost ($35 = 1), 01:00 left
      Object.assign(ram, { 0x35: 1, 0x2f: 1, 0x2d: 3, 0x6c: 0x01, 0x6d: 0x00 });
      callSub(m, TRAINER_PATCHES[table].timePenalty.addr - 0x12);
      assert.deepEqual([ram[0x6c], ram[0x6d]], infiniteTime ? [0x01, 0x00] : [0x00, 0x50]);
    }
  });
}

/** Plays table 1 (launching every ball with F1) and reports ball losses. */
function play(m, frames, onStep) {
  let losses = 0;
  m.c64.traps.set(TRAINER_PATCHES[0].balls.addr - 4, () => { losses++; });
  for (let f = 0; f < frames; f += 50) {
    if (m.c64.ram[0x51] === 0xbf && m.c64.ram[0x52] === 0xa4) m.tap('F1', 6);
    run(m, 50);
    onStep?.();
  }
  return losses;
}

test('INFINITE BALLS: lost balls are not deducted (table 1, real gameplay)', () => {
  const off = machine();
  startTable(off, 0);
  const lossesOff = play(off, 3000);
  assert.ok(lossesOff >= 1);
  assert.ok(off.c64.ram[0x1f87] < 3 || off.mode !== 'playing', 'without trainer balls run out');

  const on = machine();
  startTable(on, 0);
  on.trainer.infiniteBalls = true;
  let min = 3;
  const lossesOn = play(on, 3000, () => { min = Math.min(min, on.c64.ram[0x1f87]); });
  assert.ok(lossesOn >= 2, `balls were lost (${lossesOn})`);
  assert.equal(min, 3);
  assert.equal(on.mode, 'playing');
});

test('menu: the line under the copyright text is clean (charset switch lands in the border)', () => {
  const m = machine();
  run(m, 150); m.tap('SPACE', 6); run(m, 150);
  assert.equal(m.mode, 'menu');
  // Raster line 202 = last pixel row of the copyright line; the IRQ switches to the multicolor
  // logo charset at the very end of that line. Before the fix it showed a row of garbage.
  const y = 183;
  let lit = 0;
  for (let x = 0; x < SCREEN_W; x++) if ((m.c64.frame[y * SCREEN_W + x] & 0xffffff) !== (m.c64.frame[0] & 0xffffff)) lit++;
  assert.ok(lit < 16, `garbage pixels on line 202: ${lit}`);
});

test('menu switches from the UI behave like F1/F3/F5/F7 of the original menu', () => {
  const m = machine();
  run(m, 150); m.tap('SPACE', 6); run(m, 100);
  assert.deepEqual([m.music, m.fx, m.players, m.selectedLevel], [true, true, 1, 0]);
  // keys of the original menu
  m.tap('F1', 6); run(m, 40); assert.equal(m.music, false); // menu re-enables music only after the fade-out
  m.tap('F1', 6); run(m, 20); assert.equal(m.music, true);
  m.tap('F3', 6); run(m, 20); assert.equal(m.fx, false);
  m.setFx(true); run(m, 5); assert.equal(m.fx, true);
  // UI setters drive the very same flags; the menu IRQ draws the matching icons (sprite pointers)
  assert.ok(m.setPlayers(3));
  assert.ok(m.setTable(2));
  m.setMusic(false);
  run(m, 5);
  assert.deepEqual([...m.c64.ram.subarray(0xcff8, 0xcffc)], [0x67, 0x6a, 0x6d, 0x71]);
  assert.equal(m.players, 3);
  assert.equal(m.selectedLevel, 1);
  m.tap('F5', 6); run(m, 20); assert.equal(m.players, 4); // keys keep working afterwards
});

test('FX off silences the table, FX on restores it immediately during play', () => {
  const m = machine();
  run(m, 150); m.tap('SPACE', 6); run(m, 100);
  m.setFx(false);
  run(m, 5);
  m.tap('SPACE', 6);
  run(m, 300);
  assert.equal(m.mode, 'playing');
  const volumes = () => { const v = new Set(); for (let i = 0; i < 50; i++) { const w = m.runFrame(); for (let j = 0; j < w.length; j += 2) if (w[j] === 0x18) v.add(w[j + 1] & 15); } return [...v]; };
  assert.deepEqual(volumes(), [0]);
  m.setFx(true);
  assert.deepEqual(volumes(), [15]);
  assert.equal(m.setPlayers(2), false, 'players can only change in the menu');
});

test('two players take turns on the table', () => {
  const m = machine();
  run(m, 150); m.tap('SPACE', 6); run(m, 100);
  m.setPlayers(2);
  m.tap('SPACE', 6); run(m, 300);
  const seen = new Set();
  for (let f = 0; f < 2500 && seen.size < 2; f += 50) {
    if (m.c64.ram[0x51] === 0xbf && m.c64.ram[0x52] === 0xa4) m.tap('F1', 6);
    run(m, 50);
    if (m.mode === 'playing') seen.add(m.c64.ram[0x1f86]);
  }
  assert.deepEqual([...seen].sort(), [0, 1]);
});
