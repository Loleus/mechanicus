// Native Mechanicus game engine (no emulator).
//
// The whole program runs its ORIGINAL logic, translated routine by routine into TypeScript by
// tools/recomp.mjs (logic/generated/*): the three tables, the title menu, the highscore / game
// over screen and the music player. Only the intro slide (self-modifying 6502) is native code
// (logic/intro.ts) — same data, same timing.
//
// - One call of `step()` = one PAL frame (50.12 Hz): the raster handlers of the running module
//   are called in the order of their raster lines, then its main flow continues (a table's main
//   loop pass, or a menu / highscore main flow resumed at its wait loop).
// - The modules hand over to each other exactly like the original: by jumping to the loader
//   ($0810: start a table), the menu ($b300 / $b303), the highscores ($ec00) or back into the
//   table ($1f83: next player). The engine catches these jumps (`TableExit`) and switches.
// - Keyboard state goes straight into the key matrix the original routines scan, so a key press
//   is seen by the very next frame (no hold/release buffering).
// - The SID register writes of each frame are handed to the audio engine (WebSid, sound only).

import { inflateSync } from 'fflate';
import {
  MECHANICUS_FONT_BASE64,
  MECHANICUS_RUNTIME_DEFLATED_BASE64,
  MECHANICUS_TABLE_INFO,
  MECHANICUS_TABLES_DEFLATED_BASE64,
} from '../data/mechanicusBinary';
import type { C64Key } from '../input/c64Keys';
import { bindHighscores } from './generated/highscores';
import { bindMenu } from './generated/menu';
import { bindMusic } from './generated/music';
import { bindTable1 } from './generated/table1';
import { bindTable2 } from './generated/table2';
import { bindTable3 } from './generated/table3';
import type { DisplayBand } from './hardware';
import { Intro } from './intro';
import { GameMemory, TableExit, type Routine } from './memory';

export type GameMode = 'intro' | 'menu' | 'playing' | 'highscores';

export interface TrainerConfig {
  infiniteBalls: boolean;
  infiniteTime: boolean;
}

/** Storage for the highscore table (localStorage in the browser, injectable for tests). */
export interface HighscoreStore {
  load(): Uint8Array | null;
  save(bytes: Uint8Array): void;
}

/** Menu switches of the original program ($b30c-$b30f; bit 7 = key still held). */
const MENU_MUSIC = 0xb30c;
const MENU_FX = 0xb30d;
const MENU_PLAYERS = 0xb30e;
const MENU_TABLE = 0xb30f;
/** Per-player block copied into every table at $1f86 (current player, balls, scores ...). */
const PLAYER_BLOCK = 0x1f86;
const PLAYER_BLOCK_LEN = 0x28;
const CURRENT_PLAYER = 0x1f86;
const BALLS = 0x1f87;
const MUSIC_INIT = 0x1500;
const MUSIC_VOLUME = 0x1511;
/** Original highscore table: 10 x (name record, score record) at $fdd2-$fedf. */
export const HIGHSCORE_DATA = 0xfdd2;
export const HIGHSCORE_DATA_END = 0xfee0;
/** Entry points of the original program the modules jump to when they hand over. */
const LOADER_START = 0x0810;
const LOADER_MENU = 0x0813;
const MENU_START = 0xb300;
const MENU_RETURN = 0xb303;
const NEXT_TABLE = 0xb306;
const HIGHSCORES = 0xec00;
const TABLE_REENTRY = 0x1f83;
const EXITS = [LOADER_START, LOADER_MENU, MENU_START, MENU_RETURN, NEXT_TABLE, HIGHSCORES, TABLE_REENTRY];
/** Translated entry points. */
const MENU_ENTRY = 0xb326;
const MENU_ENTRY_RETURN = 0xb32b;
const MENU_FLOW = 0xb32b;
const HS_FLOW = 0xf9cf;
const HS_IRQ = 0xec03;
/** Menu text pages: flag $62 = "show the next page", $63 = page number, screen rows at $cd18. */
const PAGE_REQUEST = 0x62;
const PAGE_INDEX = 0x63;
const PAGE_SCREEN = 0xcd18;
/** Highscore main-flow wait loops where SPACE is polled (Esc may leave the screen there). */
/** Frame wait right before the SPACE test at $fb9b ($fb91 still waits for the list to settle). */
const HS_SPACE_CHECK = 0xfb97;
/** Name entry: frame wait inside the key loop at $fc1d. */
const HS_NAME_WAIT = 0xfc19;

