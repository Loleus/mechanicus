// Sweep launch speed -> apex height (lane exit needs y<=94 from seat y=163.5)
import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');

for (const speed of [1.05, 2.0, 2.5, 3.0, 3.5, 4.0]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(1); e.step(); e.startTable();
  (globalThis).__matter = true;
  const w = new MatterWorld(e);
  const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
  for (let i = 0; i < 40; i++) step();
  const b = w.ball;
  const px = { x: 0, y: -speed };
  (b).positionPrev.x = b.position.x - px.x;
  (b).positionPrev.y = b.position.y - px.y;
  b.velocity.x = px.x; b.velocity.y = px.y;
  w.launchCooldown = 6;
  let apex = 163.5, apexF = 0;
  for (let f = 0; f < 80; f++) {
    step();
    if (b.position.y < apex) { apex = b.position.y; apexF = f; }
    if (f > 5 && b.position.y > 163) break;
  }
  console.log(`v=${speed.toFixed(2)} px/substep -> apex y=${apex.toFixed(1)} @f${apexF}  ${apex <= 94 ? 'EXITS LANE OK' : 'falls short (need <=94)'}`);
}
