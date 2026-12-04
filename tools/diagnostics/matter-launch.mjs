// Diagnostic: trace the ball's velocity through one postStep phase-by-phase
// after the F1 launch scan fires. Run: node tools/diagnostics/matter-launch.mjs
import { load } from '../../scripts/tests/helpers/tsload.mjs';
import Matter from 'matter-js';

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
for (let f = 41; f <= 95; f++) {
  w.preStep();
  const v0 = { ...w.ball.velocity };
  const p0 = { ...w.ball.position };
  e.step();
  const after58 = m[0x58];
  // replicate postStep's phases with logging
  Matter.Engine.update(w.sim, 10);
  Matter.Engine.update(w.sim, 10);
  const v2 = { ...w.ball.velocity };
  const p2 = { ...w.ball.position };
  if (f >= 86 && f <= 93) {
    console.log(`f${f}: v0=(${v0.x.toFixed(3)},${v0.y.toFixed(3)}) p0=(${p0.x.toFixed(1)},${p0.y.toFixed(1)}) afterStep $58=$${after58.toString(16)} v2=(${v2.x.toFixed(3)},${v2.y.toFixed(3)}) p2=(${p2.x.toFixed(1)},${p2.y.toFixed(1)})`);
  }
  w.postStep(1000/50); // full protocol for the rest (may double-update — diagnostic only)
}