/** Lines between a raster handler's start and the first line showing its register writes. */
const BAND_DELAY = 2;
/** The menu handlers write their registers right at the start of the line. */
const MENU_BAND_DELAY = 1;

const TABLE_BINDERS: ReadonlyArray<(mem: GameMemory) => Record<number, Routine>> = [bindTable1, bindTable2, bindTable3];

function decodeBase64(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array((globalThis as unknown as { Buffer: { from(s: string, e: string): Uint8Array } }).Buffer.from(b64, 'base64'));
}

let cachedRuntime: Uint8Array | null = null;
let cachedTables: Uint8Array[] | null = null;
let cachedFont: Uint8Array | null = null;
export function runtimeImage(): Uint8Array {
  return (cachedRuntime ??= inflateSync(decodeBase64(MECHANICUS_RUNTIME_DEFLATED_BASE64)));
}
export function tableImage(i: number): Uint8Array {
  return (cachedTables ??= MECHANICUS_TABLES_DEFLATED_BASE64.map((s) => inflateSync(decodeBase64(s))))[i];
}
/** Menu charset glyphs (screen codes 0-63) for the React interface. */
export function menuFont(): Uint8Array {
  return (cachedFont ??= decodeBase64(MECHANICUS_FONT_BASE64));
}

/**
 * Page 4 of the title menu's rotating text (the original has three): the keys of this port,
 * in the menu's own charset and layout (40 x 12, last row = the copyright line).
 */
export const KEYS_PAGE_TEXT: readonly string[] = [
  '',
  'THE KEYS',
  '',
  '  FLIPPERS    SHIFT  Z /  LEFT RIGHT',
  '  LAUNCH      F1 F3 F5 F7  UP',
  '  NUDGE       SPACE  DOWN',
  '  PAUSE       F9      OPTIONS     F10',
  '  MENU        ESC     INTRO       I',
  '  HIGHSCORES  H       START       SPACE',
  '',
  '',
];

/** ASCII -> menu screen code (letters as is, ' ' = $60, '!'...'?' = $61-$7f). */
function menuCode(ch: string): number {
  const c = ch.toUpperCase().charCodeAt(0);
  if (c >= 0x41 && c <= 0x5a) return c;
  if (c >= 0x20 && c <= 0x3f) return c + 0x40;
  return 0x60;
}

export function buildKeysPage(copyrightRow: Uint8Array): Uint8Array {
  const page = new Uint8Array(480).fill(0x60);
  KEYS_PAGE_TEXT.forEach((line, row) => {
    const text = row === 1 ? line.padStart(Math.floor((40 + line.length) / 2)) : line;
    for (let i = 0; i < text.length && i < 40; i++) page[row * 40 + i] = menuCode(text[i]);
  });
  page.set(copyrightRow.subarray(0, 40), 440);
  return page;
}

function browserHighscoreStore(): HighscoreStore | null {
  if (typeof localStorage === 'undefined') return null;
  const KEY = 'mechanicus_highscores_v1';
  const LEN = HIGHSCORE_DATA_END - HIGHSCORE_DATA;
  return {
    load() {
      try {
        const s = localStorage.getItem(KEY);
        if (!s) return null;
        const bytes = decodeBase64(s);
        return bytes.length === LEN ? bytes : null;
      } catch { return null; }
    },
    save(bytes) {
      try {
        let bin = '';
        for (const b of bytes) bin += String.fromCharCode(b);
        localStorage.setItem(KEY, btoa(bin));
      } catch { /* storage full / disabled */ }
    },
  };
}

export interface EngineOptions {
  /** Start with the intro (default) or directly in the title menu. */
  start?: 'intro' | 'menu';
  highscores?: HighscoreStore | null;
}

