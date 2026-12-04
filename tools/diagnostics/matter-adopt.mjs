// Diagnostic: log adopt() fires during the launch.
// Run: node tools/diagnostics/matter-adopt.mjs
import { load } from '../../scripts/tests/helpers/tsload.mjs';
import Matter from 'matter-js';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const m = e.mem.m;
const origAdopt = w.adopt.bind(w);
let tracing = false;
w.adopt = function (mem, mm) {
  if (tracing) {
    const moved = mm[0x51] !== w.posWritten.x || mm[0x52] !== w.posWritten.y;
    const vel = mm[0x57] !== w.velWritten.x || mm[0x58] !== w.velWritten.y;
    console.log(`  adopt moved=${moved} vel=${vel} $51=$${mm[0x51].toString(16)} posW=${w.posWritten.x} $58=$${mm[0x58].toString(16)} velW=${w.velWritten.y} ballV=${w.ball.velocity.y.toFixed(3)}`);
  }
  return origAdopt(mem, mm);
};
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();
e.keyDown('F1');
for (let f = 41; f <= 93; f++) {
  tracing = f >= 88 && f <= 92;
  if (tracing) console.log(`f${f}: v=${w.ball.velocity.y.toFixed(3)} p=${w.ball.position.y.toFixed(2)}`);
  step();
}
