import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const mask = w.geom.mask;
console.log('floor column x=191, y=160..175:');
for (let y = 160; y <= 175; y++) console.log(`  y=${y}: ${mask[y*256+191] ? '#' : '.'}`);
console.log('floor row y=165, x=185..200:');
let s = '';
for (let x = 185; x <= 200; x++) s += mask[165*256+x] ? '#' : '.';
console.log('  ' + s);
console.log('floor row y=164, x=185..200:');
s = '';
for (let x = 185; x <= 200; x++) s += mask[164*256+x] ? '#' : '.';
console.log('  ' + s);
// solid floor rects near bottom from the actual Matter bodies
const solids = w.sim.world.bodies.filter(b => b.isStatic && b.label === 'wall');
const nearFloor = solids.filter(b => b.position.y > 160 && b.position.y < 175 && b.position.x > 180 && b.position.x < 210);
for (const b of nearFloor) {
  console.log(`body at (${b.position.x},${b.position.y}) size ${b.bounds.max.x-b.bounds.min.x}x${b.bounds.max.y-b.bounds.min.y}`);
}
