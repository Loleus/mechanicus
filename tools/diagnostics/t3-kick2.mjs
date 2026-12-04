import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(3); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i=0;i<40;i++) step();
console.log('laneExitY', w['laneExitY'], 'seat', w['seat']);
e.keyDown('F1');
for (let f=41;f<=130;f++) {
  const before = {x:w.ball.position.x,y:w.ball.position.y,vx:w.ball.velocity.x,vy:w.ball.velocity.y,lastY:w['lastY'],exitPush:w['exitPush'],climb:w['inLaneClimb']()};
  step();
  const p=w.ball.position, v=w.ball.velocity;
  if (f>=93 && f<=115)
    console.log(`f${f} before=(${before.x.toFixed(1)},${before.y.toFixed(1)})vy=${before.vy.toFixed(2)}lastY=${before.lastY.toFixed(1)}climb=${before.climb} => (${p.x.toFixed(1)},${p.y.toFixed(1)})v(${v.x.toFixed(2)},${v.y.toFixed(2)})exitPush=${w['exitPush']}`);
  if (p.y<100 && p.x < 237) { console.log('PLAY', f); break; }
}
e.keyUp('F1');
