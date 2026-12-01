// Mechanicus running on the embedded C64 core: loads the original program image, serves the
// three packed tables to the game's own loader, applies trainers as code patches and keeps the
// original highscore table in localStorage.

import { inflateSync } from 'fflate';
import { C64, C64_KEYS, type C64Key, type PaletteName } from './c64';
import {
  MECHANICUS_GP_DEFLATED_BASE64,
  MECHANICUS_GP_ENTRY,
  MECHANICUS_GP_START,
  MECHANICUS_LEVELS_DEFLATED_BASE64,
} from '../data/mechanicusBinary';

export type MachineMode = 'intro' | 'menu' | 'highscores' | 'loading' | 'playing';

export interface TrainerConfig {
  infiniteBalls: boolean;
  infiniteTime: boolean;
}

interface CodePatch {
  addr: number;
  original: readonly number[];
  patched: readonly number[];
}

/** Original loader: `jsr $0987` (IEC fastloader) — replaced by a direct copy of the table. */
const LOADER_CALL = 0x08ec;
/**
 * Not part of the game — `jsr $de00` at $0afa calls the cracked release's NTSC fixer (it patches
 * timing for NTSC machines and is a no-op on PAL, which is what we emulate). Skipped.
 */
const CRACK_NTSC_FIX = 0x0afa;
const CRACK_NTSC_FIX_RESUME = 0x0afd;
const LOADER_RESUME = 0x08ef;
const LEVEL_LOAD_ADDR = 0x1c00;
const LEVEL_SELECT = 0xb30f;
const PLAYERS_SELECT = 0xb30e;
/** Menu flags (bit 0 = value, bit 7 = "key still held" latch of the original menu code). */
const MUSIC_FLAG = 0xb30c;
const FX_FLAG = 0xb30d;
/** Volume / enable byte of the music & sound player at $1500. */
const MUSIC_ENABLE = 0x1511;
const MUSIC_VOLUME = 0x0f;
/** Highscore table (names + BCD scores) — the original saved it to disk at T18/S17. */
export const HISCORE_START = 0xfdd4;
export const HISCORE_END = 0xfee3;
const HISCORE_KEY = 'mechanicus_highscores_v1';

/**
 * Trainers, per table (LEVEL 1..3). Addresses are in the depacked table code.
 * - Infinite balls: the "lose ball" routine does `lda $1f87,x / sec / sbc #$01` (BCD) → `sbc #$00`.
 * - Infinite time: the 50-frame countdown in the lower raster IRQ does `lda #$01 / jsr <sub time>`
 *   → the call is replaced with NOPs; likewise the 10-second penalty (`lda #$10 / jsr <sub time>`)
 *   taken per lost ball once the table runs on time only. Converting the remaining time into
 *   points at the end of a ball (while balls are left) stays untouched.
 */
export const TRAINER_PATCHES: ReadonlyArray<{ balls: CodePatch; time: CodePatch; timePenalty: CodePatch }> = [
  {
    balls: { addr: 0x2a99, original: [0xbd, 0x87, 0x1f, 0x38, 0xe9, 0x01], patched: [0xbd, 0x87, 0x1f, 0x38, 0xe9, 0x00] },
    time: { addr: 0x2dca, original: [0xa9, 0x01, 0x20, 0x77, 0x27], patched: [0xa9, 0x01, 0xea, 0xea, 0xea] },
    timePenalty: { addr: 0x27d7, original: [0xa9, 0x10, 0x20, 0x77, 0x27], patched: [0xa9, 0x10, 0xea, 0xea, 0xea] },
  },
  {
    balls: { addr: 0x2a47, original: [0xbd, 0x87, 0x1f, 0x38, 0xe9, 0x01], patched: [0xbd, 0x87, 0x1f, 0x38, 0xe9, 0x00] },
    time: { addr: 0x2d2e, original: [0xa9, 0x01, 0x20, 0x4e, 0x27], patched: [0xa9, 0x01, 0xea, 0xea, 0xea] },
    timePenalty: { addr: 0x27ae, original: [0xa9, 0x10, 0x20, 0x4e, 0x27], patched: [0xa9, 0x10, 0xea, 0xea, 0xea] },
  },
  {
    balls: { addr: 0x2a88, original: [0xbd, 0x87, 0x1f, 0x38, 0xe9, 0x01], patched: [0xbd, 0x87, 0x1f, 0x38, 0xe9, 0x00] },
    time: { addr: 0x2d7a, original: [0xa9, 0x01, 0x20, 0x76, 0x27], patched: [0xa9, 0x01, 0xea, 0xea, 0xea] },
    timePenalty: { addr: 0x27d6, original: [0xa9, 0x10, 0x20, 0x76, 0x27], patched: [0xa9, 0x10, 0xea, 0xea, 0xea] },
  },
];

