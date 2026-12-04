import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
for (const t of [1, 2, 3]) {
  const e = new MechanicusEngine({ start: 'menu', highscores: null });
  e.setTable(t); e.step(); e.startTable();
  (globalThis).__matter = true;
  const w = new MatterWorld(e);
  const m = e.mem.m;
  const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
  for (let i = 0; i < 40; i++) step();
  const seat = { x: w.ball.position.x, y: w.ball.position.y };

  const proto = Object.getPrototypeOf(w);
  const origPl = proto.plungerLaunch;
  let launched = null;
  proto.plungerLaunch = function (mm) {
    const r = origPl.call(this, mm);
    if (!launched && this.launchCooldown === 6) {
      launched = { f: this._f, vy: this.ball.velocity.y, y: this.ball.position.y };
    }
    return r;
  };
  w._f = 0;
  e.keyDown('F1');
  let apex = seat.y, apexF = 0, exitF = -1, exitP = null;
  for (let f = 41; f <= 200; f++) {
    w._f = f;
    step();
    const p = w.ball.position;
    if (p.y < apex) { apex = p.y; apexF = f; }
    if (exitF < 0 && p.y < w.laneExitY && Math.abs(p.x - seat.x) < 8) {
      exitF = f; exitP = `(${p.x.toFixed(1)},${p.y.toFixed(1)})`;
    }
    if (p.y > seat.y + 8 && f > 100) break;
    if (exitF > 0 && f > exitF + 40) break;
  }
  e.keyUp('F1');
  console.log(`table${t}: seat=(${seat.x.toFixed(1)},${seat.y.toFixed(1)}) exitY=${w.laneExitY} launch=${launched ? `f${launched.f} vy=${launched.vy.toFixed(2)} y=${launched.y.toFixed(1)}` : 'NONE'} apex=${apex.toFixed(1)}@f${apexF} laneExit=${exitF >= 0 ? `f${exitF} ${exitP}` : 'NO'}`);
}
