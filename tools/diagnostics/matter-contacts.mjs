// Diagnostic: log Matter's collision pairs + normals while the ball sits at the
// seat with the launch velocity. Run: node tools/diagnostics/matter-contacts.mjs
import { load } from '../../scripts/tests/helpers/tsload.mjs';
import Matter from 'matter-js';

const { MechanicusEngine } = load('src/mechanicus/logic/mechanicusEngine.ts');
const { MatterWorld } = load('src/mechanicus/physics/matterWorld.ts');

const e = new MechanicusEngine({ start: 'menu', highscores: null });
e.setTable(1); e.step(); e.startTable();
(globalThis).__matter = true;
const w = new MatterWorld(e);
const m = e.mem.m;
const step = () => { w.preStep(); e.step(); w.postStep(1000/50); };
for (let i = 0; i < 40; i++) step();
e.keyDown('F1');
for (let f = 41; f <= 92; f++) step();
// now the ball should be launching — trace one update manually
const ball = w.ball;
console.log('before: pos', ball.position, 'vel', ball.velocity);
Matter.Events.on(w.sim, 'collisionStart', (evt) => {
  for (const p of evt.pairs) {
    const a = p.bodyA, b = p.bodyB;
    console.log('pair:', a.label, '<->', b.label,
      'normal', p.collision.normal,
      'depth', p.collision.depth,
      'supports', p.collision.supports);
  }
});
Matter.Engine.update(w.sim, 10);
console.log('after1: pos', ball.position, 'vel', ball.velocity);
Matter.Engine.update(w.sim, 10);
console.log('after2: pos', ball.position, 'vel', ball.velocity);
