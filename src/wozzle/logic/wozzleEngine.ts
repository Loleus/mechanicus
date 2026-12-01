import type { SidProfile } from '../audio/webSid6581Core';
import {
  ACCESS_CODES,
  BONUS_ROUNDS,
  DEFAULT_HIGHSCORES,
  ORIGINAL_LEVELS,
  STAGE_PROGRESSION,
  type AccessCodeEntry,
  type HighScoreEntry,
  type StageEntry,
} from '../data/originalLevels';

export const GRID_SIZE = 8;
export const CELL_COUNT = 64;
export const TIMER_SEGMENTS = 31;
export const TIMER_STEPS_PER_SEGMENT = 8;
export const TIMER_MAX_TICKS = TIMER_SEGMENTS * TIMER_STEPS_PER_SEGMENT; // 248 visible ticks ($0F6D)
// Exact C64 PAL cadence: main loop calls jsr $192C TWICE per iteration ($08AD + $129B->$16F9),
// so $0F83 runs at 25Hz (every 2 PAL frames = 40ms):
//   Normal ($0FEE = 15): 15 * 2 = 30 PAL frames/tick => 249 * 0.60s = 149.4s (~2m 29s)
//   Bonus  ($0FEE = 1):   1 * 2 =  2 PAL frames/tick => 249 * 0.04s =   9.96s (~10s)
export const SHUFFLE_FRAMES = 256;
export const SHUFFLE_MOVE_FRAMES = 8; // 160 ms: a 115 ms rotation finishes before the next move.
export const NORMAL_FRAMES_PER_TICK = 30;
export const BONUS_FRAMES_PER_TICK = 2;

export const DIR_UP = 0x01;
export const DIR_RIGHT = 0x02;
export const DIR_DOWN = 0x04;
export const DIR_LEFT = 0x08;

export interface RotationEffect {
  readonly x: number;
  readonly y: number;
  readonly direction: 'cw' | 'ccw';
  readonly quarterTurns?: number; // Visual batching only (default 1).
  readonly oldMask: number;
  readonly newMask: number;
}

export interface FireResult {
  readonly board: number[];
  readonly effects: RotationEffect[];
}

export interface BonusClearResult {
  readonly board: number[];
  readonly clearedBlocks: Array<{ x: number; y: number }>;
}

export interface TrainerConfig {
  infiniteLives: boolean;
  infiniteTime: boolean;
}

export interface WozzleSettings {
  sidProfile: SidProfile;
  soundEnabled: boolean; // Master audio permission (always OFF on fresh load)
  musicEnabled: boolean; // Always OFF when soundEnabled is OFF
  sfxEnabled: boolean; // Always OFF when soundEnabled is OFF
  visualStyle: 'c64' | 'hd';
  crtEnabled: boolean;
  crtAntialiasing: boolean;
  crtRasterWidth: number; // Multiplier vs 1 native C64 scanline (0.5 .. 2.5, default 1.4)
  crtColorMode: 'color' | 'bw' | 'mono';
  crtIntensity: number; // Overall CRT raster & phosphor intensity (0.0 .. 1.0)
  lockBlueViolet: boolean; // Keep classic C64 Theme 0 blue-violet palette on all 100 levels
  showDpad: 'auto' | 'on' | 'off';
  showHints: boolean;
  animateShuffle: boolean; // 256 PAL frames before the countdown (both visual styles)
  authenticBonusSpeed: boolean; // true = exact C64 $0FEE=1 at 25Hz (~10s), false = comfortable 20s
  trainer: TrainerConfig;
}

export interface WozzleProgress {
  /** Highest unlocked stage index in STAGE_PROGRESSION (0..118). Persists across Game Over. */
  maxUnlockedStageIndex: number;
  /** True when user enabled "Unlock All Levels" in Options. Cleared by Reset All Progress. */
  allLevelsUnlocked: boolean;
  /** Active checkpoint / selected stage index (0..118). */
  stageIndex: number;
  /** Active run score (reset to 0 on Game Over). */
  score: number;
  /** Active run lives (reset to 3 on Game Over). */
  lives: number;
  completedLevels: number; // 0..100
  completedBonuses: number; // 0..19
  playerName: string;
  updatedAt: number;
}

