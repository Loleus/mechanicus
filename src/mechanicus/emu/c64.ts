// Compact, line-based Commodore 64 (PAL) used to run the ORIGINAL Mechanicus machine code.
//
// - 6510 CPU (cpu6502.ts), 64 KiB RAM, $01 banking, colour RAM.
// - VIC-II: raster IRQ, badline cycle stealing, text / multicolour / ECM / bitmap modes,
//   hires + multicolour sprites with priorities, expansion and collisions, per-line register
//   latching (enough for the raster splits used by the intro, menu, tables and highscores).
//   Sprites follow the real VIC-II sequencer (DMA/MCBASE/Y-expansion flip-flop, Y compare at
//   cycle 55, display from the line after the match) and steal CPU cycles for their fetches —
//   the GAME OVER starfield re-triggers sprites 6/7 every 21 lines with cycle-exact code.
// - CIA 1/2: timers, IRQ/NMI, keyboard matrix (forward and reverse scan), joysticks.
// - SID: registers are not synthesised here; every write is captured per frame and streamed to
//   the cycle-accurate WebSid WASM core (audio/sidAudio.ts).
// - No Commodore ROMs are shipped: Mechanicus switches them off ($01=$35) and never calls them.
//   A tiny RTS/RTI stub stands in for the KERNAL during the first instructions of the program.

import { CPU6502 } from './cpu6502';

export const SCREEN_W = 384;
export const SCREEN_H = 272;
/** First rendered raster line (PAL visible area 272 lines). */
const FIRST_LINE = 19;
const LINES_PER_FRAME = 312;
const CYCLES_PER_LINE = 63;
/** CPU cycle within a line at which its visible pixels are latched (see stepLine). */
const RENDER_CYCLE = 52;
const BADLINE_RENDER_CYCLE = 11;
/** CPU cycles left on a bad line: 1-11 and 55-63 (the VIC owns the bus from cycle 12 to 54). */
const BADLINE_CPU_CYCLES = 20;
/** CPU cycle at which the VIC compares sprite Y (cycle 55; after the stall on a bad line). */
const SPRITE_CHECK_CYCLE = 55;
const BADLINE_SPRITE_CHECK_CYCLE = 11;
/** PAL C64 frame rate: 985248 Hz / (312 * 63). */
export const PAL_FPS = 985248 / (LINES_PER_FRAME * CYCLES_PER_LINE);

/** Pepto PAL palette (default) and Colodore. Values are 0xRRGGBB. */
export const PALETTES = {
  pepto: [
    0x000000, 0xffffff, 0x68372b, 0x70a4b2, 0x6f3d86, 0x588d43, 0x352879, 0xb8c76f,
    0x6f4f25, 0x433900, 0x9a6759, 0x444444, 0x6c6c6c, 0x9ad284, 0x6c5eb5, 0x959595,
  ],
  colodore: [
    0x000000, 0xffffff, 0x813338, 0x75cec8, 0x8e3c97, 0x56ac4d, 0x2e2c9b, 0xedf171,
    0x8e5029, 0x553800, 0xc46c71, 0x4a4a4a, 0x7b7b7b, 0xa9ff9f, 0x706deb, 0xb2b2b2,
  ],
  vice: [
    0x000000, 0xffffff, 0x880000, 0xaaffee, 0xcc44cc, 0x00cc55, 0x0000aa, 0xeeee77,
    0xdd8855, 0x664400, 0xff7777, 0x333333, 0x777777, 0xaaff66, 0x0088ff, 0xbbbbbb,
  ],
} as const;
export type PaletteName = keyof typeof PALETTES;

class CIA {
  pra = 0xff; prb = 0xff; ddra = 0; ddrb = 0;
  ta = 0xffff; tb = 0xffff; tal = 0xffff; tbl = 0xffff;
  cra = 0; crb = 0; icrMask = 0; icr = 0;

