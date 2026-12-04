#!/usr/bin/env node
/* Generuje dane i logikę natywnego portu z oryginalnych plików asm/ (Mechanicus [GP] + LEVEL 1-3).

   Użycie:  npm run data      (wymaga python3 — asembler tools/asm2bin.py)

   Wynik:
   - src/mechanicus/data/mechanicusBinary.ts
       * obraz pamięci programu głównego w układzie z czasu gry (odtwarzacz muzyki $1000-$1bff,
         dane menu $b300+, zestaw znaków $ca00 ...),
       * trzy ROZPAKOWANE plansze ($1c00-...) — rozpakowane natywnym dekompresorem tools/depack.mjs,
       * zestaw znaków menu ($ca00-$cbff) używany przez interfejs React.
   - src/mechanicus/logic/generated/table1..3.ts, music.ts
       * procedury oryginalnego kodu przetłumaczone 1:1 na funkcje TypeScript (tools/recomp.mjs).
   Dane są kompresowane deflate i kodowane base64, więc build jednoplikowy działa offline. */
import { deflateSync } from 'fflate';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { depack } from './depack.mjs';
import { translate } from './recomp.mjs';
import { OPCODES, SIZE } from './recomp-opcodes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mechanicus-data-'));

function assemble(name) {
  const out = path.join(TMP, `${name.replace(/[^A-Z0-9]/gi, '')}.bin`);
  const run = spawnSync('python3', [path.join(ROOT, 'tools', 'asm2bin.py'), path.join(ROOT, 'asm', `${name}.asm`), out], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`asm2bin ${name}: ${run.stderr || run.stdout}`);
  return { img: fs.readFileSync(out), cov: fs.readFileSync(`${out}.cov`) };
}

const b64 = (bytes) => Buffer.from(deflateSync(bytes, { level: 9 })).toString('base64');
const wrap = (s) => s.match(/.{1,120}/g).map((l) => `  '${l}'`).join(' +\n');

const GP_START = 0x07d4;
const GP_END = 0xfff5;
const gp = assemble('MECHANICUS [GP]');
const gpBytes = new Uint8Array(GP_END - GP_START + 1);
for (let a = GP_START; a <= GP_END; a++) gpBytes[a - GP_START] = gp.cov[a] ? gp.img[a] : 0;

const packed = [];
for (let n = 1; n <= 3; n++) {
  const { img, cov } = assemble(`LEVEL ${n} `);
  let end = 0xffff;
  while (end > 0x2000 && !cov[end]) end--;
  packed.push(new Uint8Array(img.subarray(0x2000, end + 1)));
}

// Memory layout while a table runs: GP image, its resident part copied from $4400 to $0400.
const runtime = new Uint8Array(0x10000);
runtime.set(gpBytes, GP_START);
runtime.copyWithin(0x0400, 0x4400, 0x4c00);

// Unpacked table images and their sizes (the decruncher header holds the destination range).
const TABLE_END = [0xab47, 0xa8f7, 0xa6d7];
const tables = packed.map((p, i) => {
  const mem = runtime.slice();
  mem.set(p, 0x1c00);
  depack(mem, 0x1c);
  return mem.slice(0x1c00, TABLE_END[i] + 1);
});