const STORAGE_LEVELS_KEY = 'wozzle_custom_levels_v1';
const STORAGE_HIGHSCORES_KEY = 'wozzle_highscores_v3';
const STORAGE_HIGHSCORES_LEGACY_KEY = 'wozzle_highscores_v2';
const STORAGE_SETTINGS_KEY = 'wozzle_settings_v4';
const STORAGE_SETTINGS_LEGACY_KEY = 'wozzle_settings_v3';
const STORAGE_PLAYER_KEY = 'wozzle_player_name_v1';
const STORAGE_PROGRESS_KEY = 'wozzle_progress_v2';
const STORAGE_PROGRESS_LEGACY_KEY = 'wozzle_progress_v1';

/** Exact C64 $1153: 4-bit rotate left = 90° CLOCKWISE (UP->RIGHT->DOWN->LEFT->UP). */
export function rotateCW(mask: number): number {
  const m = mask & 0x0f;
  return ((m << 1) | (m >> 3)) & 0x0f;
}

/** Exact C64 $113E: 4-bit rotate right = 90° COUNTER-CLOCKWISE (UP->LEFT->DOWN->RIGHT->UP). */
export function rotateCCW(mask: number): number {
  const m = mask & 0x0f;
  return ((m >> 1) | ((m & 1) << 3)) & 0x0f;
}

/** Exact C64 $0E83: horizontal mirror of a piece (swaps RIGHT bit1 <-> LEFT bit3). */
export function mirrorPieceH(mask: number): number {
  const m = mask & 0x0f;
  const rightToLeft = (m & DIR_RIGHT) << 2;
  const leftToRight = (m & DIR_LEFT) >> 2;
  return (m & ~(DIR_RIGHT | DIR_LEFT)) | rightToLeft | leftToRight;
}

/** Exact C64 $0E53: builds the horizontally mirrored 8x8 right-hand target display board. */
export function buildMirroredTarget(solvedBoard: readonly number[]): number[] {
  const out = new Array<number>(CELL_COUNT).fill(0);
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const src = solvedBoard[y * GRID_SIZE + x] & 0x0f;
      const dstX = GRID_SIZE - 1 - x;
      out[y * GRID_SIZE + dstX] = mirrorPieceH(src);
    }
  }
  return out;
}

/** Exact C64 $1174: rotates every neighbor pointed to by board[x,y]'s current arms 90° CW. */
export function rotateNeighborsCW(
  board: number[],
  x: number,
  y: number,
  effects?: RotationEffect[],
): void {
  const center = board[y * GRID_SIZE + x] & 0x0f;
  if (center === 0) return;

  const neighbors: Array<[number, number, number]> = [
    [DIR_UP, x, y - 1],
    [DIR_RIGHT, x + 1, y],
    [DIR_DOWN, x, y + 1],
    [DIR_LEFT, x - 1, y],
  ];

  for (const [bit, nx, ny] of neighbors) {
    if ((center & bit) !== 0 && nx >= 0 && nx < GRID_SIZE && ny >= 0 && ny < GRID_SIZE) {
      const idx = ny * GRID_SIZE + nx;
      const oldMask = board[idx] & 0x0f;
      const newMask = rotateCW(oldMask);
      board[idx] = newMask;
      if (effects && oldMask !== 0) {
        effects.push({ x: nx, y: ny, direction: 'cw', oldMask, newMask });
      }
    }
  }
}

/**
 * Exact C64 $1121 FIRE action:
 * 1) Neighbors pointed to by piece's CURRENT arms rotate 90° CW ($1174 -> $1153).
 * 2) Pressed piece itself rotates 90° CCW ($113E) — the OPPOSITE direction!
 */
export function applyFireAction(board: readonly number[], x: number, y: number): FireResult {
  const next = board.slice();
  const effects: RotationEffect[] = [];

  rotateNeighborsCW(next, x, y, effects);

  const idx = y * GRID_SIZE + x;
  const oldSelf = next[idx] & 0x0f;
  const newSelf = rotateCCW(oldSelf);
  next[idx] = newSelf;
  if (oldSelf !== 0) {
    effects.push({ x, y, direction: 'ccw', oldMask: oldSelf, newMask: newSelf });
  }

  return { board: next, effects };
}