  tick(cyc: number): void {
    if (this.cra & 1) {
      this.ta -= cyc;
      while (this.ta < 0) {
        this.icr |= 1;
        this.ta += this.tal + 1;
        if (this.cra & 8) { this.cra &= ~1; this.ta = this.tal; break; }
        if ((this.crb & 0x41) === 0x41) this.tbStep(1);
      }
    }
    if ((this.crb & 1) && !(this.crb & 0x40)) this.tbStep(cyc);
  }

  private tbStep(n: number): void {
    this.tb -= n;
    while (this.tb < 0) {
      this.icr |= 2;
      this.tb += this.tbl + 1;
      if (this.crb & 8) { this.crb &= ~1; this.tb = this.tbl; break; }
    }
  }

  get irqLine(): boolean { return (this.icr & this.icrMask & 0x1f) !== 0; }
}

export type Trap = (m: C64) => void | 'stop';

export class C64 {
  readonly ram = new Uint8Array(65536);
  readonly colorRam = new Uint8Array(1024);
  readonly vic = new Uint8Array(0x40);
  readonly sid = new Uint8Array(0x20);
  readonly cia1 = new CIA();
  readonly cia2 = new CIA();
  readonly cpu: CPU6502;
  /** Keyboard matrix: [column (PA bit)] -> row bits, 0 = pressed. */
  readonly keyMatrix = new Uint8Array(8).fill(0xff);
  joy1 = 0xff;
  joy2 = 0xff;
  /** Rendered frame, 384x272, little-endian RGBA (ready for ImageData). */
  readonly frame = new Uint32Array(SCREEN_W * SCREEN_H);
  frameCount = 0;
  raster = 0;
  readonly traps = new Map<number, Trap>();
  /** SID writes of the frame being emulated: flat [reg, value, reg, value, ...]. */
  sidWrites: number[] = [];
  onFrame: ((m: C64) => void) | null = null;

  private port01 = 0x37;
  private ddr00 = 0x2f;
  private vicIrq = 0;
  private spriteSpriteColl = 0;
  private spriteBgColl = 0;
  private nmiPending = false;
  private nmiLatch = false;
  private stopped = false;
  private readonly kernalStub = new Uint8Array(0x2000).fill(0x60);
  private palette = new Uint32Array(16);

  // Per-line scratch buffers (no allocations in the render loop).
  private readonly lineCol = new Uint32Array(SCREEN_W);
  private readonly fg = new Uint8Array(SCREEN_W);
  private readonly sprOcc = new Int8Array(SCREEN_W);
  private readonly sprCol = new Uint32Array(SCREEN_W);
  private readonly sprPri = new Uint8Array(SCREEN_W);
  // VIC-II sprite sequencer state.
  private readonly sprDma = new Uint8Array(8);
  private readonly sprMcBase = new Uint8Array(8);
  private readonly sprExpFF = new Uint8Array(8).fill(1);
  /** Sprite data row (0-20) shown on the current line, -1 = sprite not displayed. */
  private readonly sprRow = new Int8Array(8).fill(-1);
  /** CPU cycles taken by sprite fetches at the start / end of the current line. */
  private stealStart = 0;
  /** Vertical border flip-flop: set on the bottom compare line, cleared on the top one (with DEN). */
  private vBorder = 1;
  /** VIC video counters (VCBASE, RC) and display/idle state, see renderLine. */
  private vcBase = 0;
  private rc = 0;
  private displayState = 0;
  private curBadLine = false;
  private stealEnd = 0;

  constructor(palette: PaletteName = 'pepto') {
    this.kernalStub[0x1f00] = 0x40; // $ff00: RTI for stray interrupts while the stub is mapped
    for (const v of [0x1ffa, 0x1ffc, 0x1ffe]) { this.kernalStub[v] = 0x00; this.kernalStub[v + 1] = 0xff; }
    this.setPalette(palette);
    this.cpu = new CPU6502((a) => this.read(a), (a, v) => this.write(a, v));
    this.reset();
  }

