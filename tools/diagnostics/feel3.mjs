import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
for (const t of [1,2,3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(t); e.step(); e.startTable();
  (globalThis).__matter = true;
  const w = new MatterWorld(e);
  const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
  for (let i = 0; i < 40; i++) step();
  const seat = {x:w.ball.position.x,y:w.ball.position.y};
  e.keyDown('F1');
  let maxPlayStep=0, maxPlayUp=0, playF=-1, respawns=0;
  let prev={...seat}, wasLost=false;
  const lost = () => w['lost'];
  for (let f=41;f<=350;f++) {
    const lostBefore = lost();
    step();
    const p=w.ball.position;
    const d=Math.hypot(p.x-prev.x,p.y-prev.y);
    const inPlay = playF>0 && !lostBefore && !lost();
    if (inPlay && d>maxPlayStep) maxPlayStep=d;
    if (inPlay) {
      const up = prev.y - p.y;
      if (up>maxPlayUp) maxPlayUp=up;
    }
    if (playF<0 && p.y<100 && p.x<seat.x-5) playF=f;
    if (lost() && !lostBefore) {}
    if (!lost() && lostBefore) respawns++;
    if (lost()) wasLost=true;
    prev={x:p.x,y:p.y};
  }
  e.keyUp('F1');
  console.log(`t${t} play=f${playF} respawns=${respawns} maxPlayStep=${maxPlayStep.toFixed(2)} maxPlayUp=${maxPlayUp.toFixed(2)} (mid-play only, no drain)`);
}