/** Exact C64 $0DCD / $0E14: tiles a 2x2 bonus pattern [tl, tr, br, bl] across the 8x8 board. */
export function buildBonusBoard(pattern: readonly [number, number, number, number]): number[] {
  const [tl, tr, br, bl] = pattern;
  const board = new Array<number>(CELL_COUNT).fill(0);
  for (let y = 0; y < GRID_SIZE; y += 2) {
    for (let x = 0; x < GRID_SIZE; x += 2) {
      board[y * GRID_SIZE + x] = tl & 0x0f;
      board[y * GRID_SIZE + (x + 1)] = tr & 0x0f;
      board[(y + 1) * GRID_SIZE + (x + 1)] = br & 0x0f;
      board[(y + 1) * GRID_SIZE + x] = bl & 0x0f;
    }
  }
  return board;
}

/** Original $0F27: 256 random selections, rotating ONLY pointed-to neighbors
 * ($1174), not the selected piece ($113E is not called). RNG is injected rather
 * than emulating SID noise. Batch 8 logical steps per 160ms visual interval so
 * tweens finish, without reducing the original number of random selections.
 * Matches are deliberately NOT removed or rejected during startup.
 */
export function* scrambleFrames(
  solvedBoard: readonly number[],
  random: () => number = Math.random,
): Generator<{ board: number[]; x: number; y: number; effects: RotationEffect[] }> {
  const occupied = solvedBoard.flatMap((mask, i) => (mask & 15) ? [i] : []);
  let board = solvedBoard.slice();
  let x = 0;
  let y = 0;
  for (let frame = 0; frame < SHUFFLE_FRAMES; frame++) {
    if (frame % SHUFFLE_MOVE_FRAMES !== 0) {
      yield { board, x, y, effects: [] };
      continue;
    }
    const before = board;
    board = board.slice();
    const turns = new Map<number, number>();
    for (let step = 0; step < SHUFFLE_MOVE_FRAMES; step++) {
      const index = occupied.length ? occupied[Math.floor(random() * occupied.length)] : 0;
      x = index % GRID_SIZE;
      y = Math.floor(index / GRID_SIZE);
      const rotations: RotationEffect[] = [];
      rotateNeighborsCW(board, x, y, rotations);
      for (const effect of rotations) {
        const cell = effect.y * GRID_SIZE + effect.x;
        turns.set(cell, (turns.get(cell) ?? 0) + 1);
      }
    }
    const effects: RotationEffect[] = [];
    for (const [cell, count] of turns) {
      const net = count % 4;
      if (!net || before[cell] === board[cell]) continue;
      effects.push({ x: cell % GRID_SIZE, y: Math.floor(cell / GRID_SIZE),
        direction: net === 3 ? 'ccw' : 'cw', quarterTurns: net === 2 ? 2 : 1,
        oldMask: before[cell], newMask: board[cell] });
    }
    yield { board, x, y, effects };
  }
}

export function scrambleBoard(solvedBoard: readonly number[], _isBonus = false): number[] {
  let board = solvedBoard.slice();
  for (const frame of scrambleFrames(solvedBoard)) board = frame.board;
  return board;
}

/** Exact C64 $11C7: byte-for-byte comparison of playable 8x8 board against solved target. */
export function checkNormalVictory(board: readonly number[], target: readonly number[]): boolean {
  for (let i = 0; i < CELL_COUNT; i++) {
    if ((board[i] & 0x0f) !== (target[i] & 0x0f)) return false;
  }
  return true;
}

/**
 * Exact C64 $11EA bonus check:
 * Scans every 2x2 sub-window (x=0..6, y=0..6). If [tl, tr, br, bl] matches the bonus pattern,
 * clears all 4 cells to 0 (empty) and awards +1 extra life per cleared 2x2 block!
 */