  /** Power-on state as left by the KERNAL (CIA data directions, VIC bank 0, PAL flag). */
  reset(): void {
    this.ram.fill(0);
    this.colorRam.fill(0);
    this.vic.fill(0);
    this.sid.fill(0);
    this.ram[0] = 0x2f; this.ram[1] = 0x37;
    this.port01 = 0x37; this.ddr00 = 0x2f;
    Object.assign(this.cia1, { pra: 0x7f, prb: 0xff, ddra: 0xff, ddrb: 0, cra: 0, crb: 0, icr: 0, icrMask: 0 });
    Object.assign(this.cia2, { pra: 0x97, prb: 0xff, ddra: 0x3f, ddrb: 0, cra: 0, crb: 0, icr: 0, icrMask: 0 });
    this.ram[0x02a6] = 1; // KERNAL PAL/NTSC flag: PAL
    this.vicIrq = 0;
    this.raster = 0;
    this.sprDma.fill(0); this.sprMcBase.fill(0); this.sprExpFF.fill(1); this.sprRow.fill(-1);
    this.stealStart = this.stealEnd = 0;
    this.vBorder = 1;
    this.vcBase = this.rc = this.displayState = 0;
    this.curBadLine = false;
    this.frameCount = 0;
    this.keyMatrix.fill(0xff);
    this.sidWrites = [];
    this.nmiPending = false;
    this.nmiLatch = false;
    const cpu = this.cpu;
    cpu.a = cpu.x = cpu.y = 0; cpu.sp = 0xf6; cpu.setP(0x24); cpu.jammed = false; cpu.cycles = 0;
  }

  setPalette(name: PaletteName): void {
    const src = PALETTES[name] ?? PALETTES.pepto;
    for (let i = 0; i < 16; i++) {
      const c = src[i];
      // RGBA bytes in memory order (little-endian Uint32 => 0xAABBGGRR).
      this.palette[i] = (0xff000000 | ((c & 0xff) << 16) | (c & 0xff00) | ((c >> 16) & 0xff)) >>> 0;
    }
  }

  // ---------------------------------------------------------------- memory
  private ioVisible(): boolean { const p = this.port01 & 7; return (p & 3) !== 0 && (p & 4) !== 0; }

  read(a: number): number {
    if (a >= 0xa000) {
      const p = this.port01 & 7;
      if (a < 0xc000) return this.ram[a];
      if (a >= 0xe000) return (p & 2) ? this.kernalStub[a - 0xe000] : this.ram[a];
      if (a >= 0xd000 && (p & 3)) return (p & 4) ? this.ioRead(a) : 0;
      return this.ram[a];
    }
    if (a === 1) return (this.port01 & this.ddr00) | (~this.ddr00 & 0x17);
    if (a === 0) return this.ddr00;
    return this.ram[a];
  }

  write(a: number, v: number): void {
    if (a === 0) { this.ddr00 = v; return; }
    if (a === 1) { this.port01 = v; this.ram[1] = v; return; }
    if (a >= 0xd000 && a < 0xe000 && this.ioVisible()) { this.ioWrite(a, v); return; }
    this.ram[a] = v;
  }

