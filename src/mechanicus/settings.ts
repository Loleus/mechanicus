// Persistent user options (graphics, CRT, controls, trainers). Sound is never persisted:
// browsers require a user gesture, so SOUND always starts OFF.

import type { SidProfile } from './audio/webSid6581Core';
import type { PaletteName } from './graphics/screenRenderer';

export interface TrainerSettings {
  infiniteBalls: boolean;
  infiniteTime: boolean;
}

export type CrtColorMode = 'color' | 'bw' | 'mono';
export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface MechanicusSettings {
  sidProfile: SidProfile;
  /** Master audio permission (always OFF on a fresh load). */
  soundEnabled: boolean;
  palette: PaletteName;
  /** Show the full PAL border (384x272) instead of the borderless 320x223 view (display + lower-border messages). */
  fullBorder: boolean;
  crtEnabled: boolean;
  crtAntialiasing: boolean;
  /** Multiplier vs 1 native C64 scanline (0.5 .. 2.5). */
  crtRasterWidth: number;
  crtColorMode: CrtColorMode;
  /** Overall CRT raster & phosphor intensity (0.0 .. 1.0). */
  crtIntensity: number;
  touchControls: TouchControlsMode;
  /** Ball motion via Matter.js (natural rolling/bouncing) instead of the original
   *  per-pixel C64 collision scan. The original rules/scoring/sound keep running. */
  matterPhysics: boolean;
  trainer: TrainerSettings;
}

export const CRT_MODE_DEFAULTS = {
  color: { crtAntialiasing: false, crtRasterWidth: 1.4, crtIntensity: 0.7 },
  bw: { crtAntialiasing: true, crtRasterWidth: 1.9, crtIntensity: 0.95 },
  mono: { crtAntialiasing: false, crtRasterWidth: 1.0, crtIntensity: 0.45 },
} as const;

export const PALETTE_NAMES: readonly PaletteName[] = ['pepto', 'colodore', 'vice'];

export const DEFAULT_SETTINGS: MechanicusSettings = {
  sidProfile: '6581-r2',
  soundEnabled: false,
  palette: 'pepto',
  fullBorder: false,
  crtEnabled: true,
  ...CRT_MODE_DEFAULTS.color,
  crtColorMode: 'color',
  touchControls: 'auto',
  matterPhysics: true,
  trainer: { infiniteBalls: false, infiniteTime: false },
};

const STORAGE_SETTINGS_KEY = 'mechanicus_settings_v1';

const clamp = (v: unknown, lo: number, hi: number, dflt: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt;

/** Validates any (possibly stale or hand-edited) stored object. */
export function sanitizeSettings(raw: Partial<MechanicusSettings> | null | undefined): MechanicusSettings {
  const p = raw ?? {};
  const d = DEFAULT_SETTINGS;
  return {
    sidProfile: p.sidProfile === '6581-r4' || p.sidProfile === '8580' ? p.sidProfile : '6581-r2',
    soundEnabled: false,
    palette: PALETTE_NAMES.includes(p.palette as PaletteName) ? (p.palette as PaletteName) : d.palette,
    fullBorder: typeof p.fullBorder === 'boolean' ? p.fullBorder : d.fullBorder,
    crtEnabled: typeof p.crtEnabled === 'boolean' ? p.crtEnabled : d.crtEnabled,
    crtAntialiasing: typeof p.crtAntialiasing === 'boolean' ? p.crtAntialiasing : d.crtAntialiasing,
    crtRasterWidth: clamp(p.crtRasterWidth, 0.5, 2.5, d.crtRasterWidth),
    crtColorMode: p.crtColorMode === 'bw' || p.crtColorMode === 'mono' ? p.crtColorMode : 'color',
    crtIntensity: clamp(p.crtIntensity, 0, 1, d.crtIntensity),
    touchControls: p.touchControls === 'on' || p.touchControls === 'off' ? p.touchControls : 'auto',
    matterPhysics: typeof p.matterPhysics === 'boolean' ? p.matterPhysics : d.matterPhysics,
    trainer: {
      infiniteBalls: p.trainer?.infiniteBalls === true,
      infiniteTime: p.trainer?.infiniteTime === true,
    },
  };
}

export function loadSettings(): MechanicusSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (raw) return sanitizeSettings(JSON.parse(raw) as Partial<MechanicusSettings>);
  } catch {
    // Ignore unavailable / corrupted storage.
  }
  return sanitizeSettings(null);
}

export function saveSettings(settings: MechanicusSettings): void {
  try {
    const { soundEnabled: _sound, ...persisted } = settings;
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(persisted));
  } catch {
    // Ignore
  }
}
