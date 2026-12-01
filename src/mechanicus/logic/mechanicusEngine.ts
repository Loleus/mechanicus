// Native Mechanicus game engine (no emulator).
//
// - The three tables run their ORIGINAL logic, translated routine by routine into TypeScript
//   (logic/generated/table1..3.ts, produced by tools/recomp.mjs from asm/LEVEL n .asm).
// - One call of `step()` = one PAL frame (50.12 Hz): the table's raster handlers are called in
//   the order of their raster lines, then one pass of the table's main loop (panel redraws).
// - Keyboard state goes straight into the key matrix the original routines scan, so a key press
//   is seen by the very next frame (no hold/release buffering).
// - The original music/FX player is translated as well; its SID register writes per frame are
//   handed to the audio engine (WebSid, sound only).
//
// Stage 1 of the port: the menu and game-over screens are native screens drawn with the original
// menu charset; the original intro, menu, highscores and game over follow in a later stage.

import { inflateSync } from 'fflate';
import {
  MECHANICUS_FONT_BASE64,
  MECHANICUS_RUNTIME_DEFLATED_BASE64,
  MECHANICUS_TABLE_INFO,
  MECHANICUS_TABLES_DEFLATED_BASE64,
} from '../data/mechanicusBinary';
import type { C64Key } from '../input/c64Keys';
import { bindMusic } from './generated/music';
import { bindTable1 } from './generated/table1';
import { bindTable2 } from './generated/table2';
import { bindTable3 } from './generated/table3';
import type { DisplayBand } from './hardware';
import { GameMemory, TableExit, type Routine } from './memory';

export type GameMode = 'menu' | 'playing' | 'gameover';

export interface TrainerConfig {
  infiniteBalls: boolean;
  infiniteTime: boolean;
}

/** Menu switches of the original program ($b30c-$b30f). */
const MENU_MUSIC = 0xb30c;
const MENU_FX = 0xb30d;
const MENU_PLAYERS = 0xb30e;
const MENU_TABLE = 0xb30f;
/** Per-player block copied into every table at $1f86 (current player, balls, scores ...). */
const PLAYER_BLOCK = 0x1f86;
const PLAYER_BLOCK_LEN = 0x28;
const CURRENT_PLAYER = 0x1f86;
const BALLS = 0x1f87;
const SCORE = [0x1f8b, 0x1f8f, 0x1f93, 0x1f97];
const MUSIC_INIT = 0x1500;
const MUSIC_PLAY = 0x1503;
const MUSIC_VOLUME = 0x1511;
/** Menu tune of the original program (`ldx #$03 / jsr $1500`). */
const MENU_TUNE = 3;
const GAME_OVER_TUNE = 2;
/** Table code leaves the table through these GP entry points. */
const EXIT_MENU = 0xb303;
const EXIT_NEXT_TABLE = 0xb306;
const EXIT_GAME_OVER = 0xec00;

/** Lines between a raster handler's start and the first line showing its register writes. */
const BAND_DELAY = 2;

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
function menuFont(): Uint8Array {
  return (cachedFont ??= decodeBase64(MECHANICUS_FONT_BASE64));
}

/** Screen code of an ASCII character in the menu charset (codes 0-63). */
function screenCode(ch: string): number {
  const c = ch.toUpperCase().charCodeAt(0);
  if (c >= 0x40 && c <= 0x5f) return c - 0x40;
  if (c >= 0x20 && c <= 0x3f) return c;
  return 0x20;
}

export interface PlayerResult {
  player: number;
  score: string;
}

export class MechanicusEngine {
  readonly mem = new GameMemory();
  mode: GameMode = 'menu';
  /** 0-based table selected in the menu. */
  table = 0;
  players = 1;
  music = true;
  fx = true;
  trainer: TrainerConfig = { infiniteBalls: false, infiniteTime: false };
  frameCount = 0;
  /** Display state of the last frame (see ScreenRenderer). */
  bands: DisplayBand[] = [];
  /** Colour RAM to show with `bands` (the table's, or the native screen's). */
  colorRam: Uint8Array;
  /** Memory to show with `bands`. */
  screenMem: Uint8Array;
  lastResults: PlayerResult[] = [];
  /** Called whenever mode / menu switches change (UI refresh). */
  onChange: (() => void) | null = null;

  private nmiRoutine = 0;
  private mainLoop = 0;
  private restorePending = false;
  private restoreRequested = false;
  private readonly prevKeys = new Set<C64Key>();
  private readonly textMem = new Uint8Array(0x10000);
  private readonly textColor = new Uint8Array(0x400);
  private musicStarted = false;

  constructor() {
    this.colorRam = this.textColor;
    this.screenMem = this.textMem;
    // The menu charset is stored inverted (the original menu shows it in reverse video).
    this.textMem.set(menuFont().map((b) => ~b & 0xff), 0x2000);
    this.enterMenu();
  }