  private ioRead(a: number): number {
    if (a < 0xd400) {
      const r = a & 0x3f;
      switch (r) {
        case 0x11: return (this.vic[0x11] & 0x7f) | ((this.raster & 0x100) >> 1);
        case 0x12: return this.raster & 0xff;
        case 0x19: return this.vicIrq | ((this.vicIrq & this.vic[0x1a] & 0x0f) ? 0x80 : 0) | 0x70;
        case 0x1a: return this.vic[0x1a] | 0xf0;
        case 0x1e: { const v = this.spriteSpriteColl; this.spriteSpriteColl = 0; return v; }
        case 0x1f: { const v = this.spriteBgColl; this.spriteBgColl = 0; return v; }
        default:
          if (r >= 0x20 && r < 0x2f) return this.vic[r] | 0xf0;
          if (r >= 0x2f) return 0xff;
          return this.vic[r];
      }
    }
    if (a < 0xd800) {
      const r = a & 0x1f;
      if (r === 0x1b) return (Math.random() * 256) | 0; // OSC3 noise
      if (r === 0x1c) return 0;
      if (r === 0x19 || r === 0x1a) return 0xff;
      return 0;
    }
    if (a < 0xdc00) return this.colorRam[a - 0xd800] | 0xf0;
    if (a < 0xdd00) return this.ciaRead(this.cia1, a & 0x0f, true);
    if (a < 0xde00) return this.ciaRead(this.cia2, a & 0x0f, false);
    return 0xff;
  }

  private ioWrite(a: number, v: number): void {
    if (a < 0xd400) {
      const r = a & 0x3f;
      if (r === 0x19) { this.vicIrq &= ~v & 0x0f; return; }
      // The Y-expansion flip-flop stays set while the sprite's $d017 bit is clear.
      if (r === 0x17) for (let s = 0; s < 8; s++) if (!((v >> s) & 1)) this.sprExpFF[s] = 1;
      this.vic[r] = v;
      return;
    }
    if (a < 0xd800) {
      const r = a & 0x1f;
      if (r < 0x19) { this.sid[r] = v; this.sidWrites.push(r, v); }
      return;
    }
    if (a < 0xdc00) { this.colorRam[a - 0xd800] = v & 0x0f; return; }
    if (a < 0xdd00) { this.ciaWrite(this.cia1, a & 0x0f, v); return; }
    if (a < 0xde00) this.ciaWrite(this.cia2, a & 0x0f, v);
  }

  private ciaRead(c: CIA, r: number, isCia1: boolean): number {
    switch (r) {
      case 0: {
        let v = (c.pra | ~c.ddra) & 0xff;
        if (isCia1) {
          v &= this.joy2;
          // Reverse scan: rows driven low on port B pull matching columns low.
          const rows = (c.prb | ~c.ddrb) & 0xff;
          for (let col = 0; col < 8; col++) if ((~this.keyMatrix[col] & ~rows & 0xff) !== 0) v &= ~(1 << col);
        }
        return v & 0xff;
      }
      case 1: {
        let v = (c.prb | ~c.ddrb) & 0xff;
        if (isCia1) {
          const cols = (c.pra | ~c.ddra) & this.joy2 & 0xff;
          for (let col = 0; col < 8; col++) if (!(cols & (1 << col))) v &= this.keyMatrix[col];
          v &= this.joy1;
        }
        return v & 0xff;
      }
      case 2: return c.ddra;
      case 3: return c.ddrb;
      case 4: return c.ta & 0xff;
      case 5: return (c.ta >> 8) & 0xff;
      case 6: return c.tb & 0xff;
      case 7: return (c.tb >> 8) & 0xff;
      case 13: { const v = c.icr | (c.irqLine ? 0x80 : 0); c.icr = 0; return v; }
      case 14: return c.cra;
      case 15: return c.crb;
      default: return 0;
    }
  }

  private ciaWrite(c: CIA, r: number, v: number): void {
    switch (r) {
      case 0: c.pra = v; break;
      case 1: c.prb = v; break;
      case 2: c.ddra = v; break;
      case 3: c.ddrb = v; break;
      case 4: c.tal = (c.tal & 0xff00) | v; break;
      case 5: c.tal = (c.tal & 0xff) | (v << 8); if (!(c.cra & 1)) c.ta = c.tal; break;
      case 6: c.tbl = (c.tbl & 0xff00) | v; break;
      case 7: c.tbl = (c.tbl & 0xff) | (v << 8); if (!(c.crb & 1)) c.tb = c.tbl; break;
      case 13: if (v & 0x80) c.icrMask |= v & 0x1f; else c.icrMask &= ~v & 0x1f; break;
      case 14: if (v & 0x10) c.ta = c.tal; c.cra = v & ~0x10; break;
      case 15: if (v & 0x10) c.tb = c.tbl; c.crb = v & ~0x10; break;
      default: break;
    }
  }

