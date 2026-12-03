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
  const seat = { x: w.ball.position.x, y: w.ball.position.y };
  // Force drain: teleport ball below playfield
  w.ball.position.y = 210;
  w.ball.positionPrev.y = 210;
  let lostF = -1, seatF = -1, minY = 999, maxY = -1;
  let sawTop = false;
  for (let f = 41; f <= 250; f++) {
    step();
    const p = w.ball.position;
    const vicY = (e.mem.m[0x52] + 0x32) & 0xff;
    // top-of-screen wrap: VIC Y near 0-60 while not near seat
    if (vicY < 60 && Math.hypot(p.x-seat.x, p.y-seat.y) > 10) sawTop = true;
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    if (lostF < 0 && p.y >= 200) lostF = f;
    if (seatF < 0 && Math.hypot(p.x-seat.x, p.y-seat.y) < 3) seatF = f;
  }
  const pass = seatF > 0 && !sawTop;
  console.log(`t${t} seat=(${seat.x},${seat.y}) yRange=[${minY.toFixed(1)},${maxY.toFixed(1)}] seatReturn=f${seatF} topWrap=${sawTop} => ${pass?'PASS':'FAIL'}`);
}
