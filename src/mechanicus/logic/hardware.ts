// Hardware registers seen by the translated Mechanicus logic ($d000-$dfff with $01 = $35).
//
// This is NOT an emulator: nothing here executes code or counts cycles. It is the small set of
// registers the original routines read and write — the game's view of the display chip (sprite
// positions/colours, screen mode), colour RAM, the SID registers (forwarded to the audio engine),
// the keyboard matrix (filled directly from browser key events) and the VIC bank select.

import type { C64Key } from '../input/c64Keys';
import { C64_KEYS } from '../input/c64Keys';

/** Snapshot of the display registers taken after each raster interrupt handler of a frame. */
export interface DisplayBand {
  /** Raster line from which this state is shown. */
  line: number;
  /** $d000-$d02e */
  vic: Uint8Array;
  /** Video bank (0-3) selected through $dd00. */
  bank: number;
  /** Sprite pointers (screen + $3f8) at the time of the snapshot. */
  ptrs: Uint8Array;
}

export class Hardware {
  /** Display chip registers $d000-$d03f. */
  readonly vic = new Uint8Array(0x40);
  /** Colour RAM $d800-$dbff (low nibble significant). */
  readonly colorRam = new Uint8Array(0x400);
  /** Last value written to each SID register and the writes of the current frame. */
  readonly sid = new Uint8Array(0x20);
  sidWrites: number[] = [];
  /** $dd00 port value (video bank = 3 - (value & 3)). */
  dd00 = 0x03;

  /** Raster line reported by $d011/$d012. Fixed inside a raster handler, advancing otherwise. */
  line = 0;
  inIrq = false;

  // Keyboard matrix: pressed rows (PB bits) per column (PA bit).
  private readonly matrix = new Uint8Array(8);
  private readonly keyCount = new Map<C64Key, number>();
  private pra = 0xff;
  private prb = 0xff;
  private ddra = 0xff;
  private ddrb = 0x00;
  private rnd = 0x2a5f;
  private lastWasD011 = false;

  reset(): void {
    this.vic.fill(0);
    this.colorRam.fill(0);
    this.sid.fill(0);
    this.sidWrites = [];
    this.dd00 = 3;
    this.line = 0;
    this.inIrq = false;
    this.pra = 0xff; this.prb = 0xff; this.ddra = 0xff; this.ddrb = 0;
  }

  get bank(): number {
    return 3 - (this.dd00 & 3);
  }

  /** Raster line the next raster interrupt is programmed for ($d012 + bit 7 of $d011). */
  get irqLine(): number {
    return this.vic[0x12] | ((this.vic[0x11] & 0x80) << 1);
  }

  // ------------------------------------------------------------------ keyboard
  keyDown(k: C64Key): void {
    const n = this.keyCount.get(k) ?? 0;
    this.keyCount.set(k, n + 1);
    if (n === 0) this.rebuildMatrix();
  }

  keyUp(k: C64Key): void {
    const n = this.keyCount.get(k) ?? 0;
    if (n <= 1) this.keyCount.delete(k);
    else this.keyCount.set(k, n - 1);
    if (n === 1) this.rebuildMatrix();
  }

  releaseAll(): void {
    this.keyCount.clear();
    this.matrix.fill(0);
  }

  isDown(k: C64Key): boolean {
    return this.keyCount.has(k);
  }

  private rebuildMatrix(): void {
    this.matrix.fill(0);
    for (const k of this.keyCount.keys()) {
      const [col, row] = C64_KEYS[k];
      this.matrix[col] |= 1 << row;
    }
  }

  private readRows(): number {
    const cols = (this.pra | (~this.ddra & 0xff)) & 0xff;
    let rows = 0;
    for (let c = 0; c < 8; c++) if (!((cols >> c) & 1)) rows |= this.matrix[c];
    return (~rows & (this.prb | (~this.ddrb & 0xff))) & 0xff;
  }

