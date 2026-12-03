// Diagnostic: log ball velocity at each postStep phase during launch.
// Run: node tools/diagnostics/matter-phases.mjs
import { load } from '../../scripts/tests/helpers/tsload.mjs';
import Matter from 'matter-js';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const m = e.mem.m;
// Wrap each phase by patching the methods they call.
const origAdopt = w.adopt.bind(w);
const origZones = w.runZones.bind(w);
const origHold = w.holdSeat.bind(w);
const origPlunger = w.plungerLaunch.bind(w);
const origClamp = w.clampSpeed.bind(w);
let tracing = false;
const log = (name) => { if (tracing) console.log(`  ${name}: v=${w.ball.velocity.y.toFixed(3)} p=${w.ball.position.y.toFixed(2)} cooldown=${w.launchCooldown}`); };
w.adopt = function (...args) { const r = origAdopt(...args); log('after adopt'); return r; };
w.runZones = function (...args) { const r = origZones(...args); log('after zones'); return r; };
w.holdSeat = function (...args) { const r = origHold(...args); log('after hold'); return r; };
w.plungerLaunch = function (...args) { const r = origPlunger(...args); log('after plunger'); return r; };
w.clampSpeed = function (...args) { const r = origClamp(...args); log('after clamp'); return r; };
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();
e.keyDown('F1');
for (let f = 41; f <= 93; f++) {
  tracing = f >= 88 && f <= 92;
  if (tracing) console.log(`f${f}: entry v=${w.ball.velocity.y.toFixed(3)}`);
  step();
}