  // ------------------------------------------------------------- input
  press(col: number, row: number): void { this.keyMatrix[col] &= ~(1 << row); }
  release(col: number, row: number): void { this.keyMatrix[col] |= 1 << row; }
  releaseAll(): void { this.keyMatrix.fill(0xff); this.joy1 = this.joy2 = 0xff; }
  /** RESTORE key: edge-triggered NMI. */
  restore(): void { this.nmiPending = true; }

  // ---------------------------------------------------------- execution
  private stepLine(): void {
    const cpu = this.cpu;
    const vic = this.vic;
    const cmpLine = vic[0x12] | ((vic[0x11] & 0x80) << 1);
    if (this.raster === cmpLine) this.vicIrq |= 1;
    let budget = CYCLES_PER_LINE;
    const badLine = (vic[0x11] & 0x10) && this.raster >= 0x30 && this.raster <= 0xf7 && (this.raster & 7) === (vic[0x11] & 7);
    if (badLine) budget = BADLINE_CPU_CYCLES;
    this.curBadLine = !!badLine;
    this.spriteLineStart();
    const stealStart = this.stealStart;
    budget = Math.max(1, budget - stealStart - this.stealEnd);
    const target = cpu.cycles + budget;
    // The visible part of a line is drawn from the register state at the end of the display
    // window (~cycle 52; on a bad line the CPU only gets ~12 cycles before the VIC stalls it).
    // Writes after that point belong to the next line — e.g. the menu switches charset/multicolor
    // at the end of line 202, timed with NOPs to land in the right border.
    const renderAt = cpu.cycles + Math.max(0, (badLine ? BADLINE_RENDER_CYCLE : RENDER_CYCLE) - stealStart);
    const spriteAt = cpu.cycles + Math.max(0, (badLine ? BADLINE_SPRITE_CHECK_CYCLE : SPRITE_CHECK_CYCLE) - stealStart);
    let rendered = false;
    let spritesChecked = false;
    const traps = this.traps;
    while (cpu.cycles < target) {
      if (!rendered && cpu.cycles >= renderAt) { this.renderLine(this.raster); rendered = true; }
      if (!spritesChecked && cpu.cycles >= spriteAt) { this.spriteLineCheck(); spritesChecked = true; }
      if (((this.vicIrq & vic[0x1a] & 0x0f) || this.cia1.irqLine) && !cpu.i) cpu.irq();
      const nmiLine = this.cia2.irqLine || this.nmiPending;
      if (nmiLine && !this.nmiLatch) { this.nmiLatch = true; this.nmiPending = false; cpu.nmi(); }
      if (!nmiLine) this.nmiLatch = false;
      if (traps.size) {
        const t = traps.get(cpu.pc);
        if (t && t(this) === 'stop') { this.stopped = true; return; }
      }
      const c0 = cpu.cycles;
      cpu.step();
      const d = cpu.cycles - c0;
      this.cia1.tick(d);
      this.cia2.tick(d);
    }
    if (!rendered) this.renderLine(this.raster);
    if (!spritesChecked) this.spriteLineCheck();
    this.raster++;
    if (this.raster >= LINES_PER_FRAME) {
      this.raster = 0;
      this.frameCount++;
      if (this.onFrame) this.onFrame(this);
    }
  }

  /** Cycle 15/16: MCBASE advances (every line, or every 2nd line when Y-expanded); DMA ends at 63. */
  private spriteLineStart(): void {
    for (let s = 0; s < 8; s++) {
      if (!this.sprDma[s]) continue;
      if (this.sprExpFF[s]) {
        this.sprMcBase[s] += 3;
        if (this.sprMcBase[s] >= 63) { this.sprMcBase[s] = 63; this.sprDma[s] = 0; }
      }
    }
  }

