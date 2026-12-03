// Matter.js ball simulation for Mechanicus — the "natural physics" layer.
//
// Frame protocol (the scene drives it):
//   preStep()          — mirror the Matter ball into the registers the original code
//                        reads this frame ($51/$52 position, $57/$58 velocity).
//   engine.step()      — the original game logic runs with the __matter guards in
//                        place: the ball mover ($3577), gravity ($3e6a), the four
//                        zone functions and the plunger/kick responses are all
//                        skipped, everything else (score, sprites, keyboard,
//                        plunger charge, capture, …) runs exactly as before.
//   postStep(frameMs)  — adopt whatever the original wrote to the ball registers
//                        (the launch, the kick responses, the capture teleport),
//                        run the original's collision-response routines, run the
//                        four zone functions for real (their own ball-in-zone
//                        tests), then step Matter and handle drain / contacts /
//                        the seat hold.
//
// The original's own response code therefore keeps driving the ball — Matter only
// supplies the motion between those events.

import Matter from 'matter-js';
import decomp from 'poly-decomp';
import type { MechanicusEngine } from '../logic/mechanicusEngine';
import { TableExit } from '../logic/memory';
import { extractTableGeometry, MASK_W, type Rect, type TableGeometry } from './geometry';

Matter.Common.setDecomp(decomp);

/** Physics radius: the C64 ball is a 5-7px sprite but its collision points sit
 *  much closer to the centre — the plunger lane's inner width is exactly 3px, so
 *  the radius must leave margin there or the solver wedges the ball against the
 *  lane walls and swallows the launch impulse. */
const BALL_R = 1.0;
/** px per millisecond. The original steps 7 motion units of 7/128 px per 20ms frame. */
const VEL_SCALE = 7 / 128;
const FRAME_S = 1 / 50;
const MAX_SPEED = 6.2; // px per 10ms substep (0.62 px/ms)

const KINDS: ReadonlyArray<{ fn: number; gate: 'none' | 'z36' | 'fad' | 'z34' }> = [
  { fn: 0x38ff, gate: 'none' },
  { fn: 0x385e, gate: 'z36' },
  { fn: 0x38ad, gate: 'fad' },
  { fn: 0x3811, gate: 'z34' },
];

const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

/** Encodes px/ms into the original's velocity byte pair (7 units of 7/128 px per frame). */
/** Matter's Verlet pair - present at runtime, missing from @types/matter-js. */
function prev(b: Matter.Body): { x: number; y: number } {
  return (b as unknown as { positionPrev: { x: number; y: number } }).positionPrev;
}

function encodeVel(v: number): number {
  const perFrame = Math.abs(v) / FRAME_S;
  const raw = Math.round(perFrame / VEL_SCALE);
  return (v < 0 ? 0x80 : 0) | Math.min(127, raw);
}

/** Decodes the original's velocity byte pair into px/ms. */
function decodeVel(lo: number, hi: number): { x: number; y: number } {
  const sx = lo & 0x80 ? -1 : 1;
  const sy = hi & 0x80 ? -1 : 1;
  return {
    x: sx * (lo & 0x7f) * VEL_SCALE * FRAME_S,
    y: sy * (hi & 0x7f) * VEL_SCALE * FRAME_S,
  };
}

/** Solid mask -> static rectangles (horizontal runs merged vertically). */
function maskToRects(mask: Uint8Array): Rect[] {
  const runs: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
  for (let y = 0; y < 256; y++) {
    let x = 0;
    while (x < 256) {
      if (!mask[y * 256 + x]) { x++; continue; }
      const x0 = x;
      while (x < 256 && mask[y * 256 + x]) x++;
      const prev = runs[runs.length - 1];
      if (prev && prev.x0 === x0 && prev.x1 === x && prev.y1 === y) prev.y1 = y + 1;
      else runs.push({ x0, x1: x, y0: y, y1: y + 1 });
    }
  }
  return runs.map((r) => [r.x0, r.y0, r.x1, r.y1] as Rect);
}

