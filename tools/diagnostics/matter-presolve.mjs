// Diagnostic: log pairs + ball state inside Resolver.preSolveAll during launch.
// Run: node tools/diagnostics/matter-presolve.mjs
import { load } from '../../scripts/tests/helpers/tsload.mjs';
import Matter from 'matter-js';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const m = e.mem.m;

const origPre = Matter.Resolver.preSolveAll;
let tracing = false;
Matter.Resolver.preSolveAll = function (bodies) {
  if (tracing) {
    const pairs = w.sim.pairs.list;
    for (const pair of pairs) {
      if (!pair.isActive || pair.isSensor) continue;
      const a = pair.bodyA, b = pair.bodyB;
      if (a !== w.ball && b !== w.ball) continue;
      console.log(`  preSolve ${a.label}<->${b.label} n=(${pair.collision.normal.x.toFixed(2)},${pair.collision.normal.y.toFixed(2)}) depth=${pair.collision.depth.toFixed(3)} sep=${pair.separation.toFixed(3)} v=(${w.ball.velocity.x.toFixed(3)},${w.ball.velocity.y.toFixed(3)}) p=(${w.ball.position.x.toFixed(2)},${w.ball.position.y.toFixed(2)})`);
    }
  }
  return origPre.call(this, bodies);
};
const origSolve = Matter.Resolver.solveVelocity;
Matter.Resolver.solveVelocity = function (pairs, delta) {
  if (tracing) {
    const before = { ...w.ball.velocity };
    origSolve.call(this, pairs, delta);
    const after = { ...w.ball.velocity };
    if (before.y !== after.y || before.x !== after.x) {
      console.log(`    solveVelocity changes ball: ${before.x.toFixed(3)},${before.y.toFixed(3)} -> ${after.x.toFixed(3)},${after.y.toFixed(3)}`);
    }
  }
  return origSolve.call(this, pairs, delta);
};
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();
e.keyDown('F1');
for (let f = 41; f <= 93; f++) {
  tracing = f >= 88 && f <= 92;
  if (tracing) console.log(`f${f}:`);
  step();
}
