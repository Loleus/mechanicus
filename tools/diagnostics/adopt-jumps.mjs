import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
// wrap adopt
const origAdopt = w['adopt'].bind(w);
w['adopt'] = (mem, m) => {
  const before = {x:w.ball.position.x, y:w.ball.position.y};
  const moved = m[0x51] !== w['posWritten'].x || m[0x52] !== w['posWritten'].y;
  const vel = m[0x57] !== w['velWritten'].x || m[0x58] !== w['velWritten'].y;
  origAdopt(mem, m);
  const after = {x:w.ball.position.x, y:w.ball.position.y};
  const j = Math.hypot(after.x-before.x, after.y-before.y);
  if (j >= 2) console.log(`ADOPT JUMP ${j.toFixed(2)} (${before.x.toFixed(1)},${before.y.toFixed(1)})->(${after.x.toFixed(1)},${after.y.toFixed(1)}) moved=${moved} vel=${vel} regs=(${m[0x51]},${m[0x52]})`);
};
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i=0;i<40;i++) step();
e.keyDown('F1');
for (let f=41;f<=250;f++) step();
e.keyUp('F1');
console.log('done');
