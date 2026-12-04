import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
for (const t of [1,2,3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(t); e.step(); e.startTable();
  (globalThis).__matter=true;
  const w = new MatterWorld(e);
  console.log(`table${t}: flippers.a=`, JSON.stringify(w.geom.flippers.a));
  console.log(`         flippers.b=`, JSON.stringify(w.geom.flippers.b));
  console.log(`         bodies flipA=`, w.flipA ? `(${w.flipA.position.x},${w.flipA.position.y}) ${w.flipA.bounds.min.x},${w.flipA.bounds.min.y}-${w.flipA.bounds.max.x},${w.flipA.bounds.max.y}` : null);
}
