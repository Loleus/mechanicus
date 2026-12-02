// The original Mechanicus intro ($8000-$82e8 of the main program): the "Hitech Studio" hand
// picture slides up into view, waits for SPACE and slides away again before the title menu.
//
// The slide is an FLD effect (the raster handler at line $29 delays the bad lines by `$f8` raster
// lines) driven by the step table at $82d1. The 6502 code patches its own opcodes (`bit` <-> `jsr`)
// to switch the slide on and off, so this small part is written natively here; the display is
// produced exactly like the original: same picture data, registers and per-line YSCROLL values.

import type { DisplayBand, Hardware } from './hardware';

/** Slide step table of the original code ($82d1, 24 bytes: 0,0,0,1,2 ... 21). */
const STEP_TABLE = 0x82d1;
/** Raster line of the FLD handler ($81c6) and the line where its loop gives up ($f6). */
const FLD_LINE = 0x29;
const FLD_LAST = 0xf6;

export type IntroPhase = 'in' | 'wait' | 'out' | 'done';

export class Intro {
  phase: IntroPhase = 'in';
  /** $f8: lines the picture is pushed down; $f9: index into the step table. */
  private f8 = 0xd2;
  private f9 = 0x17;

  /** Sets up the screen as $803e-$8146 does (screen from $1c00, colours from $4000, bitmap $2000). */
  constructor(private readonly m: Uint8Array, private readonly io: Hardware) {
    m.copyWithin(0x0400, 0x1c00, 0x2000);
    for (let i = 0; i < 0x400; i++) io.colorRam[i] = m[0x4000 + i] & 0x0f;
    const v = io.vic;
    v.fill(0);
    v[0x11] = 0x30; // bitmap, 24 rows, YSCROLL 0
    v[0x16] = 0x38; // multicolour, 40 columns
    v[0x18] = 0x1d; // screen $0400, bitmap $2000
    v[0x20] = 0;
    v[0x21] = 0;
    io.dd00 = 0x03; // video bank 0
  }

  /** SPACE pressed while the picture is shown ($814e-$8162). */
  leave(): void {
    if (this.phase !== 'wait') return;
    this.f8 = 0;
    this.f9 = 0;
    this.phase = 'out';
  }

  /** One frame: the slide step of the handler at $8217 ($8245 / $825c), then the display bands. */
  step(): DisplayBand[] {
    const m = this.m;
    if (this.phase === 'in') {
      this.f9 = (this.f9 - 1) & 0xff;
      if (this.f9 === 0xff) this.phase = 'wait';
      else this.f8 = (this.f8 - m[STEP_TABLE + this.f9]) & 0xff;
    } else if (this.phase === 'out') {
      this.f9 = (this.f9 + 1) & 0xff;
      if (this.f9 === 0x17) this.phase = 'done';
      else this.f8 = (this.f8 + m[STEP_TABLE + this.f9]) & 0xff;
    }
    return this.bands();
  }

  /** FLD: from line $29 on, YSCROLL always points one line ahead so no bad line starts. */
  private bands(): DisplayBand[] {
    const io = this.io;
    const v = io.vic;
    v[0x11] = 0x30;
    const out: DisplayBand[] = [io.snapshot(0, this.m)];
    const end = Math.min(FLD_LINE + this.f8, FLD_LAST);
    for (let line = FLD_LINE; line < end; line++) {
      v[0x11] = 0x30 | ((line + 1) & 7);
      out.push(io.snapshot(line, this.m));
    }
    if (this.f8 > 0) {
      v[0x11] = 0x30 | (end & 7);
      out.push(io.snapshot(end, this.m));
    }
    return out;
  }
}
