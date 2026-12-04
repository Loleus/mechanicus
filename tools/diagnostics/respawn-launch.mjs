import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const origAdopt = w['adopt'].bind(w);
w['adopt'] = (mem, m) => {
  const before = {x:w.ball.position.x,y:w.ball.position.y,vx:w.ball.velocity.x,vy:w.ball.velocity.y};
  const vc = m[0x57] !== w['velWritten'].x || m[0x58] !== w['velWritten'].y;
  const mc = m[0x51] !== w['posWritten'].x || m[0x52] !== w['posWritten'].y;
  origAdopt(mem, m);
  const after = {vx:w.ball.velocity.x,vy:w.ball.velocity.y};
  if (Math.abs(after.vy - before.vy) > 0.5 || Math.abs(after.vx - before.vx) > 0.5)
    console.log(`ADOPT vel change (${before.vx.toFixed(2)},${before.vy.toFixed(2)})->(${after.vx.toFixed(2)},${after.vy.toFixed(2)}) regs57/58=(${m[0x57]},${m[0x58]}) moved=${mc} velChg=${vc} nearSeat=${Math.hypot(before.x-191,before.y-164)<=6}`);
};
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i=0;i<40;i++) step();
w.ball.position.y=210; w.ball.positionPrev.y=210;
for (let f=41;f<=200;f++) {
  step();
  const p=w.ball.position,v=w.ball.velocity;
  if (f>=165 && f<=200)
    console.log(`f${f} p=(${p.x.toFixed(1)},${p.y.toFixed(1)}) v=(${v.x.toFixed(2)},${v.y.toFixed(2)}) 6a=${e.mem.m[0x6a]} 2c=${e.mem.m[0x2c]} cd=${w['launchCooldown']} 57/58=(${e.mem.m[0x57]},${e.mem.m[0x58]})`);
}
