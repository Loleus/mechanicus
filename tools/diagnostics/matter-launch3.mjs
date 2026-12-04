// Trace velocity across the launch frames to check for double-impulse.
import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');

const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const m = e.mem.m;
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();

e.keyDown('F1');
let prev58 = m[0x58];
for (let f = 41; f <= 100; f++) {
  step();
  const y = w.ball.position.y, vy = w.ball.velocity.y;
  const d = Math.hypot(w.ball.position.x - 191, y - 163.5);
  const chg = m[0x58] !== prev58 ? ` $58:${prev58.toString(16)}->${m[0x58].toString(16)}` : '';
  prev58 = m[0x58];
  if (f >= 85 || d > 0.5) {
    console.log(`f${f}: y=${y.toFixed(1)} vy=${vy.toFixed(3)} d=${d.toFixed(1)} $3d=$${m[0x3d].toString(16)} $6a=$${m[0x6a].toString(16)} $2c=${m[0x2c]}${chg}`);
  }
  if (d > 30) break;
}