export class MechanicusEngine {
  readonly mem = new GameMemory();
  mode: GameMode = 'intro';
  trainer: TrainerConfig = { infiniteBalls: false, infiniteTime: false };
  frameCount = 0;
  /** Display state of the last frame (see ScreenRenderer). */
  bands: DisplayBand[] = [];
  /** Called whenever the mode / menu switches change (UI refresh). */
  onChange: (() => void) | null = null;

  private readonly store: HighscoreStore | null;
  /** Switches and highscores survive reloading the program image. */
  private readonly switches = new Uint8Array([0, 0, 0, 0]);
  private highscores: Uint8Array;
  private intro: Intro | null = null;
  /** Running table: index, main loop and RESTORE handler. */
  private tableIndex = -1;
  private nmiRoutine = 0;
  private mainLoop = 0;
  /** Menu / highscore main flow and the wait loop it is parked at. */
  private flowRoot = -1;
  private flowPc = -1;
  private restorePending = false;
  /** Close request for the highscore list (click / Esc) waiting for the original SPACE check. */
  private closePending = false;
  private keysPage: Uint8Array | null = null;
  private readonly prevKeys = new Set<C64Key>();
  private readonly taps = new Map<C64Key, number>();
  private lastKey = '';

  constructor(options: EngineOptions = {}) {
    this.store = options.highscores === undefined ? browserHighscoreStore() : options.highscores;
    this.mem.exits.clear();
    for (const a of EXITS) this.mem.exits.add(a);
    const img = runtimeImage();
    this.highscores = img.slice(HIGHSCORE_DATA, HIGHSCORE_DATA_END);
    const saved = this.store?.load();
    if (saved) this.highscores.set(saved);
    // Sound starts OFF: MUSIC (F1) and FX (F3) off, 1 player, table 1.
    if (options.start === 'menu') this.startMenu(MENU_ENTRY);
    else this.startIntro();
  }

  /** Display memory (the original 64 KB) and colour RAM shown with `bands`. */
  get screenMem(): Uint8Array { return this.mem.m; }
  get colorRam(): Uint8Array { return this.mem.io.colorRam; }

  // ------------------------------------------------------------------ switches (original memory)
  get music(): boolean { return (this.mem.m[MENU_MUSIC] & 1) === 1; }
  get fx(): boolean { return (this.mem.m[MENU_FX] & 1) === 1; }
  get players(): number { return (this.mem.m[MENU_PLAYERS] & 3) + 1; }
  /** A highscore name is being typed. */
  get nameEntry(): boolean { return this.mode === 'highscores' && this.flowPc === HS_NAME_WAIT; }
  /** 0-based table selected in the menu (or being played). */
  get table(): number { return Math.min(2, this.mem.m[MENU_TABLE] & 0x7f); }

  /** MUSIC switch from the UI: the same as F1 in the menu ($b6b3), also honoured elsewhere. */
  setMusic(on: boolean): void {
    const m = this.mem.m;
    if (this.music === on) return;
    if (on && this.mode === 'menu' && m[MUSIC_VOLUME] === 0) this.initTune(3);
    m[MENU_MUSIC] = on ? 1 : 0;
    // As the menu's own F1 handler ($b6bf): the tune keeps running, only the volume changes.
    if (this.mode === 'highscores' || this.mode === 'menu') m[MUSIC_VOLUME] = on ? 0x0f : 0;
    this.changed();
  }

  /** FX switch (F3): sound during play; while a table runs it acts on the volume at once. */
  setFx(on: boolean): void {
    const m = this.mem.m;
    if (this.fx === on) return;
    m[MENU_FX] = on ? 1 : 0;
    if (this.mode === 'playing') m[MUSIC_VOLUME] = on ? 0x0f : 0;
    this.changed();
  }

  setPlayers(n: number): void {
    if (this.mode !== 'menu' && this.mode !== 'intro') return;
    this.mem.m[MENU_PLAYERS] = Math.max(1, Math.min(4, n | 0)) - 1;
    this.changed();
  }

  setTable(t: number): void {
    if (this.mode !== 'menu' && this.mode !== 'intro') return;
    this.mem.m[MENU_TABLE] = Math.max(0, Math.min(2, (t | 0) - 1));
    this.changed();
  }

