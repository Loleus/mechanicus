import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i=0;i<40;i++) step();
w.ball.position.y=210; w.ball.positionPrev.y=210;
// After respawn (f168), watch $57/$58 each frame and PC if possible
let armed = false;
for (let f=41;f<=180;f++) {
  const before57 = e.mem.m[0x57], before58 = e.mem.m[0x58];
  const beforeVy = w.ball.velocity.y;
  step();
  const after57 = e.mem.m[0x57], after58 = e.mem.m[0x58];
  if (f>=167 && f<=175) {
    console.log(`f${f} 57/58 ${before57},${before58} -> ${after57},${after58} vy ${beforeVy.toFixed(2)} -> ${w.ball.velocity.y.toFixed(2)} y=${w.ball.position.y.toFixed(1)} cd=${w['launchCooldown']}`);
  }
  if (f===168) armed = true;
}