export class MatterWorld {
  readonly engine: MechanicusEngine;
  readonly geom: TableGeometry;
  readonly sim: Matter.Engine;
  readonly ball: Matter.Body;
  readonly flipA: Matter.Body | null;
  readonly flipB: Matter.Body | null;
  private flipStateA = -1;
  private flipStateB = -1;
  /** Contact points collected by Matter this frame (world coords). */
  private contacts: Array<{ x: number; y: number }> = [];
  private lost = false;
  private velWritten = { x: 0, y: 0 };
  private posWritten = { x: 0, y: 0 };
  /** The ball's spawn = the original's plunger seat (f2b9f requires it exactly). */
  private readonly seat: { x: number; y: number };
  /** Previous frame's plunger charge timer ($2c): >0 = charging, 0 = idle/fired.
   *  The original's own $6a state is consumed by the sprite IRQ in the same
   *  frame, so the charge timer is the reliable fire signal. */
  private plungerCharge = 0;
  /** Frames since the last launch impulse — the seat hold stays out of the way
   *  while the ball leaves the seat (the floor contact damps the launch speed
   *  below the hold's threshold within one frame). */
  private launchCooldown = 0;

  constructor(engine: MechanicusEngine) {
    this.engine = engine;
    this.geom = extractTableGeometry(engine);
    this.sim = Matter.Engine.create({ enableSleeping: false });
    this.sim.gravity.y = 0.55;
    this.sim.gravity.scale = 0.001;

    const m = engine.mem.m;
    const bx = clampByte(m[0x51]);
    const by = clampByte(m[0x52]);
    this.seat = { x: bx, y: by };
    this.ball = Matter.Bodies.circle(bx, by, BALL_R, {
      restitution: 0.42,
      friction: 0.04,
      frictionAir: 0.006,
      density: 0.002,
      slop: 0.02,
      label: 'ball',
    });
    Matter.Body.setVelocity(this.ball, decodeVel(m[0x57], m[0x58]));

    // The seat pixels directly beside the ball's resting centre create
    // degenerate contact normals that swallow the launch impulse — drop just
    // those two; the floor pixel below the seat keeps the ball from falling
    // through the lane.
    const wallMask = Uint8Array.from(this.geom.mask);
    for (const dx of [-1, 1]) {
      const sx = this.seat.x + dx;
      const sy = this.seat.y;
      if (sx >= 0 && sx < 256) wallMask[sy * 256 + sx] = 0;
    }
    const wallOptions: Matter.IChamferableBodyDefinition = {
      isStatic: true, restitution: 0.38, friction: 0.08, label: 'wall', slop: 0.02,
    };
    for (const [x0, y0, x1, y1] of maskToRects(wallMask)) {
      if (x1 - x0 <= 0 || y1 - y0 <= 0) continue;
      const body = Matter.Bodies.rectangle(
        (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, wallOptions,
      );
      Matter.Composite.add(this.sim.world, body);
    }

    this.flipA = this.makeFlipper(this.geom.flippers.a, m[0x5f]);
    this.flipB = this.makeFlipper(this.geom.flippers.b, m[0x60]);

    Matter.Composite.add(this.sim.world, this.ball);
    Matter.Events.on(this.sim, 'collisionStart', (evt: Matter.IEventCollision<Matter.Engine>) => {
      for (const pair of evt.pairs) {
        const other = pair.bodyA === this.ball ? pair.bodyB : pair.bodyA;
        if (other.label !== 'wall' && other.label !== 'flipper') continue;
        const c = pair.collision.supports[0];
        if (c) this.contacts.push({ x: c.x, y: c.y });
      }
    });
  }

  private makeFlipper(states: Rect[], rest: number): Matter.Body | null {
    if (!states.length) return null;
    const s = states[Math.max(0, Math.min(4, rest))];
    const [x0, y0, x1, y1] = s;
    const body = Matter.Bodies.rectangle(
      (x0 + x1) / 2, (y0 + y1) / 2, Math.max(2, x1 - x0), Math.max(2, y1 - y0),
      { isStatic: true, restitution: 0.3, friction: 0.12, label: 'flipper', slop: 0.02 },
    );
    Matter.Composite.add(this.sim.world, body);
    return body;
  }

  /** Writes the ball registers the original's code reads this frame. */
  preStep(): void {
    const m = this.engine.mem.m;
    const p = this.ball.position;
    const pos = { x: clampByte(Math.round(p.x)), y: clampByte(Math.round(p.y)) };
    const vel = { x: encodeVel(this.ball.velocity.x * 5), y: encodeVel(this.ball.velocity.y * 5) };
    m[0x51] = pos.x;
    m[0x52] = pos.y;
    m[0x53] = pos.x;
    m[0x54] = pos.y;
    m[0x57] = vel.x;
    m[0x58] = vel.y;
    this.posWritten = pos;
    this.velWritten = vel;
  }

  /** Adopts the original's writes, runs its collision response + the zone
   *  functions, steps Matter, then applies ball-level bookkeeping. */
  postStep(frameMs: number): void {
    const engine = this.engine;
    const mem = engine.mem;
    const m = mem.m;

    // 1. The Matter physics for this frame.
    Matter.Engine.update(this.sim, frameMs / 2);
    Matter.Engine.update(this.sim, frameMs / 2);
    this.clampSpeed();

    // 2. The original's shadow registers follow the ball (the zone functions read them).
    const p = this.ball.position;
    m[0x53] = clampByte(Math.round(p.x));
    m[0x54] = clampByte(Math.round(p.y));

    // 3. The four zone functions — their own ball-in-zone tests, gates included.
    this.runZones(mem, m);

    // 4. Adopt anything the original wrote to the ball registers (launch, kicks,
    //    capture teleport, zone responses) — Matter stays authoritative otherwise.
    this.adopt(mem, m);

    // 5. Keep the flipper bodies on the original's state tables.
    this.syncFlippers(m);

    // 6. Surface bookkeeping (drop targets) from Matter's contact points.
    this.runContacts(m);

    // 7. Drain below the playfield.
    if (!this.lost && this.ball.position.y >= 0xcf) {
      this.lost = true;
      m[0x150e] = 0x89;
      m[0x35] = 0x80;
    }

    // 8. The plunger launch: the original pushes the ball with the plunger tip
    //    inside the now-guarded mover ($3577) — with that dead, synthesise the
    //    same impulse the original would give when the plunger fires ($6a 4 -> 1).
    this.plungerLaunch(m);
    if (this.launchCooldown > 0) this.launchCooldown--;

    // 9. The seat hold: while the ball rests at the plunger seat, pin it to the
    //     exact spawn position so the original's launch check ($51/$52 exact
    //     match) can fire.  The launch velocity (0.26 px/ms) is far above the
    //     hold's speed threshold, so a launched ball is never held back.
    this.holdSeat(m);
  }

  /** Gives the ball the original's launch velocity when the plunger fires
   *  ($2c charge timer reaches 0 — the original's own push is inside the
   *  guarded mover, so Matter would otherwise never see it). */
  private plungerLaunch(m: Uint8Array): void {
    const charge = m[0x2c];
    const fired = this.plungerCharge > 0 && charge === 0;
    this.plungerCharge = charge;
    if (!fired || this.lost) return;
    const p = this.ball.position;
    const v = this.ball.velocity;
    if (Math.hypot(p.x - this.seat.x, p.y - this.seat.y) > 6) return;
    if (Math.hypot(v.x, v.y) > 2.5) return;
    // $58 = $e0 (up), $57 = 0 — the original's launch velocity pair. Decode to
    // px/update (10ms substep) and write positionPrev directly: Body.setVelocity
    // scales by deltaTime/baseDelta (0.6 at 10ms steps) which would shrink the
    // impulse to 60% before the solver ever sees it.
    const launch = decodeVel(0x00, 0xe0);
    const b = this.ball;
    prev(b).x = b.position.x - launch.x * 10;
    prev(b).y = b.position.y - launch.y * 10;
    b.velocity.x = launch.x * 10;
    b.velocity.y = launch.y * 10;
    m[0x57] = 0x00;
    m[0x58] = 0xe0;
    this.velWritten = { x: 0x00, y: 0xe0 };
    this.launchCooldown = 6;
  }

  private adopt(mem: MechanicusEngine['mem'], m: Uint8Array): void {
    const moved = m[0x51] !== this.posWritten.x || m[0x52] !== this.posWritten.y;
    const velChanged = m[0x57] !== this.velWritten.x || m[0x58] !== this.velWritten.y;
    if (moved || velChanged) {
      const regs = mem.regs;
      const saved = { a: regs.a, x: regs.x, y: regs.y, p: regs.p };
      try {
        if (moved) {
          this.ball.position.x = clampByte(m[0x51]);
          this.ball.position.y = clampByte(m[0x52]);
          this.lost = false; // a teleport back into play clears the drain flag
        }
        if (velChanged) {
          const v = decodeVel(m[0x57], m[0x58]); // px/ms
          const px = { x: v.x * 10, y: v.y * 10 }; // px per 10ms substep
          prev(this.ball).x = this.ball.position.x - px.x;
          prev(this.ball).y = this.ball.position.y - px.y;
          this.ball.velocity.x = px.x;
          this.ball.velocity.y = px.y;
          // A launch-sized velocity written by the original (the F1 scan or the
          // gate kick) gets the same hold cooldown as the synthetic plunger push.
          if (Math.hypot(v.x, v.y) > 0.08) this.launchCooldown = 6;
        }
      } finally {
        Object.assign(regs, saved);
      }
      this.posWritten = { x: m[0x51], y: m[0x52] };
      this.velWritten = { x: m[0x57], y: m[0x58] };
    }
  }

  private runZones(mem: MechanicusEngine['mem'], m: Uint8Array): void {
    const regs = mem.regs;
    const saved = { a: regs.a, x: regs.x, y: regs.y, p: regs.p };
    const matterFlag = (globalThis as Record<string, unknown>).__matter;
    try {
      // The zone functions are guarded by __matter — run them with the guard off
      // so their own ball-in-zone tests (and the responses they trigger) execute.
      (globalThis as Record<string, unknown>).__matter = false;
      for (const z of KINDS) {
        if (z.gate === 'z36' && !(m[0x36] > 0)) continue;
        if (z.gate === 'fad' && (m[0x1fad] & 0x80) !== 0) continue;
        if (z.gate === 'z34' && !(m[0x34] > 0)) continue;
        try {
          mem.run(z.fn);
        } catch (err) {
          if (!(err instanceof TableExit)) throw err;
        }
      }
    } finally {
      (globalThis as Record<string, unknown>).__matter = matterFlag;
      // Only the CPU registers are restored — the zone responses' memory writes
      // (kick velocities, sound flags) must survive for the adoption below.
      Object.assign(regs, saved);
    }
  }

  private syncFlippers(m: Uint8Array): void {
    const step = (
      body: Matter.Body | null, state: number, prev: number, states: Rect[],
    ): number => {
      if (!body || state === prev || !states.length) return prev;
      const r = states[Math.max(0, Math.min(4, state))];
      if (r) {
        const [x0, y0, x1, y1] = r;
        const cx = (x0 + x1) / 2;
        const cy = (y0 + y1) / 2;
        const dx = cx - body.position.x;
        const dy = cy - body.position.y;
        Matter.Body.setPosition(body, { x: cx, y: cy });
        Matter.Body.setVelocity(body, { x: dx, y: dy });
      }
      return state;
    };
    this.flipStateA = step(this.flipA, m[0x5f], this.flipStateA, this.geom.flippers.a);
    this.flipStateB = step(this.flipB, m[0x60], this.flipStateB, this.geom.flippers.b);
  }

  private runContacts(m: Uint8Array): void {
    if (!this.contacts.length) return;
    const geom = this.geom;
    for (const c of this.contacts.splice(0)) {
      const x = clampByte(Math.round(c.x));
      const y = clampByte(Math.round(c.y));
      // The contact point sits on the wall rectangle's edge — when it lands on
      // the row/column just outside the solid pixel, fall back to the neighbour.
      let i = y * MASK_W + x;
      let byte = geom.surface[i];
      if (!byte || byte < 0x20) {
        i = (y > 0 ? y - 1 : y) * MASK_W + x;
        byte = geom.surface[i];
      }
      if (!byte || byte < 0x20) {
        i = y * MASK_W + (x > 0 ? x - 1 : x);
        byte = geom.surface[i];
      }
      if (!byte || byte < 0x20) continue;
      // >= $20 = drop target: replay the original's first-hit bookkeeping.
      const v = byte - 0x20;
      m[0x9b] = v;
      const idx = ((v & 0xf0) >> 2) + m[0x1f86];
      if (m[0x3edd + idx] === 0) {
        m[0x74] = (m[0x74] + 1) & 0xff;
        m[0x3edd + idx] = 0x65;
      }
    }
  }

  /** Pins a resting ball to the exact seat position (the launch check needs it). */
  private holdSeat(m: Uint8Array): void {
    if (this.lost || this.launchCooldown > 0) return;
    const p = this.ball.position;
    const v = this.ball.velocity;
    const dist = Math.hypot(p.x - this.seat.x, p.y - this.seat.y);
    const speed = Math.hypot(v.x, v.y);
    // The threshold sits above the floor-contact bounce (~0.18 px/ms) so a
    // settling ball is caught, while the launch itself ($e0 -> 0.105 px/ms) is
    // protected by the post-launch cooldown instead.
    // Tight radius: the launch moves the ball >1px in its first frame, so a
    // 1px catch radius re-holds a fired ball while still settling a bouncer.
    if (dist > 1 || speed > 2.5) return;
    // Half a pixel above the exact seat: the ball's edge then rests ON the
    // floor pixel below (penetration 0) instead of overlapping it — an
    // overlap would make Matter's restitution swallow the launch impulse.
    // Math.round(163.5) === 164, so the original's exact $52 check still passes.
    const y = this.seat.y - 0.5;
    Matter.Body.setPosition(this.ball, { x: this.seat.x, y });
    prev(this.ball).x = this.ball.position.x;
    prev(this.ball).y = this.ball.position.y;
    this.ball.velocity.x = 0;
    this.ball.velocity.y = 0;
    m[0x51] = this.seat.x;
    m[0x52] = this.seat.y;
    m[0x57] = 0;
    m[0x58] = 0;
    this.posWritten = { x: this.seat.x, y: this.seat.y };
    this.velWritten = { x: 0, y: 0 };
  }

  private clampSpeed(): void {
    const v = this.ball.velocity;
    const speed = Math.hypot(v.x, v.y);
    if (speed > MAX_SPEED) {
      const k = MAX_SPEED / speed;
      prev(this.ball).x = this.ball.position.x - v.x * k;
      prev(this.ball).y = this.ball.position.y - v.y * k;
      v.x *= k;
      v.y *= k;
    }
  }

  dispose(): void {
    Matter.Events.off(this.sim, 'collisionStart');
    Matter.Composite.clear(this.sim.world, false);
    Matter.Engine.clear(this.sim);
  }
}
