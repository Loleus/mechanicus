// Where is the playfield floor? Drain gap?
import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const mask = w.geom.mask;
console.log('solid pixels per row y=150..200 (x=0..255):');
for (let y = 150; y <= 200; y++) {
  let n = 0, first = -1, last = -1;
  for (let x = 0; x < 256; x++) if (mask[y*256+x]) { n++; if (first<0) first=x; last=x; }
  if (n) console.log(`  y=${y}: n=${n} x=[${first}..${last}]`);
}
console.log('\nrow y=165 map (x=0..255, #=solid):');
let s = '';
for (let x = 0; x < 256; x++) s += mask[165*256+x] ? '#' : '.';
console.log(s);
console.log('\nrow y=166 map:');
s = '';
for (let x = 0; x < 256; x++) s += mask[166*256+x] ? '#' : '.';
console.log(s);
console.log('\nrow y=170 map:');
s = '';
for (let x = 0; x < 256; x++) s += mask[170*256+x] ? '#' : '.';
console.log(s);
