// Lane geometry around each table's seat: where do the side walls run, where's the mouth?
import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');

for (const t of [1, 2, 3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(t); e.step(); e.startTable();
  (globalThis).__matter = true;
  const w = new MatterWorld(e);
  const mask = w.geom.mask;
  const sx = Math.round(w.ball.position.x);
  const sy = Math.round(w.ball.position.y);
  console.log(`\n=== table${t} seat=(${sx},${sy})`);
  // For each row above the seat, find solid pixels within +-8 of seat.x
  for (let y = sy; y >= Math.max(0, sy - 90); y--) {
    let solids = [];
    for (let x = sx - 8; x <= sx + 8; x++) {
      if (x >= 0 && x < 256 && mask[y * 256 + x]) solids.push(x);
    }
    if (solids.length) console.log(`  y=${y}: x=[${solids.join(',')}]`);
  }
}