  private readCols(): number {
    const rowsSel = (this.prb | (~this.ddrb & 0xff)) & 0xff;
    let cols = 0;
    for (let c = 0; c < 8; c++) if (this.matrix[c] & ~rowsSel & 0xff) cols |= 1 << c;
    return (~cols & (this.pra | (~this.ddra & 0xff))) & 0xff;
  }

  // ------------------------------------------------------------------ bus
  r(addr: number): number {
    const page = addr >> 8;
    if (page <= 0xd3) {
      const reg = addr & 0x3f;
      if (reg === 0x12) { this.lastWasD011 = false; return this.tickRaster() & 0xff; }
      if (reg === 0x11) {
        // `bit $d011 / bpl` + `cmp $d012` loops: only consecutive $d011 polls move the beam.
        const l = this.lastWasD011 ? this.tickRaster() : this.line;
        this.lastWasD011 = true;
        return (this.vic[0x11] & 0x7f) | ((l & 0x100) >> 1);
      }
      if (reg === 0x19) return 0x71;
      if (reg === 0x1e || reg === 0x1f) return 0;
      return this.vic[reg];
    }
    if (page <= 0xd7) {
      const reg = addr & 0x1f;
      if (reg === 0x1b || reg === 0x1c) return this.random();
      return 0;
    }
    if (page <= 0xdb) return (this.colorRam[addr & 0x3ff] & 0x0f) | 0xf0;
    if (page === 0xdc) {
      switch (addr & 0x0f) {
        case 0x00: return this.readCols();
        case 0x01: return this.readRows();
        case 0x02: return this.ddra;
        case 0x03: return this.ddrb;
        case 0x04: case 0x05: case 0x06: case 0x07: return this.random();
        default: return 0;
      }
    }
    if (page === 0xdd) return (addr & 0x0f) === 0 ? this.dd00 : 0;
    return 0;
  }

  w(addr: number, v: number): void {
    const page = addr >> 8;
    if (page <= 0xd3) { this.vic[addr & 0x3f] = v; return; }
    if (page <= 0xd7) {
      const reg = addr & 0x1f;
      if (reg <= 0x18) { this.sid[reg] = v; this.sidWrites.push(reg, v); }
      return;
    }
    if (page <= 0xdb) { this.colorRam[addr & 0x3ff] = v & 0x0f; return; }
    if (page === 0xdc) {
      switch (addr & 0x0f) {
        case 0x00: this.pra = v; break;
        case 0x01: this.prb = v; break;
        case 0x02: this.ddra = v; break;
        case 0x03: this.ddrb = v; break;
        default: break;
      }
      return;
    }
    if (page === 0xdd && (addr & 0x0f) === 0) this.dd00 = v;
  }

  /** Outside raster handlers busy-wait loops poll $d012: let the beam move on every read. */
  private tickRaster(): number {
    if (!this.inIrq) this.line = (this.line + 1) % 312;
    return this.line;
  }

  private random(): number {
    // xorshift16 — stands in for the free-running CIA timer / SID noise used as entropy.
    let x = this.rnd;
    x ^= (x << 7) & 0xffff;
    x ^= x >> 9;
    x ^= (x << 8) & 0xffff;
    this.rnd = x;
    return x & 0xff;
  }

  /**
   * Mid-handler display changes on known raster lines (the highscore starfield rewrites the
   * sprite X positions on 175 lines inside one handler): collected by the engine as extra bands.
   */
  marks: DisplayBand[] = [];
  mark(line: number, mem: Uint8Array): void {
    this.marks.push(this.snapshot(line, mem));
  }

  /** Display state after a handler: from which line it applies. */
  snapshot(line: number, mem: Uint8Array): DisplayBand {
    const bank = this.bank;
    const scr = bank * 0x4000 + ((this.vic[0x18] >> 4) & 15) * 0x400 + 0x3f8;
    return { line, vic: this.vic.slice(0, 0x2f), bank, ptrs: mem.slice(scr, scr + 8) };
  }
}
