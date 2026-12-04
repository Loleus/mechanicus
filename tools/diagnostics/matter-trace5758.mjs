// Trace $57/$58 writes through the IRQ chain during f88-f92.
import { load } from '../../scripts/tests/helpers/tsload.mjs';
import Matter from 'matter-js';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const m = e.mem.m;
const origStep = e.step.bind(e);
let log = false;
e.step = function () {
  const a0 = m[0x57], b0 = m[0x58];
  origStep();
  const a1 = m[0x57], b1 = m[0x58];
  if (log && (a0 !== a1 || b0 !== b1)) {
    console.log(`  IRQ write $57 $${a0.toString(16)}->$${a1.toString(16)}  $58 $${b0.toString(16)}->$${b1.toString(16)}`);
  }
};
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();
e.keyDown('F1');
for (let f = 41; f <= 93; f++) {
  log = f >= 88 && f <= 92;
  if (log) console.log(`f${f}: v=${w.ball.velocity.y.toFixed(3)} $57=$${m[0x57].toString(16)} $58=$${m[0x58].toString(16)}`);
  step();
}
