import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i=0;i<40;i++) step();
e.keyDown('F1');
for (let f=41;f<=320;f++) {
  const idleBefore = w['idleFrames'];
  step();
  const p=w.ball.position, v=w.ball.velocity;
  if (w['idleFrames']===0 && idleBefore>45)
    console.log(`NUDGE f${f} at (${p.x.toFixed(1)},${p.y.toFixed(1)}) v was idle ${idleBefore}`);
  if (f%40===0) console.log(`f${f} (${p.x.toFixed(1)},${p.y.toFixed(1)}) v(${v.x.toFixed(2)},${v.y.toFixed(2)}) idle=${w['idleFrames']}`);
}
e.keyUp('F1');
