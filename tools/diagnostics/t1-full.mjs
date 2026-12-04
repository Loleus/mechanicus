import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i=0;i<40;i++) step();
e.keyDown('F1');
let prev={x:w.ball.position.x,y:w.ball.position.y};
for (let f=41;f<=200;f++) {
  step();
  const p=w.ball.position, v=w.ball.velocity;
  const j=Math.hypot(p.x-prev.x,p.y-prev.y);
  // log every frame when moving or interesting
  if (f<=100 || j>1.5 || Math.hypot(v.x,v.y)>0.1 || f%10===0)
    console.log(`f${f} (${p.x.toFixed(2)},${p.y.toFixed(2)}) v(${v.x.toFixed(2)},${v.y.toFixed(2)}) j=${j.toFixed(2)} m=(${e.mem.m[0x51]},${e.mem.m[0x52]}) m57/58=(${e.mem.m[0x57].toString(16)},${e.mem.m[0x58].toString(16)}) cd=${w['launchCooldown']} lost=${w['lost']}`);
  prev={x:p.x,y:p.y};
}
e.keyUp('F1');