  /** Cycles 55-58: Y-expansion flip-flop, Y compare / DMA start, row latched for the next line. */
  private spriteLineCheck(): void {
    const v = this.vic;
    const line = this.raster & 0xff;
    let n02 = 0, n37 = 0;
    for (let s = 0; s < 8; s++) {
      const yexp = (v[0x17] >> s) & 1;
      if (yexp) this.sprExpFF[s] ^= 1;
      if (!this.sprDma[s] && ((v[0x15] >> s) & 1) && v[1 + s * 2] === line) {
        this.sprDma[s] = 1;
        this.sprMcBase[s] = 0;
        if (yexp) this.sprExpFF[s] = 0;
      }
      if (this.sprDma[s]) {
        this.sprRow[s] = (this.sprMcBase[s] / 3) | 0;
        if (s < 3) n02++; else n37++;
      } else this.sprRow[s] = -1;
    }
    // Sprite fetches (2 cycles each, +3 for the BA lead-in): sprites 0-2 at the end of this line,
    // sprites 3-7 at the start of the next one.
    this.stealEnd = n02 ? 2 * n02 + 3 : 0;
    this.stealStart = n37 ? 2 * n37 + (n02 ? 0 : 3) : 0;
  }

  /** Emulates whole PAL frames (stops early when a trap returns 'stop'). */
  runFrames(n: number): void {
    this.stopped = false;
    const end = this.frameCount + n;
    while (this.frameCount < end && !this.stopped) this.stepLine();
  }

  /** Emulates one frame and returns the SID writes produced during it. */
  runFrame(): number[] {
    this.sidWrites = [];
    this.runFrames(1);
    return this.sidWrites;
  }

  // ------------------------------------------------------------ VIC-II
  private vicRead(addr: number): number {
    const bank = (3 - ((this.cia2.pra | ~this.cia2.ddra) & 3)) * 0x4000;
    const a = (bank + (addr & 0x3fff)) & 0xffff;
    // Character ROM shadow in banks 0/2 — no ROM shipped, the game never uses it.
    if ((bank === 0 || bank === 0x8000) && (a & 0x7000) === 0x1000) return 0;
    return this.ram[a];
  }

