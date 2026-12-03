// Diagnostic: log ball positionPrev/velocity/deltaTime around setVelocity.
// Run: node tools/diagnostics/matter-prev.mjs
import { load } from '../../scripts/tests/helpers/tsload.mjs';
import Matter from 'matter-js';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const m = e.mem.m;
const b = w.ball;
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();
e.keyDown('F1');
for (let f = 41; f <= 93; f++) {
  const before = { ...b.velocity, pp: { ...b.positionPrev }, dt: b.deltaTime };
  step();
  if (f >= 88 && f <= 92) {
    console.log(`f${f}: entry v=${before.y.toFixed(4)} ppY=${before.pp.y.toFixed(3)} dt=${before.dt.toFixed(1)} | exit v=${b.velocity.y.toFixed(4)} ppY=${b.positionPrev.y.toFixed(3)} dt=${b.deltaTime.toFixed(1)} p=${b.position.y.toFixed(3)}`);
  }
}
