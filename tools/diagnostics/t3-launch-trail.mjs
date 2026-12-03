import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(3); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();
const seat = { x: w.ball.position.x, y: w.ball.position.y };
console.log('seat', seat, 'laneExitY', w['laneExitY'] ?? 'n/a');
e.keyDown('F1');
for (let f = 41; f <= 220; f++) {
  step();
  const p = w.ball.position;
  const v = w.ball.velocity;
  if (f <= 50 || f % 5 === 0 || (p.y < 100 && f < 150)) {
    console.log(`f${f} pos=(${p.x.toFixed(1)},${p.y.toFixed(1)}) vel=(${v.x.toFixed(2)},${v.y.toFixed(2)}) m51/52=(${e.mem.m[0x51]},${e.mem.m[0x52]})`);
  }
  if (p.y < 100 && p.x < seat.x - 5) { console.log('PLAY at', f); break; }
}
e.keyUp('F1');