  private renderLine(L: number): void {
    // Video matrix counters (cycles 14 and 58 of the line, collapsed into the render point):
    // a bad line (re)starts display state with RC=0; after the line with RC=7 the VIC falls back
    // to idle state unless a new bad line follows. This matters when YSCROLL changes late in the
    // frame: the play screen switches $d011 from $3b to $35 at line 249, so no further bad line
    // occurs and lines 251+ show idle (black) bitmap data instead of a repeated character row.
    if (L === 0) this.vcBase = 0;
    const bad = this.curBadLine;
    if (bad) { this.rc = 0; this.displayState = 1; }
    const vc = this.vcBase, rc = this.rc, display = this.displayState;
    if (display) {
      if (rc === 7) { this.vcBase = (vc + 40) & 0x3ff; if (!bad) this.displayState = 0; }
      if (this.displayState) this.rc = (rc + 1) & 7;
    }
    const y = L - FIRST_LINE;
    if (y < 0 || y >= SCREEN_H) return;
    const v = this.vic;
    const pal = this.palette;
    const W = SCREEN_W;
    const out = this.frame;
    const row = y * W;
    const border = pal[v[0x20] & 15];
    const d011 = v[0x11], d016 = v[0x16], d018 = v[0x18];
    const rsel = d011 & 8, csel = d016 & 8;
    const top = rsel ? 0x33 : 0x37, bot = rsel ? 0xfb : 0xf7;
    const den = d011 & 0x10;
    const lineCol = this.lineCol;
    const fg = this.fg;
    lineCol.fill(border);
    fg.fill(0);
    // VIC vertical border flip-flop, evaluated at the left compare position of the line with the
    // RSEL/DEN in effect then. Switching RSEL to 24 rows between lines 247 and 251 (as the play
    // screen IRQ at line $f9 does) therefore leaves the border open instead of closing it early.
    if (L === bot) this.vBorder = 1;
    else if (L === top && den) this.vBorder = 0;
    const inY = !this.vBorder;
    if (inY) {
      const xs = d016 & 7;
      const ecm = d011 & 0x40, bmm = d011 & 0x20, mcm = d016 & 0x10;
      const scr = ((d018 >> 4) & 15) * 0x400;
      const chr = ((d018 >> 1) & 7) * 0x800;
      const bmp = ((d018 >> 3) & 1) * 0x2000;
      const pr = rc;
      const b0i = v[0x21] & 15;
      const b0 = pal[b0i];
      const invalid = ecm && (bmm || mcm);
      const idleByte = this.vicRead(ecm ? 0x39ff : 0x3fff);
      const black = pal[0];
      for (let x = 0; x < 320; x++) {
        const cx = 32 + x + xs;
        if (cx >= 32 + 320 + 8) break;
        if (!display) {
          // Idle state (only visible with an opened border): the VIC shows the byte at $3fff
          // ($39ff with ECM) of the bank, '1' bits in black, '0' bits in black (bitmap) or $d021.
          const ib = 7 - (x & 7);
          const on = (idleByte >> (mcm ? ib & 6 : ib)) & (mcm ? 3 : 1);
          lineCol[cx] = on || bmm || invalid ? black : b0;
          fg[cx] = mcm ? (on >= 2 ? 1 : 0) : on;
          continue;
        }
        const col = x >> 3;
        const bit = 7 - (x & 7);
        const ci = (vc + col) & 0x3ff;
        const sc = this.vicRead(scr + ci);
        const cr = this.colorRam[ci] & 15;
        let c: number;
        let isFg: number;
        if (bmm) {
          const byte = this.vicRead(bmp + ci * 8 + pr);
          if (mcm) {
            const bits = (byte >> (bit & 6)) & 3;
            c = bits === 0 ? b0i : bits === 1 ? sc >> 4 : bits === 2 ? sc & 15 : cr;
            isFg = bits >= 2 ? 1 : 0;
          } else {
            const on = (byte >> bit) & 1;
            c = on ? sc >> 4 : sc & 15;
            isFg = on;
          }
        } else {
          const ch = ecm ? sc & 0x3f : sc;
          const byte = this.vicRead(chr + ch * 8 + pr);
          if (mcm && (cr & 8)) {
            const bits = (byte >> (bit & 6)) & 3;
            c = bits === 0 ? b0i : bits === 1 ? v[0x22] & 15 : bits === 2 ? v[0x23] & 15 : cr & 7;
            isFg = bits >= 2 ? 1 : 0;
          } else {
            const on = (byte >> bit) & 1;
            const bg = ecm ? v[0x21 + (sc >> 6)] & 15 : b0i;
            c = on ? cr : bg;
            isFg = on;
          }
        }
        lineCol[cx] = invalid ? 0xff000000 : pal[c];
        fg[cx] = isFg;
      }
      for (let cx = 32; cx < 32 + xs; cx++) { lineCol[cx] = b0; fg[cx] = 0; }
    }

    // Sprites
    const sprOn = v[0x15];
    if (sprOn) {
      const scr = ((d018 >> 4) & 15) * 0x400;
      const occ = this.sprOcc;
      const sprCol = this.sprCol;
      const sprPri = this.sprPri;
      occ.fill(-1);
      for (let s = 0; s < 8; s++) {
        if (!(sprOn & (1 << s))) continue;
        const dy = this.sprRow[s];
        if (dy < 0) continue;
        const sx = v[s * 2] | (((v[0x10] >> s) & 1) << 8);
        const xexp = (v[0x1d] >> s) & 1;
        const mc = (v[0x1c] >> s) & 1;
        const ptr = this.vicRead(scr + 0x3f8 + s) * 64;
        const d = (this.vicRead(ptr + dy * 3) << 16) | (this.vicRead(ptr + dy * 3 + 1) << 8) | this.vicRead(ptr + dy * 3 + 2);
        const pri = (v[0x1b] >> s) & 1;
        for (let i = 0; i < 24; i++) {
          let colIdx = -1;
          if (mc) {
            const b = (d >> (22 - (i & ~1))) & 3;
            if (b) colIdx = b === 1 ? v[0x25] : b === 2 ? v[0x27 + s] : v[0x26];
          } else if ((d >> (23 - i)) & 1) colIdx = v[0x27 + s];
          if (colIdx < 0) continue;
          for (let e = 0; e <= xexp; e++) {
            let cx = sx + 8 + i * (1 + xexp) + e;
            if (cx >= 504) cx -= 504;
            if (cx < 0 || cx >= W) continue;
            if (occ[cx] >= 0) { this.spriteSpriteColl |= (1 << s) | (1 << occ[cx]); continue; }
            occ[cx] = s;
            sprCol[cx] = pal[colIdx & 15];
            sprPri[cx] = pri;
            if (fg[cx]) this.spriteBgColl |= 1 << s;
          }
        }
      }
      for (let cx = 0; cx < W; cx++) {
        if (occ[cx] < 0) continue;
        if (sprPri[cx] && fg[cx]) continue;
        lineCol[cx] = sprCol[cx];
      }
    }

    // Borders (side border according to CSEL, vertical border according to RSEL/DEN)
    const left = csel ? 32 : 39, right = csel ? 352 : 343;
    if (!inY) {
      out.fill(border, row, row + W);
      // Sprites remain visible inside the open vertical border area only when DEN is off; the
      // original screens never rely on that, so the border simply covers the line.
      return;
    }
    for (let cx = 0; cx < W; cx++) out[row + cx] = (cx < left || cx >= right) ? border : lineCol[cx];
  }
}

