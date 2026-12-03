import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(2); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i=0;i<40;i++) step();
console.log('before F1', w.ball.position, w.ball.velocity, 'cd', w['launchCooldown'], 'charge', e.mem.m[0x2c]);
e.keyDown('F1');
for (let f=41;f<=120;f++) {
  step();
  const p=w.ball.position, v=w.ball.velocity;
  const m=e.mem.m;
  if (f<=45 || f%3===0 || Math.abs(v.y)>0.1)
    console.log(`f${f} p=(${p.x.toFixed(1)},${p.y.toFixed(1)}) v=(${v.x.toFixed(2)},${v.y.toFixed(2)}) 2c=${m[0x2c]} 57/58=(${m[0x57]},${m[0x58]}) cd=${w['launchCooldown']} seatOwned=${Math.hypot(p.x-191,p.y-154)<=1.5}`);
  if (p.y < 84 && p.x < 240) { console.log('EXIT', f); break; }
}
e.keyUp('F1');