  private changed(): void {
    this.saveSwitches();
    this.onChange?.();
  }

  applyTrainers(): void {
    this.mem.trainer.balls = this.trainer.infiniteBalls;
    this.mem.trainer.time = this.trainer.infiniteTime;
  }

  // ------------------------------------------------------------------ input
  keyDown(k: C64Key): void { this.mem.io.keyDown(k); }
  keyUp(k: C64Key): void { this.mem.io.keyUp(k); }
  releaseAll(): void { this.mem.io.releaseAll(); this.taps.clear(); }

  /**
   * RESTORE / Esc. In a table the original NMI handler returns to the menu; the intro and the
   * highscore list (when no name is being typed) are left like with SPACE.
   */
  restoreKey(): void {
    if (this.mode === 'playing') this.restorePending = true;
    else if (this.mode === 'intro') this.intro?.leave();
    else if (this.mode === 'highscores' && !this.nameEntry) this.closePending = true;
  }

  /** Shows the original intro again (from the title menu). */
  showIntro(): void {
    if (this.mode !== 'menu') return;
    this.startIntro();
  }

  /** Restores the original best-ten table (only outside play / name entry). */
  resetHighscores(): void {
    if (this.mode === 'playing' || this.mode === 'highscores') return;
    this.highscores = runtimeImage().slice(HIGHSCORE_DATA, HIGHSCORE_DATA_END);
    this.mem.m.set(this.highscores, HIGHSCORE_DATA);
    this.store?.save(this.highscores);
  }

  /** RESTART GAME: back to the title menu (menu switches and highscores are kept). */
  reset(): void {
    this.releaseAll();
    this.restorePending = false;
    this.startMenu(MENU_ENTRY);
  }

  /** Engine-side key tap (held for `frames` frames). */
  private tap(k: C64Key, frames: number): void {
    if (this.taps.has(k)) return;
    this.taps.set(k, frames);
    this.mem.io.keyDown(k);
  }

  private pressed(k: C64Key): boolean {
    return this.mem.io.isDown(k) && !this.prevKeys.has(k);
  }