  // ------------------------------------------------------------------ input
  keyDown(k: C64Key): void { this.mem.io.keyDown(k); }
  keyUp(k: C64Key): void { this.mem.io.keyUp(k); }
  releaseAll(): void { this.mem.io.releaseAll(); }

  /** RESTORE: in a table the original NMI handler returns to the menu (RESTORE + ← = pause). */
  restoreKey(): void {
    if (this.mode === 'playing') this.restorePending = true;
    else if (this.mode === 'gameover') this.enterMenu();
  }

  /** RESTART GAME: back to the menu (menu switches are kept). */
  reset(): void {
    this.mem.io.releaseAll();
    this.restorePending = false;
    this.enterMenu();
  }

  // ------------------------------------------------------------------ menu switches
  setMusic(on: boolean): void { this.music = on; this.applyVolume(); this.changed(); }
  setFx(on: boolean): void { this.fx = on; this.changed(); }
  setPlayers(n: number): void {
    if (this.mode !== 'menu') return;
    this.players = Math.max(1, Math.min(4, n | 0));
    this.changed();
  }
  setTable(t: number): void {
    if (this.mode !== 'menu') return;
    this.table = Math.max(0, Math.min(2, (t | 0) - 1));
    this.changed();
  }

  private changed(): void {
    if (this.mode === 'menu') this.drawMenu();
    this.onChange?.();
  }

  applyTrainers(): void {
    this.mem.trainer.balls = this.trainer.infiniteBalls;
    this.mem.trainer.time = this.trainer.infiniteTime;
  }

  // ------------------------------------------------------------------ frame
  /** Runs one PAL frame and returns the SID register writes it produced ([reg, value, ...]). */
  step(): number[] {
    this.frameCount++;
    const io = this.mem.io;
    io.sidWrites = [];
    this.applyTrainers();
    if (this.mode === 'playing') this.stepTable();
    else this.stepScreen();
    for (const k of ['SPACE', 'F1', 'F3', 'F5', 'F7', 'RETURN'] as const) {
      if (io.isDown(k)) this.prevKeys.add(k); else this.prevKeys.delete(k);
    }
    return io.sidWrites;
  }

  private pressed(k: C64Key): boolean {
    return this.mem.io.isDown(k) && !this.prevKeys.has(k);
  }

  // ------------------------------------------------------------------ table
  startTable(): void {
    const mem = this.mem;
    const m = mem.m;
    m.set(runtimeImage());
    m.set(tableImage(this.table), 0x1c00);
    m[MENU_MUSIC] = this.music ? 1 : 0;
    m[MENU_FX] = this.fx ? 1 : 0;
    m[MENU_PLAYERS] = this.players - 1;
    m[MENU_TABLE] = this.table;
    // Player block exactly as the original menu prepares it ($b47d): 3 balls, stage $80, next
    // extra ball at 100 000 points.
    m.fill(0, PLAYER_BLOCK, PLAYER_BLOCK + PLAYER_BLOCK_LEN);
    for (let p = 0; p < this.players; p++) {
      m[BALLS + p] = 3;
      m[0x1fa9 + p] = 0x80;
    }
    m[0x1fa4] = 0x10;
    mem.io.reset();
    mem.stack.length = 0;
    mem.clearRoutines();
    mem.install(bindMusic(mem));
    mem.install(TABLE_BINDERS[this.table](mem));
    const info = MECHANICUS_TABLE_INFO[this.table];
    this.mainLoop = info.mainLoop;
    this.nmiRoutine = info.nmi;
    this.applyTrainers();
    this.restorePending = false;
    this.restoreRequested = false;
    this.screenMem = m;
    this.colorRam = mem.io.colorRam;
    this.mode = 'playing';
    try {
      mem.call(0x1f80);
    } catch (e) {
      this.handleExit(e);
      return;
    }
    this.bands = [mem.io.snapshot(0, m)];
    this.onChange?.();
  }

  private stepTable(): void {
    const mem = this.mem;
    const io = mem.io;
    const bands: DisplayBand[] = [this.bands[this.bands.length - 1] ?? io.snapshot(0, mem.m)];
    bands[0] = { ...bands[0], line: 0 };
    try {
      if (this.restorePending) {
        this.restorePending = false;
        this.restoreRequested = true;
        mem.call(this.nmiRoutine);
      }
      let prev = -1;
      for (let k = 0; k < 16; k++) {
        const line = io.irqLine;
        if (line <= prev) break;
        const vector = mem.m[0xfffe] | (mem.m[0xffff] << 8);
        io.line = line;
        io.inIrq = true;
        mem.call(vector);
        io.inIrq = false;
        bands.push(io.snapshot(line + BAND_DELAY, mem.m));
        prev = line;
      }
      io.inIrq = false;
      mem.call(this.mainLoop);
      if (!mem.m[0xa2]) this.restoreRequested = false;
    } catch (e) {
      io.inIrq = false;
      this.handleExit(e);
      return;
    }
    this.bands = bands;
  }

