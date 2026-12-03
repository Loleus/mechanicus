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
  let prev={...seat};
  let freezeStart=-1, freezePos=null, freezeM51=null;
  let maxJ=0,maxJf=-1,jAt=[];
  for (let f=41;f<=300;f++) {
    step();
    const p=w.ball.position, v=w.ball.velocity;
    const j=Math.hypot(p.x-prev.x,p.y-prev.y);
    if (j>5 && f>50) { jAt.push(`j${j.toFixed(1)}@f${f}(${p.x.toFixed(1)},${p.y.toFixed(1)})`); }
    if (j>maxJ){maxJ=j;maxJf=f;}
    const still = Math.hypot(v.x,v.y)<0.05 && Math.hypot(p.x-seat.x,p.y-seat.y)>4;
    if (still && freezeStart<0) { freezeStart=f; freezePos={x:p.x,y:p.y}; freezeM51={a:e.mem.m[0x51],b:e.mem.m[0x52]}; }
    if (!still && freezeStart>0) { console.log(`t${t} FREEZE f${freezeStart}-${f-1} at (${freezePos.x.toFixed(1)},${freezePos.y.toFixed(1)}) m51/52=(${freezeM51.a},${freezeM51.b})`); freezeStart=-1; }
    // mask solids at freeze
    prev={x:p.x,y:p.y};
  }
  if (freezeStart>0) {
    const mask=w.geom.mask;
    const solids=[];
    const px=freezePos.x, py=freezePos.y;
    for(let y=Math.floor(py)-4;y<=Math.ceil(py)+4;y++)
      for(let x=Math.floor(px)-4;x<=Math.ceil(px)+4;x++)
        if(x>=0&&x<256&&y>=0&&y<256&&mask[y*256+x]) solids.push(`${x},${y}`);
    console.log(`t${t} FREEZE until end f${freezeStart}+ at (${px.toFixed(1)},${py.toFixed(1)}) solids nearby: ${solids.join(' ')||'none'} lost=${w['lost']}`);
  }
  console.log(`t${t} bigJ: ${jAt.join(' ')||'none'} maxJ=${maxJ.toFixed(1)}@${maxJf}`);
  e.keyUp('F1');
}