export function checkAndClearBonusMatches(
  board: readonly number[],
  pattern: readonly [number, number, number, number],
): BonusClearResult {
  const [tl, tr, br, bl] = pattern;
  const next = board.slice();
  const clearedBlocks: Array<{ x: number; y: number }> = [];

  for (let y = 0; y < GRID_SIZE - 1; y++) {
    for (let x = 0; x < GRID_SIZE - 1; x++) {
      const iTL = y * GRID_SIZE + x;
      const iTR = y * GRID_SIZE + (x + 1);
      const iBR = (y + 1) * GRID_SIZE + (x + 1);
      const iBL = (y + 1) * GRID_SIZE + x;
      if (
        (next[iTL] & 0x0f) === (tl & 0x0f) &&
        (next[iTR] & 0x0f) === (tr & 0x0f) &&
        (next[iBR] & 0x0f) === (br & 0x0f) &&
        (next[iBL] & 0x0f) === (bl & 0x0f)
      ) {
        next[iTL] = 0;
        next[iTR] = 0;
        next[iBR] = 0;
        next[iBL] = 0;
        clearedBlocks.push({ x, y });
      }
    }
  }

  return { board: next, clearedBlocks };
}

/** Look up an 8-letter Access Code (case-insensitive). Returns matching entry or null. */
export function lookupAccessCode(input: string): AccessCodeEntry | null {
  const normalized = input.trim().toUpperCase();
  if (!normalized) return null;
  return ACCESS_CODES.find((entry) => entry.code === normalized) ?? null;
}

/** Returns the Access Code revealed after completing Bonus Round #bonusIdx (0..18), matching $1569. */
export function getAccessCodeAfterBonus(bonusIdx: number): AccessCodeEntry | null {
  const codeIdx = bonusIdx + 1; // Bonus #0 ($80) -> Code #1 (Level 6), ..., Bonus #18 ($92) -> Code #19 (Level 96)
  return ACCESS_CODES[codeIdx] ?? null;
}

export function getStageInfo(stageIndex: number): StageEntry | null {
  if (stageIndex < 0 || stageIndex >= STAGE_PROGRESSION.length) return null;
  return STAGE_PROGRESSION[stageIndex];
}

export function getBonusPattern(bonusIndex: number): readonly [number, number, number, number] {
  return BONUS_ROUNDS[bonusIndex % BONUS_ROUNDS.length];
}

/** Clone all 100 original levels into mutable arrays. */
export function cloneOriginalLevels(): number[][] {
  return ORIGINAL_LEVELS.map((lvl) => lvl.slice());
}

/** Load level bank (100 x 64) from localStorage, falling back to original C64 levels. */
export function loadLevelBank(): number[][] {
  try {
    const raw = localStorage.getItem(STORAGE_LEVELS_KEY);
    if (!raw) return cloneOriginalLevels();
    const parsed = JSON.parse(raw) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length === 100 &&
      parsed.every((row) => Array.isArray(row) && row.length === CELL_COUNT)
    ) {
      return parsed.map((row) => (row as number[]).map((v) => Number(v) & 0x0f));
    }
  } catch {
    // Ignore storage parse error
  }
  return cloneOriginalLevels();
}

export function saveLevelBank(levels: number[][]): void {
  try {
    localStorage.setItem(STORAGE_LEVELS_KEY, JSON.stringify(levels));
  } catch {
    // Ignore quota errors
  }
}

const STORAGE_LEVEL_SOURCE_KEY = 'wozzle_level_source_v1';

export function loadLevelSource(): number[][] {
  try {
    const raw = localStorage.getItem(STORAGE_LEVEL_SOURCE_KEY);
    if (raw) return importLevelsJson(raw) ?? cloneOriginalLevels();
  } catch { /* Storage may be unavailable. */ }
  return cloneOriginalLevels();
}

export function saveLevelSource(levels: number[][]): void {
  try {
    localStorage.setItem(STORAGE_LEVEL_SOURCE_KEY, exportLevelsJson(levels));
  } catch { /* Keep the in-memory source usable without storage. */ }
}

export function resetLevelBank(): number[][] {
  try {
    localStorage.removeItem(STORAGE_LEVELS_KEY);
    localStorage.removeItem(STORAGE_LEVEL_SOURCE_KEY);
  } catch {
    // Ignore
  }
  return cloneOriginalLevels();
}

/** Portable, versioned bank: 100 boards, each with 64 integer masks (0..15). */
export function exportLevelsJson(levels: readonly (readonly number[])[]): string {
  return JSON.stringify({ format: 'wozzle-levels', version: 1, levels }, null, 2);
}