  private handleExit(e: unknown): void {
    if (!(e instanceof TableExit)) throw e;
    const m = this.mem.m;
    this.lastResults = [];
    for (let p = 0; p < this.players; p++) {
      const digits = SCORE.map((a) => m[a + p].toString(16).padStart(2, '0')).join('');
      this.lastResults.push({ player: p + 1, score: digits });
    }
    if (e.target === EXIT_GAME_OVER || (e.target === EXIT_MENU && !this.restoreRequested)) this.enterGameOver();
    else if (e.target === EXIT_NEXT_TABLE || e.target === EXIT_MENU) this.enterMenu();
    else throw e;
  }

  /** BCD score of the current player as shown on the panel (debug / tests). */
  get currentPlayer(): number {
    return this.mem.m[CURRENT_PLAYER] & 3;
  }

  // ------------------------------------------------------------------ native screens
  private enterMenu(): void {
    this.mode = 'menu';
    this.startTune(MENU_TUNE);
    this.drawMenu();
    this.onChange?.();
  }

  private enterGameOver(): void {
    this.mode = 'gameover';
    this.startTune(GAME_OVER_TUNE);
    this.drawGameOver();
    this.onChange?.();
  }

  private startTune(tune: number): void {
    const mem = this.mem;
    // Whole program image: the tune headers live at $0c00 / $0f00 / $1100 / $b900.
    mem.m.set(runtimeImage());
    mem.io.reset();
    mem.stack.length = 0;
    mem.clearRoutines();
    mem.install(bindMusic(mem));
    mem.regs.x = tune;
    mem.call(MUSIC_INIT);
    this.musicStarted = true;
    this.applyVolume();
  }

  private applyVolume(): void {
    if (this.mode === 'playing' || !this.musicStarted) return;
    this.mem.m[MUSIC_VOLUME] = this.music ? 0x1f : 0x10;
  }

  private stepScreen(): void {
    if (this.musicStarted) this.mem.call(MUSIC_PLAY);
    if (this.mode === 'menu') {
      if (this.pressed('F1')) this.setMusic(!this.music);
      if (this.pressed('F3')) this.setFx(!this.fx);
      if (this.pressed('F5')) this.setPlayers((this.players % 4) + 1);
      if (this.pressed('F7')) this.setTable(((this.table + 1) % 3) + 1);
      if (this.pressed('SPACE') || this.pressed('RETURN')) this.startTable();
    } else if (this.mode === 'gameover') {
      if (this.pressed('SPACE') || this.pressed('RETURN')) this.enterMenu();
    }
  }

  private clearText(): void {
    this.textMem.fill(0x20, 0x0400, 0x07e8);
    this.textColor.fill(1);
  }

  private text(row: number, s: string, color: number, col = Math.floor((40 - s.length) / 2)): void {
    for (let i = 0; i < s.length; i++) {
      const c = col + i;
      if (c < 0 || c >= 40) continue;
      this.textMem[0x0400 + row * 40 + c] = screenCode(s[i]);
      this.textColor[row * 40 + c] = color;
    }
  }

  private textBand(): DisplayBand {
    const vic = new Uint8Array(0x2f);
    vic[0x11] = 0x1b;
    vic[0x16] = 0x08;
    vic[0x18] = 0x18; // screen $0400, charset $2000
    vic[0x20] = 0;
    vic[0x21] = 0;
    return { line: 0, vic, bank: 0, ptrs: new Uint8Array(8) };
  }

  private drawMenu(): void {
    this.clearText();
    this.text(2, 'MECHANICUS', 7);
    this.text(4, '(C) 1991 CP VERLAG', 15);
    this.text(5, 'HITECH STUDIO', 15);
    this.text(9, `F1  MUSIC    ${this.music ? 'ON ' : 'OFF'}`, 3, 12);
    this.text(11, `F3  FX       ${this.fx ? 'ON ' : 'OFF'}`, 3, 12);
    this.text(13, `F5  PLAYERS  ${this.players}`, 3, 12);
    this.text(15, `F7  TABLE    ${this.table + 1}`, 3, 12);
    this.text(19, 'PRESS SPACE TO START', 1);
    this.text(22, 'SHIFT FLIPPERS  F1-F7 LAUNCH', 12);
    this.text(23, 'SPACE NUDGE  ESC MENU', 12);
    this.showText();
  }

  private drawGameOver(): void {
    this.clearText();
    this.text(4, 'GAME OVER', 2);
    this.text(7, `TABLE ${this.table + 1}`, 15);
    this.lastResults.forEach((r, i) => {
      this.text(10 + i * 2, `PLAYER ${r.player}   ${r.score}`, 7);
    });
    this.text(20, 'PRESS SPACE', 1);
    this.showText();
  }

  private showText(): void {
    this.screenMem = this.textMem;
    this.colorRam = this.textColor;
    this.bands = [this.textBand()];
  }
}
