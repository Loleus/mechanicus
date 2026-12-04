import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
// wrap key methods
for (const name of ['plungerLaunch','holdSeat','slideOnMask','clampPlayfield','adopt']) {
  const orig = w[name].bind(w);
  w[name] = (...args) => {
    const before = {x:w.ball.position.x,y:w.ball.position.y,vx:w.ball.velocity.x,vy:w.ball.velocity.y};
    orig(...args);
    const after = {x:w.ball.position.x,y:w.ball.position.y,vx:w.ball.velocity.x,vy:w.ball.velocity.y};
    const moved = Math.hypot(after.x-before.x, after.y-before.y) > 0.4 || Math.hypot(after.vx-before.vx, after.vy-before.vy) > 0.4;
    if (moved && w['adoptLock'] >= 0)
      console.log(`${name} moved (${before.x.toFixed(1)},${before.y.toFixed(1)})v(${before.vx.toFixed(2)},${before.vy.toFixed(2)}) -> (${after.x.toFixed(1)},${after.y.toFixed(1)})v(${after.vx.toFixed(2)},${after.vy.toFixed(2)}) lock=${w['adoptLock']}`);
  };
}
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i=0;i<40;i++) step();
w.ball.position.y=210; w.ball.positionPrev.y=210;
for (let f=41;f<=185;f++) {
  const y0 = w.ball.position.y;
  step();
  if (f>=167 && f<=178 && Math.abs(w.ball.position.y - y0) > 0.5)
    console.log(`f${f} net dy=${(w.ball.position.y-y0).toFixed(2)} y=${w.ball.position.y.toFixed(2)} v=${w.ball.velocity.y.toFixed(2)} lock=${w['adoptLock']} cd=${w['launchCooldown']}`);
}