export function importLevelsJson(text: string): number[][] | null {
  try {
    const data = JSON.parse(text);
    if (!data || data.format !== 'wozzle-levels' || data.version !== 1 ||
        !Array.isArray(data.levels) || data.levels.length !== 100) return null;
    const valid = data.levels.every((board: unknown) => Array.isArray(board) &&
      board.length === CELL_COUNT && board.every((mask: unknown) =>
        typeof mask === 'number' && Number.isInteger(mask) && mask >= 0 && mask <= 15));
    return valid ? data.levels.map((board: number[]) => board.slice()) : null;
  } catch {
    return null;
  }
}

const LEGACY_PLACEHOLDER_SCORES = new Set([
  'ROLF:1000',
  'MARC:900',
  'LARS:800',
  'TBN.DOS:700',
  'DARKMIGHTS:600',
  'CP-VERLAG:500',
  'WOZZLE:400',
  'C64:300',
]);

export function loadHighScores(): HighScoreEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_HIGHSCORES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as HighScoreEntry[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .slice(0, 8)
          .map((e) => ({
            name: String(e.name || 'PLAYER').slice(0, 12).toUpperCase(),
            score: Math.max(0, Number(e.score) || 0),
          }))
          .sort((a, b) => b.score - a.score);
      }
    }
    // Migrate genuine player scores from legacy v2 table (dropping old non-original placeholders)
    const legacyRaw = localStorage.getItem(STORAGE_HIGHSCORES_LEGACY_KEY);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw) as HighScoreEntry[];
      if (Array.isArray(legacyParsed)) {
        const playerEntries = legacyParsed
          .map((e) => ({
            name: String(e.name || 'PLAYER').slice(0, 12).toUpperCase(),
            score: Math.max(0, Number(e.score) || 0),
          }))
          .filter((e) => e.score > 0 && !LEGACY_PLACEHOLDER_SCORES.has(`${e.name}:${e.score}`));
        if (playerEntries.length > 0) {
          const merged = [...DEFAULT_HIGHSCORES.map((e) => ({ ...e })), ...playerEntries]
            .sort((a, b) => b.score - a.score)
            .slice(0, 8);
          localStorage.setItem(STORAGE_HIGHSCORES_KEY, JSON.stringify(merged));
          return merged;
        }
      }
    }
  } catch {
    // Ignore
  }
  return DEFAULT_HIGHSCORES.map((e) => ({ ...e }));
}

export function recordHighScore(name: string, score: number): HighScoreEntry[] {
  const list = loadHighScores();
  const cleanName = (name.trim() || 'PLAYER').slice(0, 12).toUpperCase();
  if (score > 0) {
    list.push({ name: cleanName, score });
  }
  list.sort((a, b) => b.score - a.score);
  const top8 = list.slice(0, 8);
  try {
    localStorage.setItem(STORAGE_HIGHSCORES_KEY, JSON.stringify(top8));
  } catch {
    // Ignore
  }
  return top8;
}

export function loadPlayerName(): string {
  try {
    const stored = localStorage.getItem(STORAGE_PLAYER_KEY);
    if (!stored || stored.trim().toUpperCase() === 'PLAYER') return 'YOUR NAME';
    return stored.slice(0, 10).toUpperCase();
  } catch {
    return 'YOUR NAME';
  }
}

export function savePlayerName(name: string): string {
  const clean = (name.trim() || 'YOUR NAME').slice(0, 10).toUpperCase();
  try {
    localStorage.setItem(STORAGE_PLAYER_KEY, clean);
  } catch {
    // Ignore
  }
  return clean;
}

export const CRT_MODE_DEFAULTS = {
  color: { crtAntialiasing: false, crtRasterWidth: 1.4, crtIntensity: 0.70 },
  bw: { crtAntialiasing: true, crtRasterWidth: 1.9, crtIntensity: 0.95 },
  mono: { crtAntialiasing: false, crtRasterWidth: 1.0, crtIntensity: 0.45 },
} as const;

export const DEFAULT_SETTINGS: WozzleSettings = {
  sidProfile: '6581-r2',
  soundEnabled: false,
  musicEnabled: false,
  sfxEnabled: false,
  visualStyle: 'c64',
  crtEnabled: true,
  ...CRT_MODE_DEFAULTS.color,
  crtColorMode: 'color',
  lockBlueViolet: false,
  showDpad: 'auto',
  showHints: true,
  animateShuffle: true,
  authenticBonusSpeed: true,
  trainer: {
    infiniteLives: false,
    infiniteTime: false,
  },
};