/** C64 keyboard matrix positions [column (PA bit), row (PB bit)]. */
export const C64_KEYS = {
  DEL: [0, 0], RETURN: [0, 1], CRSR_RT: [0, 2], F7: [0, 3], F1: [0, 4], F3: [0, 5], F5: [0, 6], CRSR_DN: [0, 7],
  '3': [1, 0], W: [1, 1], A: [1, 2], '4': [1, 3], Z: [1, 4], S: [1, 5], E: [1, 6], LSHIFT: [1, 7],
  '5': [2, 0], R: [2, 1], D: [2, 2], '6': [2, 3], C: [2, 4], F: [2, 5], T: [2, 6], X: [2, 7],
  '7': [3, 0], Y: [3, 1], G: [3, 2], '8': [3, 3], B: [3, 4], H: [3, 5], U: [3, 6], V: [3, 7],
  '9': [4, 0], I: [4, 1], J: [4, 2], '0': [4, 3], M: [4, 4], K: [4, 5], O: [4, 6], N: [4, 7],
  PLUS: [5, 0], P: [5, 1], L: [5, 2], MINUS: [5, 3], PERIOD: [5, 4], COLON: [5, 5], AT: [5, 6], COMMA: [5, 7],
  POUND: [6, 0], ASTERISK: [6, 1], SEMICOLON: [6, 2], HOME: [6, 3], RSHIFT: [6, 4], EQUALS: [6, 5], UPARROW: [6, 6], SLASH: [6, 7],
  '1': [7, 0], LEFTARROW: [7, 1], CTRL: [7, 2], '2': [7, 3], SPACE: [7, 4], CBM: [7, 5], Q: [7, 6], RUNSTOP: [7, 7],
} as const satisfies Record<string, readonly [number, number]>;
export type C64Key = keyof typeof C64_KEYS;
