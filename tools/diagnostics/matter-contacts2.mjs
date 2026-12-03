// Diagnostic: capture every collision pair during the launch frames.
// Run: node tools/diagnostics/matter-contacts2.mjs
import { load } from '../../scripts/tests/helpers/tsload.mjs';
import Matter from 'matter-js';

const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');

const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const m = e.mem.m;
Matter.Events.on(w.sim, 'collisionStart', (evt) => {
  if (w.ball.position.y > 170) return; // only the seat area
  for (const p of evt.pairs) {
    console.log(`  pair ${p.bodyA.label}<->${p.bodyB.label} n=(${p.collision.normal.x.toFixed(2)},${p.collision.normal.y.toFixed(2)}) depth=${p.collision.depth.toFixed(3)}`);
  }
});
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();
e.keyDown('F1');
for (let f = 41; f <= 95; f++) {
  const before = { ...w.ball.velocity };
  step();
  const after = { ...w.ball.velocity };
  if (f >= 87 && f <= 93) {
    console.log(`f${f}: v ${before.y.toFixed(3)} -> ${after.y.toFixed(3)}  p=(${w.ball.position.x.toFixed(1)},${w.ball.position.y.toFixed(1)}) $58=$${m[0x58].toString(16)}`);
  }
}