// ---- translated code -------------------------------------------------------------------
const TRAINERS = [
  { balls: 0x2a9d, time: 0x2dcc, penalty: 0x27d9 },
  { balls: 0x2a4b, time: 0x2d30, penalty: 0x27b0 },
  { balls: 0x2a8c, time: 0x2d7c, penalty: 0x27d8 },
];
const genDir = path.join(ROOT, 'src', 'mechanicus', 'logic', 'generated');
fs.mkdirSync(genDir, { recursive: true });
const tableInfo = [];
tables.forEach((img, i) => {
  const mem = runtime.slice();
  mem.set(img, 0x1c00);
  if (mem[0x1c00] !== 0x4c) throw new Error('table entry $1c00 is not a jmp');
  const mainLoop = mem[0x1c01] | (mem[0x1c02] << 8);
  // NMI (RESTORE) handler: lda #lo / sta $0318 / sta $fffa / lda #hi
  let nmi = -1;
  for (let a = 0x1c00; a < 0x4000; a++) {
    if (mem[a] === 0xa9 && mem[a + 2] === 0x8d && mem[a + 3] === 0x18 && mem[a + 4] === 0x03
      && mem[a + 5] === 0x8d && mem[a + 6] === 0xfa && mem[a + 7] === 0xff && mem[a + 8] === 0xa9) {
      nmi = mem[a + 1] | (mem[a + 9] << 8);
      break;
    }
  }
  if (nmi < 0) throw new Error(`table ${i + 1}: NMI handler not found`);
  const t = TRAINERS[i];
  const expectSbc = mem[t.balls] === 0xe9 && mem[t.balls + 1] === 0x01;
  const expectJsr = mem[t.time] === 0x20 && mem[t.penalty] === 0x20;
  if (!expectSbc || !expectJsr) throw new Error(`table ${i + 1}: trainer patch points moved`);
  // ---- Matter.js physics guards --------------------------------------------------------
  // The port can hand the ball to a Matter.js simulation (settings.matterPhysics). While
  // `(globalThis as any).__matter` is set, the original ball mover / gravity and the
  // scripted flipper kicks must not touch the ball — Matter owns its motion; the scene
  // feeds positions back into $51/$52 and mirrors launch/kick velocity out of $57/$58.
  // The three LEVEL builds place the routines at different addresses, so locate them by
  // signature: a run of >=4 identical consecutive `jsr mover` in the frame handler
  // followed by `jsr gravity`; the flipper kicks are `lda $4b / jmp <response>` (4 sites).
  const moverRuns = [];
  for (let a = 0x1c00; a + 21 < 0x4000; a++) {
    if (mem[a] !== 0x20) continue;
    const target = mem[a + 1] | (mem[a + 2] << 8);
    let k = 1;
    while (k < 8 && mem[a + 3 * k] === 0x20
      && (mem[a + 3 * k + 1] | (mem[a + 3 * k + 2] << 8)) === target) k++;
    if (k >= 4 && mem[a + 3 * k] === 0x20) {
      const grav = mem[a + 3 * k + 1] | (mem[a + 3 * k + 2] << 8);
      if (grav !== target) { moverRuns.push([target, grav]); a += 3 * k; }
    }
  }
  if (!moverRuns.length) throw new Error(`table ${i + 1}: mover/gravity signature not found`);
  const [mover, gravity] = moverRuns[0];
  // The top-right gate sensor only exists in the LEVEL 1 build (its frame handler calls
  // it after the position copy; builds 2/3 return straight to the raster epilogue).
  let sensor = -1;
  const sensorSigs = [
    [0xa5, 0x51, 0x85, 0x54, 0xa5, 0x52, 0x85, 0x53, 0x20],
    [0xad, 0x51, 0x00, 0x8d, 0x54, 0x00, 0xad, 0x52, 0x00, 0x8d, 0x53, 0x00, 0x20],
  ];
  for (const sig of sensorSigs) {
    for (let a = 0x1c00; a + sig.length + 1 < 0x4000; a++) {
      if (sig.every((b, k) => mem[a + k] === b)) {
        sensor = mem[a + sig.length] | (mem[a + sig.length + 1] << 8);
        break;
      }
    }
    if (sensor >= 0) break;
  }
  const kickJmps = [];
  for (let a = 0x1c00; a + 3 < 0x4000; a++) {
    if (mem[a] === 0xa5 && mem[a + 1] === 0x4b && mem[a + 2] === 0x4c) {
      kickJmps.push(a + 2); // the `jmp <response>` itself
    }
  }
  if (kickJmps.length !== 4) throw new Error(`table ${i + 1}: ${kickJmps.length} flipper kick jumps, expected 4`);
  const matterHooks = {
    // Matter.js: the ball mover and gravity stand down (the scene drives $51/$52).
    [mover]: (code) => `if ((globalThis as any).__matter) return; ${code}`,
    [gravity]: (code) => `if ((globalThis as any).__matter) return; ${code}`,
    // Matter.js: flipper keys still animate $5f/$60 but never script a ball velocity —
    // the Matter flipper body imparts momentum through contact instead. The kick site is
    // a terminal `jmp <response>`; returning early skips the scripted response entirely.
    ...Object.fromEntries(kickJmps.map((pc) => [pc,
      (code) => `if ((globalThis as any).__matter) return; ${code}`])),
  };
  if (sensor >= 0) {
    // Matter.js: the top-right gate sensor is fired by Matter contacts instead.
    matterHooks[sensor] = (code) => `if ((globalThis as any).__matter) { c = 0; return; } ${code}`;
  }
  const r = translate({
    mem,
    // $1f80 = start, $1f83 = re-entry after the highscore screen (next player)
    roots: [0x1f80, 0x1f83, mainLoop, nmi],
    inRange: (a) => a >= 0x1c00 && a < 0x4000,
    stops: new Set([0x1c00, mainLoop]),
    hooks: {
      // Infinite balls: `sbc #$01` on the ball counter becomes `sbc #$00`.
      [t.balls]: (code) => `if (bus.trainer.balls) sbc(0x00); else { ${code} }`,
      // Infinite time: skip the per-second countdown and the 10 s penalty.
      [t.time]: (code) => `if (!bus.trainer.time) { ${code} }`,
      [t.penalty]: (code) => `if (!bus.trainer.time) { ${code} }`,
      ...matterHooks,
    },
    exportName: `bindTable${i + 1}`,
    header: `Mechanicus LEVEL ${i + 1} — original table logic (C) 1991 Andrew Miller / CP Verlag,\ntranslated routine by routine from asm/LEVEL ${i + 1} .asm. Each comment shows the original instruction.`,
  });
  fs.writeFileSync(path.join(genDir, `table${i + 1}.ts`), r.ts);
  tableInfo.push({ mainLoop, nmi, routines: r.roots.length, instructions: r.count });
});
{
  const r = translate({
    mem: runtime,
    roots: [0x1500, 0x1503],
    inRange: (a) => a >= 0x1000 && a < 0x1c00,
    exportName: 'bindMusic',
    header: 'Mechanicus music / sound-effect player ($1000-$1bff, Markus Müller) — translated from asm/MECHANICUS [GP].asm.\n$1500 = init (X = tune), $1503 = play (once per frame). $150e = FX request, $150f = jingle request.',
  });
  fs.writeFileSync(path.join(genDir, 'music.ts'), r.ts);
}