export function loadSettings(): WozzleSettings {
  try {
    const current = localStorage.getItem(STORAGE_SETTINGS_KEY);
    const raw = current ?? localStorage.getItem(STORAGE_SETTINGS_LEGACY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WozzleSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        crtColorMode: parsed.crtColorMode === 'bw' || parsed.crtColorMode === 'mono'
          ? parsed.crtColorMode : 'color',
        sidProfile: parsed.sidProfile === '6581-r4' || parsed.sidProfile === '8580'
          ? parsed.sidProfile : '6581-r2',
        // The first shuffle release defaulted to instant starts. Enable the corrected
        // startup on migration, while respecting explicit choices saved in v4.
        animateShuffle: current ? (parsed.animateShuffle ?? true) : true,
        // Audio toggles are NEVER persisted across reloads/restarts — user must always enable them explicitly
        soundEnabled: false,
        musicEnabled: false,
        sfxEnabled: false,
        trainer: {
          ...DEFAULT_SETTINGS.trainer,
          ...(parsed.trainer ?? {}),
        },
      };
    }
  } catch {
    // Ignore
  }
  return {
    ...DEFAULT_SETTINGS,
    soundEnabled: false,
    musicEnabled: false,
    sfxEnabled: false,
    trainer: { ...DEFAULT_SETTINGS.trainer },
  };
}

export function saveSettings(settings: WozzleSettings): void {
  try {
    // Persist visual/CRT/controls/trainer settings only — never persist sound/music/sfx
    const {
      soundEnabled: _snd,
      musicEnabled: _m,
      sfxEnabled: _s,
      ...persisted
    } = settings;
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(persisted));
  } catch {
    // Ignore
  }
}

export function createDefaultProgress(playerName = 'YOUR NAME'): WozzleProgress {
  return {
    maxUnlockedStageIndex: 0,
    allLevelsUnlocked: false,
    stageIndex: 0,
    score: 0,
    lives: 3,
    completedLevels: 0,
    completedBonuses: 0,
    playerName: (playerName.trim() || 'YOUR NAME').slice(0, 10).toUpperCase(),
    updatedAt: 0,
  };
}

/** Keep original C64 progress separate from each imported source bank. */
function progressStorageKey(): string {
  try {
    const source = localStorage.getItem(STORAGE_LEVEL_SOURCE_KEY);
    if (source) {
      let hash = 2166136261;
      for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
      return `wozzle_progress_json_${(hash >>> 0).toString(16)}`;
    }
  } catch { /* Fall back to original progress if storage is unavailable. */ }
  return STORAGE_PROGRESS_KEY;
}

export function loadProgress(): WozzleProgress {
  const maxIdx = STAGE_PROGRESSION.length - 1;
  try {
    const raw =
      localStorage.getItem(progressStorageKey()) ??
      (progressStorageKey() === STORAGE_PROGRESS_KEY ? localStorage.getItem(STORAGE_PROGRESS_LEGACY_KEY) : null);
    if (!raw) return createDefaultProgress(loadPlayerName());
    const parsed = JSON.parse(raw) as Partial<WozzleProgress>;
    if (typeof parsed !== 'object' || parsed === null) {
      return createDefaultProgress(loadPlayerName());
    }
    const stageIndex = Math.max(0, Math.min(maxIdx, Math.floor(Number(parsed.stageIndex) || 0)));
    const maxUnlockedStageIndex = Math.max(
      0,
      Math.min(maxIdx, Math.floor(Number(parsed.maxUnlockedStageIndex ?? stageIndex) || 0)),
    );
    const allLevelsUnlocked = Boolean(parsed.allLevelsUnlocked);
    const completedLevels = Math.max(
      0,
      Math.min(100, Math.floor(Number(parsed.completedLevels) || 0)),
    );
    const completedBonuses = Math.max(
      0,
      Math.min(19, Math.floor(Number(parsed.completedBonuses) || 0)),
    );
    const score = Math.max(0, Math.floor(Number(parsed.score) || 0));
    const lives = Math.max(1, Math.min(99, Math.floor(Number(parsed.lives) || 3)));
    const playerName =
      String(parsed.playerName || loadPlayerName())
        .trim()
        .slice(0, 10)
        .toUpperCase() || 'PLAYER';
    const updatedAt = Number(parsed.updatedAt) || 0;
    return {
      maxUnlockedStageIndex,
      allLevelsUnlocked,
      stageIndex,
      score,
      lives,
      completedLevels,
      completedBonuses,
      playerName,
      updatedAt,
    };
  } catch {
    return createDefaultProgress(loadPlayerName());
  }
}

