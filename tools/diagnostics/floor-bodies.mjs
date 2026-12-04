import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const solids = w.sim.world.bodies.filter(b => b.isStatic && b.label === 'wall');
const thinH = solids.filter(b => {
  const h = b.bounds.max.y - b.bounds.min.y;
  const wd = b.bounds.max.x - b.bounds.min.x;
  return h <= 2 && wd >= 4;
});
console.log(`thin horizontal walls (h<=2, w>=4): ${thinH.length}`);
for (const b of thinH.slice(0, 30)) {
  console.log(`  (${b.bounds.min.x},${b.bounds.min.y})-(${b.bounds.max.x},${b.bounds.max.y})`);
}
