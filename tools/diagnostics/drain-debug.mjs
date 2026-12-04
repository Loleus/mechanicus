import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
for (const t of [1,3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(t); e.step(); e.startTable();
  (globalThis).__matter = true;
  const w = new MatterWorld(e);
  const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
  for (let i = 0; i < 40; i++) step();
  const seat = { x: w.ball.position.x, y: w.ball.position.y };
  console.log(`t${t} seat`, seat, 'initial y', w.ball.position.y);
  w.ball.position.y = 210;
  w.ball.positionPrev.y = 210;
  let minY=999, topF=-1;
  for (let f = 41; f <= 250; f++) {
    step();
    const p = w.ball.position;
    const vicY = (e.mem.m[0x52] + 0x32) & 0xff;
    if (p.y < minY) minY = p.y;
    if (p.y < 30 && topF < 0) {
      topF = f;
      console.log(`  TOP f${f} p=(${p.x.toFixed(1)},${p.y.toFixed(1)}) v=(${w.ball.velocity.x.toFixed(2)},${w.ball.velocity.y.toFixed(2)}) m52=${e.mem.m[0x52]} vicY=${vicY} lost=${w['lost']} escape=${w['escapeFrames']}`);
    }
    if (f === 41 || f === 50 || f === 100 || f === 168 || f === 170 || f === 200)
      console.log(`  f${f} p=(${p.x.toFixed(1)},${p.y.toFixed(1)}) lost=${w['lost']} m35=${e.mem.m[0x35]} m51/52=(${e.mem.m[0x51]},${e.mem.m[0x52]})`);
  }
  console.log(`t${t} minY=${minY} topF=${topF}`);
}
