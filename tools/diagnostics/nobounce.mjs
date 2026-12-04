import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i=0;i<40;i++) step();
// Drop from mid-playfield onto floor
w.ball.position.x = 120; w.ball.position.y = 80;
w.ball.positionPrev.x = 120; w.ball.positionPrev.y = 80;
w.ball.velocity.x = 0.5; w.ball.velocity.y = 0;
w.ball.positionPrev.x = 120 - 0.5;
let minY=999, maxY=0, yChanges=0, prevVy=0;
for (let f=0;f<120;f++) {
  step();
  const p=w.ball.position, v=w.ball.velocity;
  minY=Math.min(minY,p.y); maxY=Math.max(maxY,p.y);
  // detect upward velocity after downward (bounce)
  if (prevVy>0.5 && v.y<-0.5) yChanges++;
  prevVy=v.y;
}
console.log(`drop: yRange=[${minY.toFixed(1)},${maxY.toFixed(1)}] bounceSignFlips=${yChanges} final=(${w.ball.position.x.toFixed(1)},${w.ball.position.y.toFixed(1)})`);
