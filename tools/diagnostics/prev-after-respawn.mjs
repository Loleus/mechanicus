import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const prev = (b) => b.positionPrev;
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i=0;i<40;i++) step();
w.ball.position.y=210; w.ball.positionPrev.y=210;
for (let f=41;f<=185;f++) {
  step();
  const p=w.ball.position, pp=prev(w.ball), v=w.ball.velocity;
  if (f>=167 && f<=180)
    console.log(`f${f} p=(${p.x.toFixed(2)},${p.y.toFixed(2)}) pp=(${pp.x.toFixed(2)},${pp.y.toFixed(2)}) v=(${v.x.toFixed(2)},${v.y.toFixed(2)}) cd=${w['launchCooldown']} lock=${w['adoptLock']} climb=${w['inLaneClimb']()} esc=${w['escapeFrames']} idle=${w['idleFrames']}`);
}
