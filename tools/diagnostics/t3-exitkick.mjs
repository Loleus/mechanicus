import { load } from '../../scripts/tests/helpers/tsload.mjs';
const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');
const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(3); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
console.log('laneExitY', w['laneExitY'], 'seat', w['seat'], 'exitPush', w['exitPush']);
// Monkey-patch to log kick
const origPost = w.postStep.bind(w);
let lastY = w['lastY'];
const step = () => {
  w.preStep();
  const before = { x: w.ball.position.x, y: w.ball.position.y, vx: w.ball.velocity.x, vy: w.ball.velocity.y, lastY: w['lastY'], exitPush: w['exitPush'] };
  e.step();
  w.postStep(1000/50);
  const after = { x: w.ball.position.x, y: w.ball.position.y, vx: w.ball.velocity.x, vy: w.ball.velocity.y, exitPush: w['exitPush'] };
  if (Math.abs(after.vx - before.vx) > 0.3 || Math.abs(after.vy - before.vy) > 0.3 || before.exitPush !== after.exitPush) {
    console.log('CHANGE', JSON.stringify({before, after}));
  }
};
for (let i = 0; i < 40; i++) step();
e.keyDown('F1');
for (let f = 41; f <= 130; f++) step();
e.keyUp('F1');