function decodeBase64(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array((globalThis as unknown as { Buffer: { from(s: string, e: string): Uint8Array } }).Buffer.from(b64, 'base64'));
}

let cachedImage: Uint8Array | null = null;
let cachedLevels: Uint8Array[] | null = null;
function programImage(): Uint8Array {
  return (cachedImage ??= inflateSync(decodeBase64(MECHANICUS_GP_DEFLATED_BASE64)));
}
function levelPayloads(): Uint8Array[] {
  return (cachedLevels ??= MECHANICUS_LEVELS_DEFLATED_BASE64.map((s) => inflateSync(decodeBase64(s))));
}

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

export class MechanicusMachine {
  readonly c64: C64;
  trainer: TrainerConfig = { infiniteBalls: false, infiniteTime: false };
  /** Persist the highscore table between sessions. */
  persistHighscores = true;
  private timedReleases: Array<{ key: C64Key; frame: number }> = [];
  private lastHiscore = '';

  constructor(palette: PaletteName = 'pepto') {
    this.c64 = new C64(palette);
    this.c64.onFrame = () => this.afterFrame();
    this.boot();
  }

  /** Power on and start the original program (intro → menu). */
  boot(): void {
    const c = this.c64;
    c.reset();
    c.ram.set(programImage(), MECHANICUS_GP_START);
    this.restoreHighscores();
    c.cpu.pc = MECHANICUS_GP_ENTRY;
    c.traps.clear();
    c.traps.set(CRACK_NTSC_FIX, (m) => { m.cpu.pc = CRACK_NTSC_FIX_RESUME; });
    c.traps.set(LOADER_CALL, (m) => {
      const lvl = (m.ram[LEVEL_SELECT] & 0x7f) % 3;
      m.ram.set(levelPayloads()[lvl], LEVEL_LOAD_ADDR);
      m.cpu.pc = LOADER_RESUME;
    });
    this.timedReleases = [];
  }

  /** Emulates one PAL frame; returns the SID register writes ([reg, value, ...]). */
  runFrame(): number[] {
    return this.c64.runFrame();
  }

  // --------------------------------------------------------------- input
  keyDown(key: C64Key): void { const [col, row] = C64_KEYS[key]; this.c64.press(col, row); }
  keyUp(key: C64Key): void { const [col, row] = C64_KEYS[key]; this.c64.release(col, row); }
  /** Press a key for a number of frames (virtual buttons). */
  tap(key: C64Key, frames = 4): void {
    this.keyDown(key);
    this.timedReleases = this.timedReleases.filter((t) => t.key !== key);
    this.timedReleases.push({ key, frame: this.c64.frameCount + frames });
  }
  releaseAll(): void { this.c64.releaseAll(); this.timedReleases = []; }
  restoreKey(): void { this.c64.restore(); }

  // --------------------------------------------------------------- state
  get mode(): MachineMode {
    const ram = this.c64.ram;
    const pc = this.c64.cpu.pc;
    if (pc >= 0x0800 && pc < 0x0c00) return 'loading';
    const irq = ram[0xfffe] | (ram[0xffff] << 8);
    if (irq >= 0x8000 && irq < 0x9000) return 'intro';
    if (irq >= 0xb300 && irq < 0xc000) return 'menu';
    if (irq >= 0xec00) return 'highscores';
    if (irq >= 0x1c00 && irq < 0x8000) return 'playing';
    return 'loading';
  }

  get selectedLevel(): number { return (this.c64.ram[LEVEL_SELECT] & 0x7f) % 3; }
  get players(): number { return (this.c64.ram[PLAYERS_SELECT] & 0x03) + 1; }
  /** Original menu F1 (note icon): music in the title, menu and highscore screens. */
  get music(): boolean { return (this.c64.ram[MUSIC_FLAG] & 1) !== 0; }
  /** Original menu F3 ("FX" icon): all sound while a table is played. */
  get fx(): boolean { return (this.c64.ram[FX_FLAG] & 1) !== 0; }

