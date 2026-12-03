import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
let allPass = true;
for (const t of [1,2,3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(t); e.step(); e.startTable();
  (globalThis).__matter = true;
  const w = new MatterWorld(e);
  const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
  for (let i = 0; i < 40; i++) step();
  const seat = { x: w.ball.position.x, y: w.ball.position.y };
  e.keyDown('F1');
  let fired = false, exitF = -1, playF = -1, backF = -1;
  for (let f = 41; f <= 250; f++) {
    step();
    const p = w.ball.position;
    if (!fired && Math.hypot(p.x-seat.x, p.y-seat.y) > 3) fired = true;
    if (exitF < 0 && p.y < 90 && Math.abs(p.x-seat.x) < 6) exitF = f;
    if (playF < 0 && p.y < 100 && p.x < seat.x - 5) playF = f;
    if (playF > 0 && backF < 0 && Math.hypot(p.x-seat.x, p.y-seat.y) < 4) backF = f;
  }
  e.keyUp('F1');
  const pass = fired && exitF > 0 && playF > 0 && (backF < 0 || backF - playF > 60);
  if (!pass) allPass = false;
  console.log(`table${t}: fire=${fired} exit=f${exitF} play=f${playF} backToSeat=${backF<0?'never':`f${backF}`} => ${pass?'PASS':'FAIL'}`);
}
console.log(allPass ? '\nALL TABLES PASS' : '\nSOME FAILED');
