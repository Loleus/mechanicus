import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
for (const t of [1,2,3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(t); e.step(); e.startTable();
  (globalThis).__matter = true;
  const w = new MatterWorld(e);
  const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
  for (let i=0;i<40;i++) step();
  const seat={x:w.ball.position.x,y:w.ball.position.y};
  e.keyDown('F1');
  let prev={...seat}, maxJ=0, maxJf=-1;
  let freezeF=-1, freezeLen=0, maxFreeze=0;
  let playF=-1, teleF=-1;
  const trail=[];
  for (let f=41;f<=280;f++) {
    step();
    const p=w.ball.position, v=w.ball.velocity;
    const j=Math.hypot(p.x-prev.x,p.y-prev.y);
    if (j>maxJ) { maxJ=j; maxJf=f; }
    if (j>6 && teleF<0 && f>50) teleF=f;
    const still = Math.hypot(v.x,v.y)<0.05 && Math.hypot(p.x-seat.x,p.y-seat.y)>4;
    if (still) { freezeLen++; if (freezeF<0) freezeF=f; maxFreeze=Math.max(maxFreeze,freezeLen); }
    else freezeLen=0;
    if (playF<0 && p.y<100 && p.x<seat.x-5) playF=f;
    if (f<=48||f%4===0||j>2||still) trail.push(`f${f}(${p.x.toFixed(1)},${p.y.toFixed(1)})v(${v.x.toFixed(2)},${v.y.toFixed(2)})j${j.toFixed(1)}`);
    prev={x:p.x,y:p.y};
  }
  e.keyUp('F1');
  console.log(`t${t} play=${playF} maxJ=${maxJ.toFixed(1)}@${maxJf} tele@${teleF} freeze@${freezeF} maxFreezeLen=${maxFreeze}`);
  console.log(' ', trail.slice(0,30).join(' | '));
}
