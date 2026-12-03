// Analiza nagrania z record-balls.cjs: oś czasu flag, przejścia $47/$4a/$4c, seria ruchu
// „pudełek" kolizyjnych ($3e22..$3e4b) i wykrywanie reverse'ów kierunku ruchu (skok kulki).
//
// Uruchomienie:
//   node tools/diagnostics/analyze-balls.mjs [nagranie.json]
// Domyślnie: tools/diagnostics/out/balls.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const recPath = path.resolve(process.argv[2] || path.join(here, 'out', 'balls.json'));
if (!fs.existsSync(recPath)) {
  console.error('Brak nagrania:', recPath);
  console.error('Najpierw: node tools/diagnostics/record-balls.cjs');
  process.exit(1);
}
const rec = JSON.parse(fs.readFileSync(recPath, 'utf8'));
if (!Array.isArray(rec) || rec.length === 0) {
  console.error('Puste nagranie:', recPath);
  process.exit(1);
}

const hex = (n) => '$' + n.toString(16);
const frames = `${rec[0].f}..${rec[rec.length - 1].f} (${rec.length} rekordów)`;
console.log('Nagranie:', path.relative(process.cwd(), recPath));
console.log('Klatki:', frames);
console.log('Rejestry (pierwszy rekord):', JSON.stringify(rec[0].regs));
console.log('');

// --- 1. Oś czasu skalarów: tylko zmiany wartości -----------------------------
const scalars = Object.keys(rec[0].v).map(Number).sort((a, b) => a - b);
console.log('== Zmiany wartości (adres → klatka: wartość) ==');
for (const addr of scalars) {
  const changes = [];
  let prev;
  for (const r of rec) {
    const val = r.v[addr];
    if (prev === undefined || val !== prev) {
      changes.push(`${r.f}:${val}`);
      prev = val;
    }
  }
  // Pełna lista bywa długa — dla zmiennych 0/1 i tak interesują tylko przejścia.
  const compact = changes.length <= 40 ? changes.join(' ') : `${changes.slice(0, 40).join(' ')} …(+${changes.length - 40})`;
  console.log(`  ${hex(addr)} (${changes.length - 1} przejść): ${compact}`);
}
console.log('');

// --- 2. Tablica pól: który wpór się rusza (kulka) i reverse'y kierunku --------
// $3e22..$3e4b = 42 bajty; traktujemy jako 14 wpisów po 3 bajty (x, y, …).
const BOX_BASE = 0x3e22;
const boxBytes = rec[0].box.length;
const entries = Math.floor(boxBytes / 3);
const movement = new Array(entries).fill(0);
for (let i = 1; i < rec.length; i++) {
  for (let e = 0; e < entries; e++) {
    for (let b = 0; b < 3; b++) {
      movement[e] += Math.abs(rec[i].box[e * 3 + b] - rec[i - 1].box[e * 3 + b]);
    }
  }
}
const ranked = movement
  .map((m, i) => ({ i, m }))
  .sort((a, b) => b.m - a.m)
  .slice(0, 2);
console.log('== Najbardziej ruchome wpisy tablicy pól ==');
if (ranked.every((r) => r.m === 0)) {
  console.log('  tablica pól nie zmienia się w tym nagraniu (police stałe — pozycję kulki dają $51/$52)');
} else {
  for (const { i, m } of ranked) {
    console.log(`  wpis ${i} (${hex(BOX_BASE + i * 3)}..${hex(BOX_BASE + i * 3 + 2)}): ruch sumaryczny ${m}`);
  }
}
console.log('');

const series = (entry) =>
  rec.map((r) => ({ f: r.f, bytes: r.box.slice(entry * 3, entry * 3 + 3), v: r.v }));

for (const { i, m } of ranked) {
  if (m === 0) continue;
  const rows = series(i);
  console.log(`== Reverse'y kierunku — wpis ${i} (po 3 bajty: x, y, …) ==`);
  // Dla każdego bajtu osobno: zmiana znaku delty = reverse.
  for (let b = 0; b < 3; b++) {
    const reversals = [];
    let lastSign = 0;
    let lastDelta = 0;
    for (let k = 1; k < rows.length; k++) {
      const d = rows[k].bytes[b] - rows[k - 1].bytes[b];
      if (d === 0) continue;
      const sign = Math.sign(d);
      if (lastSign !== 0 && sign !== lastSign) {
        reversals.push(`f${rows[k].f} (Δ${lastDelta}→Δ${d}, ${hex(0x47)}=${rows[k].v[0x47]} ${hex(0x4a)}=${rows[k].v[0x4a]} ${hex(0x4c)}=${rows[k].v[0x4c]})`);
      }
      lastSign = sign;
      lastDelta = d;
    }
    console.log(`  bajt ${b}: ${reversals.length} reverse'ów${reversals.length ? ':' : ''}`);
    for (const r of reversals.slice(0, 30)) console.log('    ' + r);
    if (reversals.length > 30) console.log(`    …(+${reversals.length - 30})`);
  }
  // Podgląd serii (co 10. rekord) dla orientacji.
  const preview = rows.filter((_, k) => k % 10 === 0).map((r) => `${r.f}:${r.bytes.join(',')}`);
  console.log(`  podgląd (co 10 klatek): ${preview.join(' ')}`);
  console.log('');
}

// --- 3. Pozycja kulki ($52 = x, $51 = y) i reverse'y kierunku ----------------
// W nagraniu launcha ($4c = 42 w klatce impulsu) $51/$52 trzymają aktualne położenie kulki:
// to one „skaczą" przy wykryciu gruntem — reverse'y delty z kontekstem flag.
function scalarReversals(addr, label) {
  const reversals = [];
  let lastSign = 0;
  let lastDelta = 0;
  for (let k = 1; k < rec.length; k++) {
    const d = rec[k].v[addr] - rec[k - 1].v[addr];
    if (d === 0) continue;
    const sign = Math.sign(d);
    if (lastSign !== 0 && sign !== lastSign) {
      const r = rec[k];
      reversals.push(
        `f${r.f} (Δ${lastDelta}→Δ${d}, ${hex(0x47)}=${r.v[0x47]} ${hex(0x4a)}=${r.v[0x4a]} ${hex(0x4c)}=${r.v[0x4c]})`,
      );
    }
    lastSign = sign;
    lastDelta = d;
  }
  console.log(`== ${label} ${hex(addr)}: ${reversals.length} reverse'ów kierunku`);
  for (const line of reversals.slice(0, 40)) console.log('  ' + line);
  if (reversals.length > 40) console.log(`  …(+${reversals.length - 40})`);
}
scalarReversals(0x51, 'kulka Y');
scalarReversals(0x52, 'kulka X');
console.log('');

// --- 4. Klatki z $47 = 0 (brak wykrycia kolizji?) ----------------------------
const zero47 = rec.filter((r) => r.v[0x47] === 0).map((r) => r.f);
console.log(`== ${hex(0x47)} = 0 na ${zero47.length} klatkach; pierwsze: ${zero47.slice(0, 20).join(', ')}${zero47.length > 20 ? ' …' : ''}`);
