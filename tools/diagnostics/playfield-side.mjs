// Which side of the seat is the open playfield on each table?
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
  // Count open space (no solid) in a band around the seat height, left vs right
  let openL = 0, openR = 0;
  for (let x = 0; x < 256; x++) {
    if (x === sx) continue;
    // check a few rows around seat
    let solid = false;
    for (let dy = -5; dy <= 5; dy++) {
      const y = sy + dy;
      if (y >= 0 && y < 256 && mask[y * 256 + x]) { solid = true; break; }
    }
    if (!solid) { if (x < sx) openL++; else openR++; }
  }
  // Also: scan left/right from seat at seat row for first solid (lane walls)
  let wallL = -1, wallR = -1;
  for (let x = sx - 1; x >= 0; x--) if (mask[sy * 256 + x]) { wallL = x; break; }
  for (let x = sx + 1; x < 256; x++) if (mask[sy * 256 + x]) { wallR = x; break; }
  console.log(`table${t}: seat=(${sx},${sy}) walls at seat row: L=${wallL} R=${wallR} | open cells: left=${openL} right=${openR}`);
}
