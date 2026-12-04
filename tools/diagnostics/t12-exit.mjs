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
  const seat = {x:w.ball.position.x, y:w.ball.position.y};
  const laneExitY = w['laneExitY'];
  let kickF = -1, minVx = 0, crossed = false;
  e.keyDown('F1');
  for (let f = 41; f <= 200; f++) {
    step();
    const p = w.ball.position, v = w.ball.velocity;
    if (!crossed && p.y < laneExitY) { crossed = true; console.log(`t${t} crossed laneExitY=${laneExitY} at f${f} y=${p.y.toFixed(1)} vx=${v.x.toFixed(2)} exitPush=${w['exitPush']}`); }
    if (kickF < 0 && v.x < -0.5 && p.y < laneExitY + 15) kickF = f;
    if (crossed) minVx = Math.min(minVx, v.x);
    if (p.y < 100 && p.x < seat.x - 5) { console.log(`t${t} PLAY f${f} kickF=${kickF} minVx=${minVx.toFixed(2)}`); break; }
  }
  e.keyUp('F1');
  if (kickF < 0 && crossed) console.log(`t${t} NO KICK after cross, minVx=${minVx}`);
}
