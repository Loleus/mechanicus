// Does the ball get deflected at the lane mouth? Log x-velocity + contacts y=88..96.
import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();
const b = w.ball;
// inject launch v=3.2
(b).positionPrev.x = b.position.x;
(b).positionPrev.y = b.position.y + 3.2;
b.velocity.x = 0; b.velocity.y = -3.2;
w.launchCooldown = 6;
for (let f = 0; f < 60; f++) {
  step();
  const y = b.position.y, x = b.position.x;
  if (y < 97 && y > 85) {
    console.log(`f${f}: pos=(${x.toFixed(2)},${y.toFixed(2)}) vel=(${b.velocity.x.toFixed(3)},${b.velocity.y.toFixed(3)})`);
  }
  if (f > 10 && y > 163) break;
}
