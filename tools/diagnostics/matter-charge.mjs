// Trace $2c/$6a/$3d/$58 through F1 press+release. Run: node tools/diagnostics/matter-charge.mjs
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
console.log(`f40 seat $3d=$${m[0x3d].toString(16)} $2c=$${m[0x2c].toString(16)} $6a=$${m[0x6a].toString(16)}`);
e.keyDown('F1');
for (let f = 41; f <= 200; f++) {
  step();
  const p = w.ball.position;
  const interesting = f <= 50 || f % 10 === 0 || m[0x2c] === 0 || m[0x6a] !== 0 || Math.abs(p.y - 163.5) > 2;
  if (interesting) {
    console.log(`f${f}: pos=(${p.x.toFixed(1)},${p.y.toFixed(1)}) v=${w.ball.velocity.y.toFixed(3)} $3d=$${m[0x3d].toString(16)} $2c=$${m[0x2c]} $6a=$${m[0x6a]} $58=$${m[0x58].toString(16)} cd=${w.launchCooldown}`);
  }
  if (f === 120) { console.log('--- release F1 ---'); e.keyUp('F1'); }
}
