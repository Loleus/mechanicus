import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');

for (const t of [1, 2, 3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(t); e.step(); e.startTable();
  (globalThis).__matter = true;
  const w = new MatterWorld(e);
  const m = e.mem.m;
  const seat = { x: w.ball.position.x, y: w.ball.position.y };
  const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
  for (let i = 0; i < 40; i++) step();
  e.keyDown('F1');
  let fired = false;
  for (let f = 41; f <= 140; f++) {
    step();
    if (Math.hypot(w.ball.position.x - seat.x, w.ball.position.y - seat.y) > 3) { fired = true; break; }
  }
  e.keyUp('F1');
  let exited = null, inPlay = null;
  for (let f = 0; f < 200; f++) {
    step();
    const { x, y } = w.ball.position;
    if (!exited && y < 90 && Math.abs(x - seat.x) < 6) exited = `f${f} (${x.toFixed(0)},${y.toFixed(0)})`;
    if (!inPlay && y < 100 && x < seat.x - 5) inPlay = `f${f} (${x.toFixed(0)},${y.toFixed(0)})`;
    if (y > 207) break;
  }
  console.log(`table${t}: seat=(${seat.x},${seat.y}) fire=${fired} exit=${exited ?? 'NO'} play=${inPlay ?? 'NO'} final=(${w.ball.position.x.toFixed(0)},${w.ball.position.y.toFixed(0)})`);
}
