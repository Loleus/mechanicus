// Geometry above the lane exit: path from lane mouth into the playfield?
import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const mask = w.geom.mask;
console.log('x:   ' + Array.from({length: 25}, (_,i) => String(178+i).padStart(2)).join(' '));
for (let y = 70; y <= 100; y++) {
  let row = String(y).padStart(3) + ' ';
  for (let x = 178; x <= 202; x++) row += (mask[y*256+x] ? '# ' : '. ');
  console.log(row);
}
