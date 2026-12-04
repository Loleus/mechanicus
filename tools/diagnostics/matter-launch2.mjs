// End-to-end plunger launch: F1 press -> lane exit -> playfield entry.
// PASS = ball clears the lane, reaches the playfield, and survives at least
// 60 frames of open play (a drain with no flipper input is expected later).
// Run: node tools/diagnostics/matter-launch2.mjs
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

console.log(`seat=(${w.ball.position.x},${w.ball.position.y}) $3d=$${m[0x3d].toString(16)} $2c=${m[0x2c]}`);

e.keyDown('F1');
let fired = null;
for (let f = 41; f <= 140; f++) {
  step();
  const d = Math.hypot(w.ball.position.x - 191, w.ball.position.y - 163.5);
  if (d > 3) { fired = f; break; }
}
e.keyUp('F1');
console.log(`F1 fired at f${fired ?? '?'}  pos=(${w.ball.position.x.toFixed(1)},${w.ball.position.y.toFixed(1)})`);

let exited = null, inPlay = null, drained = null, survived = 0;
const trail = [];
for (let f = 0; f < 300; f++) {
  step();
  const { x, y } = w.ball.position;
  if (!exited && y < 90 && x >= 188 && x <= 194) exited = `f${f} (${x.toFixed(1)},${y.toFixed(1)})`;
  if (!inPlay && y < 100 && x < 185) inPlay = `f${f} (${x.toFixed(1)},${y.toFixed(1)})`;
  if (inPlay && !drained && y < 200) survived++;
  if (!drained && y > 207) { drained = `f${f} (${x.toFixed(1)},${y.toFixed(1)})`; break; }
  if (f % 20 === 0) trail.push(`f${f}:(${x.toFixed(0)},${y.toFixed(0)})`);
}

console.log(`exitedLane: ${exited ?? 'NO'}`);
console.log(`enteredPlayfield: ${inPlay ?? 'NO'}`);
console.log(`framesInPlayAfterEntry: ${survived}`);
console.log(`drained: ${drained ?? 'no (300f)'}`);
console.log(`trail: ${trail.join(' ')}`);
console.log(`final: (${w.ball.position.x.toFixed(1)},${w.ball.position.y.toFixed(1)})`);

const ok = !!exited && !!inPlay && survived >= 60;
console.log(ok ? 'PASS: ball exits lane, enters playfield, stays in play' : 'FAIL');
process.exit(ok ? 0 : 1);
