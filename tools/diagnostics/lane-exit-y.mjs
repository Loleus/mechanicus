import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
for (const t of [1, 2, 3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(t); e.step(); e.startTable();
  (globalThis).__matter = true;
  const w = new MatterWorld(e);
  const sx = Math.round(w.ball.position.x), sy = Math.round(w.ball.position.y);
  // Access private via any
  const exitY = w.laneExitY;
  console.log(`table${t}: seat=(${sx},${sy}) laneExitY=${exitY} (climb=${sy - exitY}px)`);
}
