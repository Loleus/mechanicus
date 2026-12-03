// Diagnostic: log ALL active pairs during the launch frames (collisionActive).
// Run: node tools/diagnostics/matter-pairs.mjs
import { load } from '../../scripts/tests/helpers/tsload.mjs';
import Matter from 'matter-js';

const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');

const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const m = e.mem.m;
Matter.Events.on(w.sim, 'collisionActive', (evt) => {
  if (w.ball.position.y > 170) return;
  for (const p of evt.pairs) {
    console.log(`  active ${p.bodyA.label}<->${p.bodyB.label} n=(${p.collision.normal.x.toFixed(2)},${p.collision.normal.y.toFixed(2)}) depth=${p.collision.depth.toFixed(3)} sep=${p.separation.toFixed(3)}`);
  }
});
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();
e.keyDown('F1');
for (let f = 41; f <= 93; f++) {
  const before = { ...w.ball.velocity };
  step();
  if (f >= 88 && f <= 93) {
    const after = { ...w.ball.velocity };
    console.log(`f${f}: v ${before.x.toFixed(3)},${before.y.toFixed(3)} -> ${after.x.toFixed(3)},${after.y.toFixed(3)}  p=(${w.ball.position.x.toFixed(1)},${w.ball.position.y.toFixed(1)})`);
  }
}
