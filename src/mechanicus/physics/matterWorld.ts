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
/** Hard cap per 10ms substep. Kept below the ~7px that would let the ball skip
 *  a 1px mask pixel in one step (tunneling reads as a teleport). */
const MAX_SPEED = 6.0;
/** How deep the mask slide may push in a single substep (px). Small so a
 *  wedge resolves over a few frames instead of popping the ball out. */
const SLIDE_PUSH_CAP = 0.6;
/** Plunger impulse, px per 10ms substep. The raw $e0 decode (1.05) lifts the
 *  ball only ~9px — far short of the ~70px needed to clear the plunger lane
 *  (seat y≈164 → lane mouth y=94). 3.5 reaches y≈69 with margin. */
const LAUNCH_SPEED = 5.5;
/** Horizontal nudge applied the moment the ball clears the lane mouth so it
 *  arcs into the playfield instead of falling straight back down the lane.
 *  The playfield is to the left of the plunger on every table. */
const LANE_EXIT_VX = -0.9;
/** Frames after the mouth-crossing where we keep pushing left until the ball
 *  is clearly in open playfield (x <= seat.x - 8). */
const LANE_EXIT_PUSH = 12;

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
  /** Previous frame's ball y — detects the upward crossing of the lane mouth. */
  private lastY = 0;
  /** Per-table y where the plunger lane's side walls end (computed at init). */
  private laneExitY = 90;
  /** Thick floor under the seat — kept solid even while the ball phases. */
  private laneFloor: Matter.Body | null = null;
  /** Frames left of post-exit leftward nudging. */
  private exitPush = 0;
  /** Frames since the ball drained — drives the seat respawn grace. */
  private drainFrames = 0;
  /** Consecutive near-zero-speed frames away from the seat (anti-wedge). */
  private idleFrames = 0;
  /** Frames left of mask-phase escape from a wedge pocket. */
  private escapeFrames = 0;
  /** Frames after a seat respawn during which adopt() must ignore the
   *  original's ball-register writes — otherwise f21c2-side state makes the
   *  original write $57/$58 again and the ball auto-launches to the top. */
  private adoptLock = 0;

  constructor(engine: MechanicusEngine) {
    this.engine = engine;
    this.geom = extractTableGeometry(engine);
    this.sim = Matter.Engine.create({ enableSleeping: false });
    this.sim.gravity.y = 0.55;
    this.sim.gravity.scale = 0.001;
    // Pixel geometry produces many tiny contacts — extra iterations stop the
    // ball from jittering between two staircase steps.
    this.sim.positionIterations = 8;
    this.sim.velocityIterations = 6;

    const m = engine.mem.m;
    const bx = clampByte(m[0x51]);
    const by = clampByte(m[0x52]);
    this.seat = { x: bx, y: by };
    this.lastY = by;
    this.laneExitY = this.findLaneExitY(bx, by);
    // C64-like contact: zero restitution (no bounce off pixel stairs), enough
    // friction to grip ramps, low density so the ball answers flippers and
    // gravity without feeling like a lead weight.
    // No bounce off pixel stairs (restitution 0 + slideOnMask), but the
    // friction/density stay close to the launch-accept PASS (0951193) —
    // heavy friction was what wedged the plunger climb.
    this.ball = Matter.Bodies.circle(bx, by, BALL_R, {
      restitution: 0,
      friction: 0.05,
      frictionStatic: 0.08,
      frictionAir: 0.006,
      density: 0.0015,
      slop: 0.015,
      label: 'ball',
      collisionFilter: { category: 0x0001, mask: 0xFFFF, group: 0 },
    });
    Matter.Body.setVelocity(this.ball, decodeVel(m[0x57], m[0x58]));

    // The seat pixels directly beside the ball's resting centre create
    // degenerate contact normals that swallow the launch impulse — drop just
    // those two; the floor pixel below the seat keeps the ball from falling
    // through the lane.
    const wallMask = Uint8Array.from(this.geom.mask);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const sx = this.seat.x + dx;
        const sy = this.seat.y + dy;
        if (sx >= 0 && sx < 256 && sy >= 0 && sy < 256) wallMask[sy * 256 + sx] = 0;
      }
    }
    const wallOptions: Matter.IChamferableBodyDefinition = {
      isStatic: true, restitution: 0, friction: 0.1, frictionStatic: 0.15,
      label: 'wall', slop: 0.015,
      collisionFilter: { category: 0x0002, mask: 0xFFFF, group: 0 },
    };
    for (const [x0, y0, x1, y1] of maskToRects(wallMask)) {
      if (x1 - x0 <= 0 || y1 - y0 <= 0) continue;
      const body = Matter.Bodies.rectangle(
        (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, wallOptions,
      );
      Matter.Composite.add(this.sim.world, body);
    }

    // Thick collision floor under the plunger lane — the mask row is only 1px
    // and a fast falling ball tunnels through it and drains.
    Matter.Composite.add(this.sim.world, Matter.Bodies.rectangle(
      this.seat.x, 169, 10, 8, wallOptions,
    ));
    this.laneFloor = this.sim.world.bodies[this.sim.world.bodies.length - 1];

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
      {
        isStatic: true, restitution: 0.15, friction: 0.15, label: 'flipper', slop: 0.015,
        collisionFilter: { category: 0x0004, mask: 0xFFFF, group: 0 },
      },
    );
    Matter.Composite.add(this.sim.world, body);
    return body;
  }

  /** Writes the ball registers the original's code reads this frame. */
  preStep(): void {
    const m = this.engine.mem.m;
    const p = this.ball.position;
    // Drain zone: never publish y > 200 into $52 — VIC Y = $52+$32 wraps to
    // the top of the screen for any $52 > 205, which is exactly the
    // "ball comes from the top" bug. The freeze itself runs in postStep.
    const yReg = p.y > 200 ? 200 : p.y;
    const pos = { x: clampByte(Math.round(p.x)), y: clampByte(Math.round(yReg)) };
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

    // 0. While the plunger shot is still climbing the lane, phase through the
    //    1px lane graphics the original's point-collision missed (tables 2/3
    //    have rails/gates crossing the corridor). The x-pin below keeps the
    //    ball inside the lane; the seat floor stays solid via its own body.
    const locked = this.adoptLock > 0;
    if (locked) this.adoptLock--;
    this.setWallPhase(this.inLaneClimb() || this.escapeFrames > 0 || locked);

    // 1. The Matter physics for this frame, then the mask slide that makes
    //    pixel staircases behave like ramps (no bounce, no catch-and-pop).
    //    Skipped only while drained — the seat hold runs AFTER and re-pins,
    //    which kills the plunger shake without starving the launch.
    if (!this.lost && !locked) {
      Matter.Engine.update(this.sim, frameMs / 2);
      this.clampSpeed();
      if (!this.inLaneClimb()) this.slideOnMask();
      this.clampPlayfield();
      // Keep climb speed against gravity: a one-shot −3.5 impulse dies to ~0
      // ~35px up, far short of the lane mouth (~70px), and the ball drops back.
      if (this.inLaneClimb() && this.ball.velocity.y < 0) {
        const target = -LAUNCH_SPEED * 0.92;
        if (this.ball.velocity.y > target) {
          this.ball.velocity.y = target;
          prev(this.ball).y = this.ball.position.y - target;
        }
      }
      Matter.Engine.update(this.sim, frameMs / 2);
      this.clampSpeed();
      if (!this.inLaneClimb()) this.slideOnMask();
      this.clampPlayfield();
    }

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

    // 7. Drain below the playfield: freeze the ball (an endless fall drives
    //    $52 to $ff and the sprite Y = $52+$32 wraps onto the top of the
    //    screen), then respawn at the plunger seat when the original's $35
    //    countdown finishes — or after a short grace if $35 never moves.
    if (!this.lost && this.ball.position.y >= 0xcf) {
      this.lost = true;
      this.drainFrames = 0;
      m[0x150e] = 0x89;
      m[0x35] = 0x80;
    }
    if (this.lost) {
      this.drainFrames++;
      const b = this.ball;
      b.velocity.x = 0;
      b.velocity.y = 0;
      prev(b).x = b.position.x;
      prev(b).y = b.position.y;
      // Keep $52 <= 200 so $52+$32 never wraps the hardware sprite to raster
      // top while the drain delay ticks.
      if (b.position.y > 200) {
        b.position.y = 200;
        prev(b).y = 200;
      }
      const countdownDone = m[0x35] === 0 || m[0x35] === 1;
      if (countdownDone || this.drainFrames > 140) {
        // Same effect as the original's seat-restore (f21c2 / per-table
        // equivalents) but with THIS table's seat — f21c2 hardcodes $bf,$a4
        // which is only correct on table 1.
        m[0x51] = this.seat.x;
        m[0x52] = this.seat.y;
        m[0x53] = this.seat.x;
        m[0x54] = this.seat.y;
        m[0x57] = 0;
        m[0x58] = 0;
        m[0x40] = 0x04;
        m[0x6a] = 0x02;
        m[0x35] = 0;
        m[0x150e] = 0;
        this.ball.position.x = this.seat.x;
        this.ball.position.y = this.seat.y - 0.5;
        prev(this.ball).x = this.ball.position.x;
        prev(this.ball).y = this.ball.position.y;
        this.ball.velocity.x = 0;
        this.ball.velocity.y = 0;
        this.posWritten = { x: this.seat.x, y: this.seat.y };
        this.velWritten = { x: 0, y: 0 };
        this.lost = false;
        this.launchCooldown = 6;
        this.exitPush = 0;
        this.idleFrames = 0;
        this.adoptLock = 45;
      }
    }

    // 8. The plunger launch: the original pushes the ball with the plunger tip
    //    inside the now-guarded mover ($3577) — with that dead, synthesise the
    //    same impulse the original would give when the plunger fires ($6a 4 -> 1).
    this.plungerLaunch(m);
    if (this.launchCooldown > 0) this.launchCooldown--;

    // 9. The seat hold: while the ball rests at the plunger seat, pin it to the
    //     exact spawn position so the original's launch check ($51/$52 exact
    //     match) can fire.  The launch velocity (LAUNCH_SPEED) is far above the
    //     hold's speed threshold, so a launched ball is never held back.
    this.holdSeat(m);

    const pe = this.ball.position;
    // 9b. While the launch is still climbing the lane, keep x centred so a
    //     graze against the side wall can't shove the ball into a lane graphic
    //     (tables 2/3 have rails and gates crossing the corridor).
    if (this.ball.velocity.y < 0 &&
        pe.y < this.seat.y && pe.y > this.laneExitY - 2 &&
        Math.abs(pe.x - this.seat.x) <= 6 &&
        this.exitPush === 0 && // never eat the mouth-exit kick's vx
        (this.launchCooldown > 0 || pe.y < this.seat.y - 4)) {
      // Velocity-only centre: never snap the position unless the ball has
      // drifted more than 2px (a snap is a visible teleport).
      this.ball.velocity.x = 0;
      prev(this.ball).x = pe.x;
      if (Math.abs(pe.x - this.seat.x) > 2) {
        pe.x = this.seat.x;
        prev(this.ball).x = this.seat.x;
      }
    }
    // Past the mouth: bleed the pure-up rocket so the ball arcs into the
    // playfield instead of exiting through the top of the screen (t3).
    if (pe.y < this.laneExitY && this.ball.velocity.y < -3.0) {
      this.ball.velocity.y = -3.0;
      prev(this.ball).y = pe.y - (-3.0);
    }
    // 10. Lane mouth exit: once the ball clears the plunger lane (crosses the
    //     per-table laneExitY moving up while still over the lane), give it a
    //     leftward kick so it arcs into the playfield instead of falling
    //     straight back down the lane. Then keep nudging left for a few frames
    //     until it is clear of the lane posts — tables 2/3 have ladder
    //     geometry right at the mouth that can wedge a one-shot nudge.
    const nearMouth = pe.y < this.laneExitY + 8 && pe.y > this.laneExitY - 12;
    const overLane = Math.abs(pe.x - this.seat.x) <= 8;
    // Crossing lastY >= mouth > pe.y already means the ball rose out of the
    // lane (y decreased). Do NOT also require velocity.y < 0: on table 3 the
    // mouth ceiling zeros vy in the same substep as the crossing, which used
    // to swallow the kick and drop the ball back into the plunger.
    if (this.lastY >= this.laneExitY && pe.y < this.laneExitY && overLane) {
      // Velocity-only kick — rewriting prev.x here would snap the ball sideways.
      this.ball.velocity.x = LANE_EXIT_VX;
      prev(this.ball).x = pe.x - LANE_EXIT_VX;
      this.exitPush = LANE_EXIT_PUSH;
      // Also bleed the vertical rocket here (one-shot): the climb hold may
      // have left vy at −6, which sends t3 out the top of the screen.
      if (this.ball.velocity.y < -3.0) {
        this.ball.velocity.y = -3.0;
        prev(this.ball).y = pe.y - (-3.0);
      }
    }
    if (this.exitPush > 0 && nearMouth && overLane &&
        pe.x > this.seat.x - 8 && !this.lost) {
      if (this.ball.velocity.x > LANE_EXIT_VX) {
        this.ball.velocity.x = LANE_EXIT_VX;
        prev(this.ball).x = pe.x - LANE_EXIT_VX;
      }
      this.exitPush--;
    }
    this.lastY = pe.y;

    // 11. Anti-wedge: dead-still away from the seat/drain → nudge free
    //     instead of freezing inside a 1px mask pocket.
    const idleSpeed = Math.hypot(this.ball.velocity.x, this.ball.velocity.y);
    const atSeat = Math.hypot(pe.x - this.seat.x, pe.y - this.seat.y) <= 2;
    if (!this.lost && !atSeat && idleSpeed < 0.05 && this.launchCooldown <= 0) {
      this.idleFrames++;
      if (this.idleFrames > 30) {
        // Phase through the pocket briefly + hard impulse — a soft nudge
        // just re-wedges in the same 1px diagonal (t1 @ 183,39).
        this.escapeFrames = 10;
        // Playfield centre is LEFT of the plunger on every table — push left
        // unless we're already against the left border.
        const nx = pe.x > 36 ? -1 : 1;
        this.ball.velocity.x = nx * 2.2;
        this.ball.velocity.y = 1.5; // down into open space, not up off the top
        prev(this.ball).x = pe.x - nx * 2.2;
        prev(this.ball).y = pe.y - 1.5;
        this.idleFrames = 0;
      }
    } else {
      this.idleFrames = 0;
    }
    if (this.escapeFrames > 0) this.escapeFrames--;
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
    // $58 = $e0 (up), $57 = 0 — the original's launch pair (kept for the state
    // machine). The Matter impulse is calibrated separately: the raw $e0 decode
    // only lifts the ball ~9px, far short of the lane mouth at y=94.
    // Write positionPrev directly: Body.setVelocity scales by
    // deltaTime/baseDelta (0.6 at 10ms steps) and would shrink the impulse.
    const b = this.ball;
    prev(b).x = b.position.x;
    prev(b).y = b.position.y + LAUNCH_SPEED;
    b.velocity.x = 0;
    b.velocity.y = -LAUNCH_SPEED;
    m[0x57] = 0x00;
    m[0x58] = 0xe0;
    this.velWritten = { x: 0x00, y: 0xe0 };
    this.launchCooldown = 6;
    this.idleFrames = 0;
  }

  private adopt(mem: MechanicusEngine['mem'], m: Uint8Array): void {
    const moved = m[0x51] !== this.posWritten.x || m[0x52] !== this.posWritten.y;
    const velChanged = m[0x57] !== this.velWritten.x || m[0x58] !== this.velWritten.y;
    if (this.adoptLock > 0) {
      // Swallow the original's writes (keep baselines in sync so the lock
      // expiry does not replay them as one giant jump).
      if (moved || velChanged) {
        this.posWritten = { x: m[0x51], y: m[0x52] };
        this.velWritten = { x: m[0x57], y: m[0x58] };
      }
      return;
    }
    if (moved || velChanged) {
      const regs = mem.regs;
      const saved = { a: regs.a, x: regs.x, y: regs.y, p: regs.p };
      try {
        if (moved) {
          // Only real teleports (capture / seat restore) move the ball. A 1px
          // rounding write from the original is ignored — adopting it every
          // frame makes the ball jitter around the mask.
          const tx = clampByte(m[0x51]);
          const ty = clampByte(m[0x52]);
          const jump = Math.hypot(tx - this.ball.position.x, ty - this.ball.position.y);
          if (jump >= 2) {
            this.ball.position.x = tx;
            this.ball.position.y = ty;
            prev(this.ball).x = tx;
            prev(this.ball).y = ty;
            this.lost = false; // a teleport back into play clears the drain flag
          }
        }
        if (velChanged) {
          // The plunger writes a pure-up pair ($57=0, $58 with the sign bit
          // set). The raw decode of $e0/$f3/$ff is far too weak to clear the
          // lane — use the calibrated Matter impulse instead. Other velocity
          // writes (kicks, etc.) pass through.
          const nearSeat =
            Math.hypot(this.ball.position.x - this.seat.x,
                       this.ball.position.y - this.seat.y) <= 6;
          const pureUp = m[0x57] === 0x00 && (m[0x58] & 0x80) !== 0;
          const isLaunch = pureUp && nearSeat;
          let px: { x: number; y: number };
          if (isLaunch) {
            px = { x: 0, y: -LAUNCH_SPEED };
          } else {
            const v = decodeVel(m[0x57], m[0x58]); // px/ms
            px = { x: v.x * 10, y: v.y * 10 }; // px per 10ms substep
          }
          prev(this.ball).x = this.ball.position.x - px.x;
          prev(this.ball).y = this.ball.position.y - px.y;
          this.ball.velocity.x = px.x;
          this.ball.velocity.y = px.y;
          // A launch-sized velocity written by the original (the F1 scan or the
          // gate kick) gets the same hold cooldown as the synthetic plunger push.
          if (isLaunch || Math.hypot(px.x, px.y) > 0.8) this.launchCooldown = 6;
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

  /** True while a fresh launch is still rising inside the plunger lane.
   *  Stays on for the whole climb (not just the 6-frame cooldown) so the ball
   *  can pass the thin lane graphics on tables 2/3 all the way to the mouth. */
  private inLaneClimb(): boolean {
    if (this.lost) return false;
    const p = this.ball.position;
    // Rising, still between seat and lane mouth, centred in the corridor.
    return this.ball.velocity.y < 0 &&
      p.y < this.seat.y && p.y > this.laneExitY - 2 &&
      Math.abs(p.x - this.seat.x) <= 6 &&
      // Stop phasing once the ball has clearly fallen back or left the lane.
      (this.launchCooldown > 0 || p.y < this.seat.y - 4);
  }

  /** Phases the ball through walls (but not the seat floor / flippers) while
   *  the plunger shot climbs the lane. */
  private setWallPhase(on: boolean): void {
    // Ball keeps category 0x0001. Walls are 0x0002, flippers 0x0004, floor shares wall.
    // When phasing: collide only with flippers (mask = 0x0004).
    const mask = on ? 0x0004 : 0xFFFF;
    if (this.ball.collisionFilter.mask !== mask) this.ball.collisionFilter.mask = mask;
    // Seat floor must stay solid even while phasing — flip it to flipper cat
    // is wrong; instead give the floor its own category and always collide.
    if (this.laneFloor) {
      const floorCat = 0x0008;
      this.laneFloor.collisionFilter.category = floorCat;
      this.laneFloor.collisionFilter.mask = 0xFFFF;
      if (on) this.ball.collisionFilter.mask = 0x0004 | floorCat;
      else this.ball.collisionFilter.mask = 0xFFFF;
    }
  }

  /** C64-style mask contact: push the ball out of solid pixels and keep only
   *  the tangential velocity (slide). Pixel staircases therefore act as ramps —
   *  the ball rides them instead of bouncing step-to-step. */
  private slideOnMask(): void {
    if (this.lost) return;
    const mask = this.geom.mask;
    const b = this.ball;
    const p = b.position;
    const r = BALL_R;
    const x0 = Math.floor(p.x - r - 1);
    const x1 = Math.ceil(p.x + r + 1);
    const y0 = Math.floor(p.y - r - 1);
    const y1 = Math.ceil(p.y + r + 1);
    let bestPen = 0;
    let nx = 0;
    let ny = -1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (x < 0 || x >= 256 || y < 0 || y >= 256) continue;
        if (!mask[y * 256 + x]) continue;
        // Seat pocket: the 1px walls beside/under the plunger seat have
        // degenerate normals that eject the ball straight up on respawn.
        if (Math.abs(x - this.seat.x) <= 2 && Math.abs(y - this.seat.y) <= 2) continue;
        // Circle vs pixel AABB: closest point on the pixel to the ball centre.
        const qx = Math.max(x, Math.min(p.x, x + 1));
        const qy = Math.max(y, Math.min(p.y, y + 1));
        const dx = p.x - qx;
        const dy = p.y - qy;
        const distSq = dx * dx + dy * dy;
        if (distSq >= r * r) continue;
        const dist = Math.sqrt(distSq);
        const pen = r - dist;
        if (pen > bestPen) {
          bestPen = pen;
          if (dist > 1e-6) {
            nx = dx / dist;
            ny = dy / dist;
          } else {
            // Centre buried in the pixel — eject upward (floor-like).
            nx = 0;
            ny = -1;
          }
        }
      }
    }
    if (bestPen <= 0) return;
    const push = Math.min(bestPen, SLIDE_PUSH_CAP);
    p.x += nx * push;
    p.y += ny * push;
    const v = b.velocity;
    const vn = v.x * nx + v.y * ny;
    if (vn < 0) {
      // Kill only the inward component — tangential speed (the slide) stays.
      v.x -= vn * nx;
      v.y -= vn * ny;
    }
    // Contact friction on the tangent: without it a shallow pixel staircase
    // converts gravity into unbounded lateral speed and the ball rockets
    // off the left/right edge of the mask (no collisions out there →
    // freeze at y=200 until the drain respawn).
    const tx = -ny;
    const ty = nx;
    const vt = v.x * tx + v.y * ty;
    const mu = 0.18;
    v.x -= vt * tx * mu;
    v.y -= vt * ty * mu;
    prev(b).x = p.x - v.x;
    prev(b).y = p.y - v.y;
  }

  /** Scans up from the seat along the plunger lane and returns the y where
   *  the flanking side walls finally give out (the lane mouth). Falls back to
   *  seat.y - 70 when no clear corridor is found. */
  private findLaneExitY(sx: number, sy: number): number {
    const mask = this.geom.mask;
    const solid = (x: number, y: number): boolean =>
      x >= 0 && x < 256 && y >= 0 && y < 256 && !!mask[y * 256 + x];
    // Nearest wall pixels left/right of the seat on the seat row.
    let wallL = -1, wallR = -1;
    for (let x = sx - 1; x >= Math.max(0, sx - 8); x--) if (solid(x, sy)) { wallL = x; break; }
    for (let x = sx + 1; x <= Math.min(255, sx + 8); x++) if (solid(x, sy)) { wallR = x; break; }
    if (wallL < 0 || wallR < 0) return Math.max(0, sy - 70);
    // Walk upward; the exit is the first row (below the seat) where either
    // flank has no wall pixel within 2px of its seat-row column.
    for (let y = sy - 1; y >= Math.max(0, sy - 120); y--) {
      let hasL = false, hasR = false;
      for (let dx = -2; dx <= 2; dx++) {
        if (solid(wallL + dx, y)) hasL = true;
        if (solid(wallR + dx, y)) hasR = true;
      }
      if (!hasL || !hasR) return y + 1;
    }
    return Math.max(0, sy - 70);
  }

  /** Pins a resting ball to the exact seat position (the launch check needs it). */
  private holdSeat(m: Uint8Array): void {
    // During post-respawn cooldown the ball must stay pinned (physics can
    // still nudge it); a real launch has speed > 2.5 and is never caught.
    if (this.lost) return;
    if (this.launchCooldown > 0 && this.adoptLock === 0) return;
    const p = this.ball.position;
    const v = this.ball.velocity;
    const dist = Math.hypot(p.x - this.seat.x, p.y - this.seat.y);
    const speed = Math.hypot(v.x, v.y);
    // Catch radius 1.5: floor contact settles the ball at seat.y (r=1 resting
    // on the pixel row below), which is exactly 0.5 away from a seat.y-0.5
    // pin — the old 1px window let gravity win every other frame (shake).
    if (dist > 1.5 || speed > 2.5) return;
    // Exact seat: floor top is seat.y+1, so centre seat.y rests ON it with
    // zero penetration. Math.round(seat.y) === seat.y for integer seats, so
    // the original's $52 check still passes.
    const y = this.seat.y;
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
    this.idleFrames = 0;
    this.escapeFrames = 0;
  }

  /** Hard walls at the mask edges — the mask itself is empty outside
   *  [0,255], so without this a slope rocket leaves all collisions behind. */
  private clampPlayfield(): void {
    const b = this.ball;
    const p = b.position;
    const v = b.velocity;
    const r = BALL_R;
    if (p.x < r) {
      p.x = r;
      if (v.x < 0) v.x = 0;
      prev(b).x = p.x - v.x;
    } else if (p.x > 255 - r) {
      p.x = 255 - r;
      if (v.x > 0) v.x = 0;
      prev(b).x = p.x - v.x;
    }
    if (p.y < r) {
      p.y = r;
      if (v.y < 0) v.y = 0;
      prev(b).y = p.y - v.y;
    }
    // Below the drain line the drain handler owns the ball — don't fight it.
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
