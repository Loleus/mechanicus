import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
for (const t of [1,2,3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(t); e.step(); e.startTable();
  (globalThis).__matter = true;
  const w = new MatterWorld(e);
  const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
  // sit on plunger, no launch — watch for shake
  let maxJ=0, prev={x:w.ball.position.x,y:w.ball.position.y};
  let minY=999,maxY=-1,minX=999,maxX=-1;
  const samples=[];
  for (let f=1;f<=80;f++) {
    step();
    const p=w.ball.position, v=w.ball.velocity;
    const j=Math.hypot(p.x-prev.x,p.y-prev.y);
    if (j>maxJ) maxJ=j;
    minY=Math.min(minY,p.y); maxY=Math.max(maxY,p.y);
    minX=Math.min(minX,p.x); maxX=Math.max(maxX,p.x);
    if (f<=15||f%10===0) samples.push(`f${f}(${p.x.toFixed(2)},${p.y.toFixed(2)})v(${v.x.toFixed(2)},${v.y.toFixed(2)})`);
    prev={x:p.x,y:p.y};
  }
  console.log(`t${t} SIT: maxStep=${maxJ.toFixed(3)} y[${minY.toFixed(2)},${maxY.toFixed(2)}] x[${minX.toFixed(2)},${maxX.toFixed(2)}]`);
  console.log(' ', samples.join(' '));
}