// ---- title menu ($b300) and highscores ($ec00) -------------------------------------------
{
  // Menu: entry $b326 (start) / $b32b (return from a table), four raster handlers chained
  // through $fffe. The main loop only copies the next text page when the colour fade asks
  // for it; it waits at $b359 (yield point, resumed by the engine every frame). The page
  // counter wraps after page 4 instead of 3: page 4 is the port's key-binding page.
  if (runtime[0xb387] !== 0xc9 || runtime[0xb388] !== 0x03) throw new Error('menu page counter moved');
  const r = translate({
    mem: runtime,
    roots: [0xb326, 0xb32b],
    inRange: (a) => a >= 0xb300 && a < 0xb8d7,
    yields: [0xb359],
    hooks: { 0xb387: (code) => code.replace('a - 0x03', 'a - 0x04') },
    exportName: 'bindMenu',
    header: 'Mechanicus title menu ($b300-$b8d6) — original code (C) 1991 Andrew Miller / CP Verlag,\ntranslated from asm/MECHANICUS [GP].asm. Each comment shows the original instruction.',
  });
  fs.writeFileSync(path.join(genDir, 'menu.ts'), r.ts);
  console.log(`  menu: ${r.roots.length} procedur, ${r.count} instrukcji`);
}
{
  // Highscores / game over: main flow $f9cf (rank, name entry, waits at four loops), raster
  // handler $ec03 (cycle-exact starfield: sprites 6/7 re-positioned on 175 raster lines, then
  // the frame part at $f939: music, colour cycling, exit to the table or the menu).
  // Raster lines of the starfield's register writes, measured on a cycle-exact VIC-II model
  // (the code itself is straight-line and timed by cycle counting): Y every 21 lines, X per line.
  const Y_LINES = [48, 65, 81, 97, 121, 137, 172, 187, 203, 218];
  const X_LINES = [];
  for (let l = 50; l <= 248; l++) if (![51, 59, 67, 75, 83, 91, 99, 107, 115, 123, 131, 139, 147, 162, 170, 178, 187, 195, 203, 211, 219, 227, 235, 243].includes(l)) X_LINES.push(l);
  const hooks = {};
  const xs = [], ys = [];
  for (let pc = 0xec03; pc < 0xf939;) {
    const op = OPCODES[runtime[pc]];
    if (!op) throw new Error(`starfield: illegal opcode at $${pc.toString(16)}`);
    const len = SIZE[op[1]];
    const v = runtime[pc + 1] | (runtime[pc + 2] << 8);
    if (op[0] === 'sta' && len === 3 && v === 0xd00e) xs.push(pc);
    if (op[0] === 'sta' && len === 3 && v === 0xd00f) ys.push(pc);
    // delay subroutines in the nop slide at $04cc-$04ff (pure timing)
    if (op[0] === 'jsr' && v >= 0x0400 && v < 0x0600) hooks[pc] = () => '/* timing delay */';
    if (op[0] === 'jmp') break;
    pc += len;
  }
  if (xs.length !== X_LINES.length || ys.length !== Y_LINES.length) {
    throw new Error(`starfield: ${xs.length} X / ${ys.length} Y writes, expected ${X_LINES.length} / ${Y_LINES.length}`);
  }
  xs.forEach((pc, i) => { hooks[pc] = (code) => `${code} io.mark(${X_LINES[i] + 1}, m);`; });
  ys.forEach((pc, i) => { hooks[pc] = (code) => `${code} io.mark(${Y_LINES[i] + 1}, m);`; });
  // The handler drops the two nested interrupt frames of its stable-raster trick (6 x pla).
  for (let a = 0xf933; a <= 0xf938; a++) {
    if (runtime[a] !== 0x68) throw new Error('highscore IRQ stack fix-up moved');
    hooks[a] = () => '/* pla: nested IRQ frame (not used natively) */';
  }
  const r = translate({
    mem: runtime,
    roots: [0xf9cf, 0xec03],
    inRange: (a) => (a >= 0xe600 && a < 0xe700) || (a >= 0xec00 && a < 0xffc2) || (a >= 0xffe0 && a < 0xffed),
    stops: new Set([0xffd5]),
    yields: [0xfb91, 0xfb97, 0xfc19, 0xfbb8],
    hooks,
    exportName: 'bindHighscores',
    header: 'Mechanicus highscores / game over ($ec00-$ffec, keyboard $e600) — original code (C) 1991\nAndrew Miller / CP Verlag, translated from asm/MECHANICUS [GP].asm.',
  });
  fs.writeFileSync(path.join(genDir, 'highscores.ts'), r.ts);
  console.log(`  highscores: ${r.roots.length} procedur, ${r.count} instrukcji`);
}

