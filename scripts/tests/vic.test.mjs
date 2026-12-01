// VIC-II details the original screens depend on, checked with tiny 6502 programs on a bare C64:
// the sprite sequencer (GAME OVER starfield re-triggers sprites 6/7 every 21 lines), the
// vertical border flip-flop / idle state (play screen opens the bottom border at line 249) and
// sprite DMA cycle stealing (CPU timing of the raster routines).
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helpers/tsload.mjs';

const { C64, SCREEN_W, PALETTES } = load('src/mechanicus/emu/c64.ts');
const { blendFrames } = load('src/mechanicus/graphics/frameBlend.ts');
const { sanitizeSettings, DEFAULT_SETTINGS } = load('src/mechanicus/settings.ts');

const FIRST_LINE = 19;
/** PALETTES are 0xRRGGBB, the frame buffer is 0xAABBGGRR. */
const abgr = (rgb) => (0xff000000 | ((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff)) >>> 0;

function bare(program) {
  const c = new C64('pepto');
  c.write(1, 0x35); // RAM + I/O
  c.ram.set(program, 0xc000);
  c.cpu.pc = 0xc000;
  c.cpu.i = 1;
  return c;
}
const px = (c, rasterLine, x) => c.frame[(rasterLine - FIRST_LINE) * SCREEN_W + x];

test('sprite DMA runs its 21 lines even when Y is rewritten to a passed line mid-sprite', () => {
  const c = bare([
    0x78, //             sei
    0xad, 0x12, 0xd0, // c001 lda $d012
    0xc9, 0x48, //       cmp #$48
    0xd0, 0xf9, //       bne c001
    0xa9, 0x30, //       lda #$30   ; Y moved above the raster while the sprite is displayed
    0x8d, 0x01, 0xd0, // sta $d001
    0xad, 0x12, 0xd0, // c00d lda $d012
    0xc9, 0xf0, //       cmp #$f0
    0xd0, 0xf9, //       bne c00d
    0xa9, 0x40, //       lda #$40
    0x8d, 0x01, 0xd0, // sta $d001
    0x4c, 0x01, 0xc0, // jmp c001
  ]);
  c.write(0xd011, 0x1b); c.write(0xd018, 0x14); c.write(0xd020, 6); c.write(0xd021, 0);
  c.write(0xd015, 0x01); c.write(0xd000, 0x80); c.write(0xd001, 0x40); c.write(0xd027, 1);
  c.ram[0x07f8] = 0xc0; c.ram.fill(0xff, 0x3000, 0x3000 + 63);
  c.runFrames(3);
  const white = abgr(PALETTES.pepto[1]);
  const rows = [];
  for (let L = FIRST_LINE; L < FIRST_LINE + 272; L++) {
    const row = c.frame.subarray((L - FIRST_LINE) * SCREEN_W, (L - FIRST_LINE + 1) * SCREEN_W);
    if (row.includes(white)) rows.push(L);
  }
  assert.equal(rows.length, 21, `sprite rows ${rows.join(',')}`);
  assert.equal(rows[20] - rows[0], 20, 'the 21 sprite lines are contiguous');
  assert.equal(rows[0], 0x41, 'display starts on the line after the Y match');
});

function borderProgram(openBorder) {
  return [
    0x78, //             sei
    0xad, 0x12, 0xd0, // c001 lda $d012
    0xc9, 0xf9, //       cmp #$f9   ; line 249
    0xd0, 0xf9, //       bne c001
    0xa9, openBorder ? 0x35 : 0x3b, // 24 rows + YSCROLL 5 (the play screen's trick), or unchanged
    0x8d, 0x11, 0xd0, // sta $d011
    0xad, 0x12, 0xd0, // c00d lda $d012
    0xc9, 0x10, //       cmp #$10
    0xd0, 0xf9, //       bne c00d
    0xa9, 0x3b, //       lda #$3b   ; bitmap, 25 rows, YSCROLL 3
    0x8d, 0x11, 0xd0, // sta $d011
    0x4c, 0x01, 0xc0, // jmp c001
  ];
}

for (const open of [false, true]) {
  test(`bottom border ${open ? 'opened at line 249: idle (black) bitmap below the last row' : 'closes at line 251 without the trick'}`, () => {
    const c = bare(borderProgram(open));
    c.write(0xd011, 0x3b); c.write(0xd018, 0x18); c.write(0xd020, 2); c.write(0xd021, 0);
    c.ram.fill(0xff, 0x2000, 0x2000 + 8000); // all pixels set
    c.ram.fill(0x11, 0x0400, 0x0400 + 1000); // white on white
    c.runFrames(3);
    const red = abgr(PALETTES.pepto[2]), white = abgr(PALETTES.pepto[1]), black = abgr(PALETTES.pepto[0]);
    assert.equal(px(c, 250, 200), white, 'last character row ends on line 250');
    assert.equal(px(c, 260, 10), red, 'side border is unaffected');
    assert.equal(px(c, 251, 200), open ? black : red);
    assert.equal(px(c, 280, 200), open ? black : red);
    assert.equal(px(c, 0x40, 200), white, 'top of the next frame displays normally');
  });
}

function cyclesPerFrame(spritesOn) {
  const c = bare([0x4c, 0x00, 0xc0]); // jmp *
  c.write(0xd011, 0x0b); // display off: no bad lines
  c.write(0xd015, spritesOn ? 0xff : 0);
  for (let s = 0; s < 8; s++) { c.write(0xd000 + 2 * s, 0x30 + 24 * s); c.write(0xd001 + 2 * s, 0x80); }
  c.runFrames(2);
  const t0 = c.cpu.cycles;
  c.runFrames(10);
  return (c.cpu.cycles - t0) / 10;
}

test('sprite DMA steals CPU cycles (8 sprites x 21 lines, 16-19 cycles per line)', () => {
  const free = cyclesPerFrame(false);
  const busy = cyclesPerFrame(true);
  assert.ok(Math.abs(free - 312 * 63) <= 3, `free ${free}`);
  const stolen = free - busy;
  // 16 fetch cycles + up to 3 BA lead-in cycles (the CPU may still write during those).
  assert.ok(stolen >= 21 * 16 && stolen <= 21 * 19 + 3, `stolen ${stolen}`);
});

test('frame blending mixes the last two frames by weight and copies identical pixels', () => {
  const prev = Uint32Array.from([0xff000000, 0xff123456, 0xffffffff]);
  const cur = Uint32Array.from([0xffffffff, 0xff123456, 0xff000000]);
  const out = new Uint32Array(3);
  blendFrames(prev, cur, 0, out); assert.deepEqual([...out], [...prev]);
  blendFrames(prev, cur, 1, out); assert.deepEqual([...out], [...cur]);
  blendFrames(prev, cur, 0.5, out);
  assert.equal(out[0], 0xff7f7f7f);
  assert.equal(out[1], 0xff123456);
  assert.equal(out[2], 0xff7f7f7f);
});

test('SMOOTH MOTION defaults on and is persisted as a boolean', () => {
  assert.equal(DEFAULT_SETTINGS.smoothMotion, true);
  assert.equal(sanitizeSettings({ smoothMotion: false }).smoothMotion, false);
  assert.equal(sanitizeSettings({ smoothMotion: 'yes' }).smoothMotion, true);
});