  /** Same effect as toggling F1 in the original menu. */
  setMusic(on: boolean): void {
    const ram = this.c64.ram;
    ram[MUSIC_FLAG] = on ? 1 : 0;
    const mode = this.mode;
    if (mode === 'menu' || mode === 'highscores') {
      // Off: the menu IRQ fades the player volume out by itself. On: the tune keeps running
      // silently, so restoring the volume resumes it (the menu re-inits it the same way).
      if (on && ram[MUSIC_ENABLE] === 0) ram[MUSIC_ENABLE] = MUSIC_VOLUME;
      if (!on && mode === 'highscores') ram[MUSIC_ENABLE] = 0;
    }
  }

  /** Same effect as toggling F3 in the original menu; applied immediately during play. */
  setFx(on: boolean): void {
    const ram = this.c64.ram;
    ram[FX_FLAG] = on ? 1 : 0;
    if (this.mode === 'playing') ram[MUSIC_ENABLE] = on ? MUSIC_VOLUME : 0;
  }

  /** Number of players 1-4 (original menu F5). Only while the menu is shown. */
  setPlayers(count: number): boolean {
    if (this.mode !== 'menu') return false;
    this.c64.ram[PLAYERS_SELECT] = Math.max(0, Math.min(3, Math.round(count) - 1));
    return true;
  }

  /** Table 1-3 (original menu F7). Only while the menu is shown. */
  setTable(table: number): boolean {
    if (this.mode !== 'menu') return false;
    this.c64.ram[LEVEL_SELECT] = Math.max(0, Math.min(2, Math.round(table) - 1));
    return true;
  }

  setPalette(name: PaletteName): void { this.c64.setPalette(name); }

  // -------------------------------------------------------------- frame
  private afterFrame(): void {
    const c = this.c64;
    if (this.timedReleases.length) {
      const due = this.timedReleases.filter((t) => t.frame <= c.frameCount);
      if (due.length) {
        for (const t of due) this.keyUp(t.key);
        this.timedReleases = this.timedReleases.filter((t) => t.frame > c.frameCount);
      }
    }
    if (this.mode === 'playing') this.applyTrainers();
    if (this.persistHighscores && c.frameCount % 50 === 0) this.saveHighscores();
  }

  /** Writes or reverts the trainer patches for the resident table (idempotent, verified). */
  applyTrainers(): void {
    const set = TRAINER_PATCHES[this.selectedLevel];
    this.patch(set.balls, this.trainer.infiniteBalls);
    this.patch(set.time, this.trainer.infiniteTime);
    this.patch(set.timePenalty, this.trainer.infiniteTime);
  }

  private patch(p: CodePatch, enable: boolean): void {
    const ram = this.c64.ram;
    const want = enable ? p.patched : p.original;
    const from = enable ? p.original : p.patched;
    let isFrom = true;
    for (let i = 0; i < from.length; i++) if (ram[p.addr + i] !== from[i]) { isFrom = false; break; }
    if (isFrom) ram.set(want, p.addr);
  }

  // --------------------------------------------------------- highscores
  private hiscoreBytes(): Uint8Array { return this.c64.ram.subarray(HISCORE_START, HISCORE_END + 1); }

  private restoreHighscores(): void {
    const s = storage();
    if (!s || !this.persistHighscores) return;
    try {
      const raw = s.getItem(HISCORE_KEY);
      if (!raw) return;
      const bytes = decodeBase64(raw);
      if (bytes.length === HISCORE_END - HISCORE_START + 1) this.c64.ram.set(bytes, HISCORE_START);
    } catch { /* corrupted entry: keep the original table */ }
    this.lastHiscore = '';
  }

  private saveHighscores(): void {
    const s = storage();
    if (!s) return;
    const bytes = this.hiscoreBytes();
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    if (bin === this.lastHiscore) return;
    this.lastHiscore = bin;
    // Only persist once the table has really changed from the shipped one.
    const image = programImage();
    let changed = false;
    for (let i = 0; i < bytes.length; i++) if (bytes[i] !== image[HISCORE_START - MECHANICUS_GP_START + i]) { changed = true; break; }
    try {
      if (changed) s.setItem(HISCORE_KEY, btoa(bin));
    } catch { /* storage full / disabled */ }
  }

  /** Restores the original highscore table (Options → reset). */
  resetHighscores(): void {
    const image = programImage();
    this.c64.ram.set(image.subarray(HISCORE_START - MECHANICUS_GP_START, HISCORE_END - MECHANICUS_GP_START + 1), HISCORE_START);
    try { storage()?.removeItem(HISCORE_KEY); } catch { /* ignore */ }
    this.lastHiscore = '';
  }
}