const font = gpBytes.subarray(0xca00 - GP_START, 0xcc00 - GP_START);

const ts = `// AUTO-GENERATED by tools/build-data.mjs from asm/ — do not edit by hand.
// Original Mechanicus (C) 1991 CP Verlag / Hitech Studio. Raw deflate + base64.

/** 64 KB memory image of the main program in its in-game layout. */
export const MECHANICUS_RUNTIME_DEFLATED_BASE64 =
${wrap(b64(runtime))};

/** Unpacked tables (LEVEL 1-3), placed at $1c00. Sizes: ${tables.map((t) => t.length).join(', ')} B. */
export const MECHANICUS_TABLES_DEFLATED_BASE64: readonly string[] = [
${tables.map((l) => `${wrap(b64(l))},`).join('\n')}
];

/** Per-table entry points found in the original code. */
export const MECHANICUS_TABLE_INFO = ${JSON.stringify(tableInfo.map(({ mainLoop, nmi }) => ({ mainLoop, nmi })))} as const;

/** Menu charset glyphs for screen codes 0-63 ($ca00-$cbff), 8 bytes per glyph. */
export const MECHANICUS_FONT_BASE64 =
${wrap(Buffer.from(font).toString('base64'))};
`;

const outFile = path.join(ROOT, 'src', 'mechanicus', 'data', 'mechanicusBinary.ts');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, ts);
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`Zapisano ${path.relative(ROOT, outFile)} (${(ts.length / 1024).toFixed(1)} KB)`);
for (const [i, t] of tableInfo.entries()) console.log(`  plansza ${i + 1}: ${t.routines} procedur, ${t.instructions} instrukcji`);