export function saveProgress(progress: WozzleProgress): WozzleProgress {
  const maxIdx = STAGE_PROGRESSION.length - 1;
  const stageIndex = Math.max(0, Math.min(maxIdx, Math.floor(progress.stageIndex)));
  const maxUnlockedStageIndex = Math.max(
    0,
    Math.min(maxIdx, Math.floor(progress.maxUnlockedStageIndex)),
  );
  const clean: WozzleProgress = {
    maxUnlockedStageIndex,
    allLevelsUnlocked: Boolean(progress.allLevelsUnlocked),
    stageIndex,
    score: Math.max(0, Math.floor(progress.score)),
    lives: Math.max(1, Math.min(99, Math.floor(progress.lives))),
    completedLevels: Math.max(0, Math.min(100, Math.floor(progress.completedLevels))),
    completedBonuses: Math.max(0, Math.min(19, Math.floor(progress.completedBonuses))),
    playerName: (progress.playerName.trim() || 'PLAYER').slice(0, 10).toUpperCase(),
    updatedAt: progress.updatedAt || Date.now(),
  };
  try {
    localStorage.setItem(progressStorageKey(), JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

/** Clears saved progress, Unlock All Levels flag, and high scores/achievements from localStorage. */
export function clearAllProgress(): void {
  try {
    localStorage.removeItem(progressStorageKey());
    localStorage.removeItem(STORAGE_PROGRESS_KEY);
    localStorage.removeItem(STORAGE_PROGRESS_LEGACY_KEY);
    localStorage.removeItem(STORAGE_HIGHSCORES_KEY);
  } catch {
    // Ignore
  }
}

export function isStageUnlocked(stageIndex: number, progress: WozzleProgress): boolean {
  if (stageIndex < 0 || stageIndex >= STAGE_PROGRESSION.length) return false;
  return progress.allLevelsUnlocked || stageIndex <= progress.maxUnlockedStageIndex;
}

export function getMaxUnlockedStageIndex(progress: WozzleProgress): number {
  return progress.allLevelsUnlocked
    ? STAGE_PROGRESSION.length - 1
    : progress.maxUnlockedStageIndex;
}

export function getMaxUnlockedLevelNumber(progress: WozzleProgress): number {
  if (progress.allLevelsUnlocked) return 100;
  let maxLvl = 1;
  const limit = Math.min(STAGE_PROGRESSION.length - 1, progress.maxUnlockedStageIndex);
  for (let i = 0; i <= limit; i++) {
    const st = STAGE_PROGRESSION[i];
    if (st && st.kind === 'level') {
      maxLvl = Math.max(maxLvl, st.index + 1);
    }
  }
  return maxLvl;
}

/** Maps a 1-based normal level number (1..100) to its STAGE_PROGRESSION index (0..118). */
export function findStageIndexForLevelNumber(levelNumber: number): number {
  const clamped = Math.max(1, Math.min(100, Math.floor(levelNumber)));
  const idx = STAGE_PROGRESSION.findIndex(
    (st) => st.kind === 'level' && st.index === clamped - 1,
  );
  return idx >= 0 ? idx : 0;
}

/** Label for the Start button: START XXX/100 (or START BONUS XX/19 for bonus rounds). */
export function getStartStageLabelForIndex(stageIndex: number): string {
  const st = getStageInfo(stageIndex);
  if (!st) return 'START 001/100';
  if (st.kind === 'bonus') {
    const bn = String(st.index + 1).padStart(2, '0');
    return `START BONUS ${bn}/19`;
  }
  const lvl = String(st.index + 1).padStart(3, '0');
  return `START ${lvl}/100`;
}
