// Diagnostic: log ball velocity at Engine.update entry/exit during launch.
// Run: node tools/diagnostics/matter-velentry.mjs
import { load } from '../../scripts/tests/helpers/tsload.mjs';
import Matter from 'matter-js';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const m = e.mem.m;
const origUpdate = Matter.Engine.update;
let tracing = false;
Matter.Engine.update = function (engine, delta) {
  if (tracing) {
    const before = { ...w.ball.velocity };
    const bp = { ...w.ball.position };
    origUpdate.call(this, engine, delta);
    const after = { ...w.ball.velocity };
    const ap = { ...w.ball.position };
    console.log(`  update v ${before.x.toFixed(3)},${before.y.toFixed(3)} -> ${after.x.toFixed(3)},${after.y.toFixed(3)}  p ${bp.x.toFixed(2)},${bp.y.toFixed(2)} -> ${ap.x.toFixed(2)},${ap.y.toFixed(2)}  gravity=${engine.gravity.y} scale=${engine.timing.timeScale}`);
  } else {
    origUpdate.call(this, engine, delta);
  }
};
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();
e.keyDown('F1');
for (let f = 41; f <= 93; f++) {
  tracing = f >= 88 && f <= 92;
  if (tracing) console.log(`f${f}: v=${w.ball.velocity.y.toFixed(3)}`);
  step();
}
