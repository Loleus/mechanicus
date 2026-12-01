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
  const r = translate({
    mem,
    roots: [0x1f80, mainLoop, nmi],
    inRange: (a) => a >= 0x1c00 && a < 0x4000,
    stops: new Set([0x1c00, mainLoop]),
    hooks: {
      // Infinite balls: `sbc #$01` on the ball counter becomes `sbc #$00`.
      [t.balls]: (code) => `if (bus.trainer.balls) sbc(0x00); else { ${code} }`,
      // Infinite time: skip the per-second countdown and the 10 s penalty.
      [t.time]: (code) => `if (!bus.trainer.time) { ${code} }`,
      [t.penalty]: (code) => `if (!bus.trainer.time) { ${code} }`,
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