  // ------------------------------------------------------------------ frame
  /** Runs one PAL frame and returns the SID register writes it produced ([reg, value, ...]). */
  step(): number[] {
    this.frameCount++;
    const io = this.mem.io;
    io.sidWrites = [];
    this.applyTrainers();
    try {
      switch (this.mode) {
        case 'intro': this.stepIntro(); break;
        case 'playing': this.stepTable(); break;
        case 'menu': this.stepMenu(); break;
        case 'highscores': this.stepHighscores(); break;
      }
    } catch (e) {
      io.inIrq = false;
      this.handleExit(e);
    }
    for (const k of ['SPACE', 'I'] as const) {
      if (io.isDown(k)) this.prevKeys.add(k); else this.prevKeys.delete(k);
    }
    for (const [k, left] of this.taps) {
      if (left <= 1) { this.taps.delete(k); io.keyUp(k); } else this.taps.set(k, left - 1);
    }
    const key = `${this.mode}|${this.music}|${this.fx}|${this.players}|${this.table}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      if (this.mode === 'menu' || this.mode === 'intro') this.saveSwitches();
      this.onChange?.();
    }
    return io.sidWrites;
  }

  /** Calls the raster handlers chained through $fffe in the order of their lines. */
  private runRasterChain(delay: number): DisplayBand[] {
    const mem = this.mem;
    const io = mem.io;
    const bands: DisplayBand[] = [{ ...(this.bands[this.bands.length - 1] ?? io.snapshot(0, mem.m)), line: 0 }];
    const r = mem.regs;
    const saved = { ...r };
    let prev = -1;
    for (let k = 0; k < 16; k++) {
      const line = io.irqLine;
      if (line <= prev) break;
      const vector = mem.m[0xfffe] | (mem.m[0xffff] << 8);
      io.line = line;
      io.inIrq = true;
      try {
        mem.call(vector);
      } finally {
        io.inIrq = false;
        Object.assign(r, saved);
      }
      bands.push(io.snapshot(line + delay, mem.m));
      prev = line;
    }
    return bands;
  }

  /** Continues the parked main flow (menu / highscores) until its next wait loop. */
  private continueFlow(): void {
    if (this.flowRoot < 0) return;
    const waiting = this.mem.runMain(this.flowRoot, this.flowPc);
    this.flowPc = waiting ? this.mem.yieldPc : -1;
    if (!waiting) this.flowRoot = -1;
  }

  private handleExit(e: unknown): void {
    if (!(e instanceof TableExit)) throw e;
    if (this.mode === 'highscores') this.saveHighscores();
    switch (e.target) {
      case LOADER_START: this.startTable(); break;
      case LOADER_MENU: this.startMenu(MENU_ENTRY_RETURN, false); break;
      case MENU_START: this.startMenu(MENU_ENTRY); break;
      case MENU_RETURN: case NEXT_TABLE: this.startMenu(MENU_ENTRY_RETURN); break;
      case HIGHSCORES: this.startHighscores(); break;
      case TABLE_REENTRY: this.reenterTable(); break;
      default: throw e;
    }
  }

  // ------------------------------------------------------------------ program image
  private saveSwitches(): void {
    const m = this.mem.m;
    for (let i = 0; i < 4; i++) this.switches[i] = m[MENU_MUSIC + i] & 0x7f;
  }

  private saveHighscores(): void {
    const bytes = this.mem.m.slice(HIGHSCORE_DATA, HIGHSCORE_DATA_END);
    if (bytes.every((b, i) => b === this.highscores[i])) return;
    this.highscores = bytes;
    this.store?.save(bytes);
  }

  /** Fresh program image (as loaded from disk) with the current switches and highscores. */
  private loadProgram(): void {
    const mem = this.mem;
    mem.m.set(runtimeImage());
    mem.m.set(this.switches, MENU_MUSIC);
    mem.m.set(this.highscores, HIGHSCORE_DATA);
    mem.io.reset();
    mem.stack.length = 0;
    mem.clearRoutines();
    mem.install(bindMusic(mem));
    mem.install(bindMenu(mem));
    mem.install(bindHighscores(mem));
    this.tableIndex = -1;
    this.flowRoot = -1;
    this.flowPc = -1;
    this.intro = null;
  }

  private initTune(tune: number): void {
    this.mem.regs.x = tune;
    this.mem.call(MUSIC_INIT);
  }

  // ------------------------------------------------------------------ intro
  private startIntro(): void {
    this.saveSwitches();
    this.loadProgram();
    this.mode = 'intro';
    this.intro = new Intro(this.mem.m, this.mem.io);
    this.bands = this.intro.step();
    this.onChange?.();
  }

  private stepIntro(): void {
    const intro = this.intro!;
    if (this.pressed('SPACE')) intro.leave();
    this.bands = intro.step();
    if (intro.phase === 'done') this.startMenu(MENU_ENTRY);
  }

  // ------------------------------------------------------------------ title menu
  private startMenu(entry: number, reload = true): void {
    if (reload) {
      this.saveSwitches();
      this.loadProgram();
    }
    const mem = this.mem;
    this.mode = 'menu';
    this.flowRoot = MENU_FLOW;
    this.flowPc = -1;
    mem.stack.length = 0;
    try {
      const waiting = mem.runMain(entry, -1);
      this.flowPc = waiting ? mem.yieldPc : -1;
    } catch (e) {
      this.handleExit(e);
      return;
    }
    this.bands = [mem.io.snapshot(0, mem.m)];
    this.onChange?.();
  }

  private stepMenu(): void {
    const m = this.mem.m;
    if (this.pressed('I') && !m[0x60] && !m[0x61]) { this.startIntro(); return; }
    const bands = this.runRasterChain(MENU_BAND_DELAY);
    // Page 4 (the key bindings of this port) is copied here; pages 1-3 by the original loop.
    if (m[PAGE_REQUEST] && m[PAGE_INDEX] === 3) {
      this.keysPage ??= buildKeysPage(m.subarray(0xad00 + 440, 0xad00 + 480));
      m.set(this.keysPage, PAGE_SCREEN);
      m[PAGE_REQUEST] = 0;
      m[PAGE_INDEX] = 0;
    } else {
      this.continueFlow();
    }
    this.bands = bands;
  }

  // ------------------------------------------------------------------ highscores / game over
  private startHighscores(): void {
    const mem = this.mem;
    this.mode = 'highscores';
    this.closePending = false;
    this.flowRoot = HS_FLOW;
    this.flowPc = -1;
    mem.stack.length = 0;
    try {
      const waiting = mem.runMain(HS_FLOW, -1);
      this.flowPc = waiting ? mem.yieldPc : -1;
    } catch (e) {
      this.handleExit(e);
      return;
    }
    this.bands = [mem.io.snapshot(0, mem.m)];
    this.onChange?.();
  }

  /** The handler at $ec03 runs from line $2f to the bottom: starfield bands + frame part. */
  private stepHighscores(): void {
    const mem = this.mem;
    const io = mem.io;
    const bands: DisplayBand[] = [{ ...(this.bands[this.bands.length - 1] ?? io.snapshot(0, mem.m)), line: 0 }];
    const r = mem.regs;
    const saved = { ...r };
    io.marks = [];
    io.line = 0x2f;
    io.inIrq = true;
    try {
      mem.call(HS_IRQ);
    } finally {
      io.inIrq = false;
      Object.assign(r, saved);
      bands.push(...io.marks);
      io.marks = [];
    }
    bands.push(io.snapshot(250, mem.m));
    this.bands = bands;
    if (this.closePending && this.flowPc === HS_SPACE_CHECK) {
      this.closePending = false;
      this.tap('SPACE', 2);
    }
    this.continueFlow();
  }

  // ------------------------------------------------------------------ tables
  /** Loader $0810: the selected table with a fresh player block ($b465), as after SPACE. */
  startTable(): void {
    this.saveSwitches();
    this.loadProgram();
    const mem = this.mem;
    const m = mem.m;
    const t = this.table;
    m.set(tableImage(t), 0x1c00);
    // Player block exactly as the original menu prepares it ($b47d): 3 balls, stage $80, next
    // extra ball at 100 000 points.
    m.fill(0, PLAYER_BLOCK, PLAYER_BLOCK + PLAYER_BLOCK_LEN);
    for (let p = 0; p < this.players; p++) {
      m[BALLS + p] = 3;
      m[0x1fa9 + p] = 0x80;
    }
    m[0x1fa4] = 0x10;
    mem.install(TABLE_BINDERS[t](mem));
    const info = MECHANICUS_TABLE_INFO[t];
    this.tableIndex = t;
    this.mainLoop = info.mainLoop;
    this.nmiRoutine = info.nmi;
    this.applyTrainers();
    this.restorePending = false;
    this.mode = 'playing';
    this.enterTable(0x1f80);
  }

  /** $1f83: back from the highscores into the table (the next player's turn). */
  private reenterTable(): void {
    if (this.tableIndex < 0) { this.startMenu(MENU_ENTRY); return; }
    this.mode = 'playing';
    this.flowRoot = -1;
    this.enterTable(TABLE_REENTRY);
  }

  private enterTable(entry: number): void {
    const mem = this.mem;
    mem.stack.length = 0;
    try {
      mem.run(entry);
    } catch (e) {
      this.handleExit(e);
      return;
    }
    this.bands = [mem.io.snapshot(0, mem.m)];
    this.onChange?.();
  }

  private stepTable(): void {
    const mem = this.mem;
    if (this.restorePending) {
      this.restorePending = false;
      mem.call(this.nmiRoutine);
    }
    // Real C64 order: the parked main flow resumes first when the frame starts, then the
    // IRQ chain ($23af physics+keys at its line, then the later-line raster prologs)
    // preempts it. Running the chain first delayed every key-triggered velocity change
    // by one physics pass and shifted ball trajectories vs the original.
    mem.call(this.mainLoop);
    const bands = this.runRasterChain(BAND_DELAY);
    this.bands = bands;
  }

  /** Current player (0-3) of the running table (debug / tests). */
  get currentPlayer(): number {
    return this.mem.m[CURRENT_PLAYER] & 3;
  }
}
