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
  let maxJump=0, maxStep=0, prevY=seat.y, prevX=seat.x;
  let bounceRev=0, playF=-1;
  for (let f=41;f<=300;f++) {
    step();
    const p=w.ball.position;
    const d=Math.hypot(p.x-prevX,p.y-prevY);
    if (d>maxStep) maxStep=d;
    // vertical jump while in play (not launch climb)
    if (playF>0 || f>110) {
      const dy=prevY-p.y; // positive = moved up
      if (dy>2 && w.ball.velocity.y>0.5) bounceRev++;
      if (dy>maxJump) maxJump=dy;
    }
    if (playF<0 && p.y<100 && p.x<seat.x-5) playF=f;
    prevX=p.x; prevY=p.y;
  }
  e.keyUp('F1');
  console.log(`t${t} play=f${playF} maxStep=${maxStep.toFixed(2)} maxUpJump=${maxJump.toFixed(2)} bounceRevFrames=${bounceRev}`);
}
