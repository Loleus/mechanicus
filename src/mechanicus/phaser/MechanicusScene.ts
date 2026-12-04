// Phaser scene that owns the native Mechanicus engine: runs the original table logic (translated
// to TypeScript) at the PAL frame rate, draws the screen with ScreenRenderer, streams the SID
// register writes to the audio engine and feeds keyboard / touch input straight into the game.

import Phaser from 'phaser';
import { sidAudio } from '../audio/sidAudio';
import { CrtOverlay } from '../graphics/crtShader';
import { PAL_FPS, SCREEN_H, SCREEN_W, ScreenRenderer } from '../graphics/screenRenderer';
import type { C64Key } from '../input/c64Keys';
import type { DisplayBand } from '../logic/hardware';
import { mapKeyboardCode, mapSpecialCode } from '../input/keyboardMap';
import { MechanicusEngine } from '../logic/mechanicusEngine';
import { MatterWorld } from '../physics/matterWorld';
import { loadSettings, saveSettings, type MechanicusSettings } from '../settings';
import { mechanicusBridge, type MechanicusCommand } from './MechanicusBridge';
import { computeScreenLayout, FULL_BORDER, TRIMMED_BORDER, type ScreenLayout } from './screenLayout';

const FRAME_MS = 1000 / PAL_FPS;
/** Never try to catch up more than this after a stall (tab switch, debugger). */
const MAX_CATCHUP_FRAMES = 4;
const TEXTURE_KEY = 'c64-screen';

/** The $7200/$7300 row-pointer tables are built by the level loader — until then
 *  they read as all zeros (ptr $5400), so require a few plausible non-empty rows
 *  before handing the ball to Matter.js. */
function edgeTablesReady(m: Uint8Array): boolean {
  let rows = 0;
  for (let y = 0; y < 256 && rows < 4; y++) {
    const lo = m[0x7200 + y];
    const hi = m[0x7300 + y];
    if (!lo && !hi) continue;
    const ptr = (((hi + 0x54) & 0xff) << 8) | lo;
    if (ptr >= 0x5400 && ptr < 0x9000) rows++;
  }
  return rows >= 4;
}

export class MechanicusScene extends Phaser.Scene {
  private engine!: MechanicusEngine;
  private readonly screenRenderer = new ScreenRenderer();
  private settings: MechanicusSettings = loadSettings();
  private texture!: Phaser.Textures.CanvasTexture;
  private imageData!: ImageData;
  /** Sub-frame sprite interpolation: band history of the last three logic steps plus the time
   * since the last step, so unstepped display ticks re-render objects at their in-between
   * positions (crisp, no lag, no ghosting — unlike frame blending). */
  private prevBands: readonly DisplayBand[] | null = null;
  private prev2Bands: readonly DisplayBand[] | null = null;
  private spriteMotion = false;
  private msSinceStep = 0;
  private screen!: Phaser.GameObjects.Image;
  private crtOverlay: CrtOverlay | null = null;
  private layout: ScreenLayout = { x: 0, y: 0, scale: 1, width: SCREEN_W, height: SCREEN_H };
  private reservedTop = 0;
  private reservedBottom = 0;

  private accumulator = 0;
  private uiPaused = false;
  private hidden = false;
  private frameDirty = true;
  /** Matter.js ball simulation (settings.matterPhysics); null = the original physics runs. */
  private matterWorld: MatterWorld | null = null;

  /** Reference counts per C64 key (several PC keys / touch buttons may hold the same key). */
  private readonly held = new Map<C64Key, number>();
  /** PC key code → C64 keys it pressed (so key-up releases exactly what key-down pressed). */
  private readonly codeKeys = new Map<string, readonly C64Key[]>();
  /**
   * Keys pressed and released again before the game ran a frame: they stay down for exactly one
   * frame so even the shortest tap reaches the game (a press itself is never delayed).
   */
  private readonly pendingRelease = new Set<C64Key>();
  private readonly seenDown = new Set<C64Key>();
  /** Keys released after the last frame: the game has not yet seen them up. */
  private readonly upNextFrame = new Set<C64Key>();
  /**
   * Re-presses that arrived before the game saw the previous release (very fast repeated taps, or
   * a stalled frame). They go down right after one "key up" frame so no press is ever merged away.
   */
  private readonly deferredDown = new Set<C64Key>();
  /** Touch "tap" commands: key -> frames left. */
  private readonly taps = new Map<C64Key, number>();

  private lastSnapshotKey = '';
  /** MUSIC / FX state seen last frame (turning one on also turns the master sound on). */
  private lastMusic = false;
  private lastFx = false;
  private cleanupFns: Array<() => void> = [];

  constructor() {
    super('MechanicusScene');
  }

  create(): void {
    this.engine = new MechanicusEngine();
    this.engine.trainer = { ...this.settings.trainer };
    this.engine.onChange = () => {
      this.autoEnableSound();
      this.emitState(true);
    };
    this.screenRenderer.setPalette(this.settings.palette);
    if (import.meta.env.DEV) Object.assign(window, { __mechanicus: this.engine, __mechanicusScene: this, __sid: sidAudio });

    this.texture = this.textures.createCanvas(TEXTURE_KEY, SCREEN_W, SCREEN_H)!;
    this.imageData = this.texture.context.createImageData(SCREEN_W, SCREEN_H);
    this.screen = this.add.image(0, 0, TEXTURE_KEY).setOrigin(0, 0);
    this.cameras.main.setBackgroundColor('#000000');

    // Keyboard
    const onKeyDown = (e: KeyboardEvent) => this.handleKey(e, true);
    const onKeyUp = (e: KeyboardEvent) => this.handleKey(e, false);
    const onBlur = () => this.releaseEverything();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    this.cleanupFns.push(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    });

    // Tap / click anywhere closes the intro and the highscore list, exactly like SPACE (not while a
    // name is being typed: there only RETURN finishes).
    this.input.on('pointerdown', () => {
      if (this.settings.soundEnabled) sidAudio.unlockFromUserGesture();
      if (this.uiPaused) return;
      const mode = this.engine.mode;
      if (mode === 'intro' || (mode === 'highscores' && !this.engine.nameEntry)) {
        this.engine.restoreKey();
        this.emitState(true);
      }
    });

    // Pause the game and audio while the tab is hidden.
    const onVisibility = () => {
      this.hidden = document.hidden;
      if (this.hidden) this.releaseEverything();
      sidAudio.setBackgroundPaused(this.hidden);
      this.accumulator = 0;
    };
    document.addEventListener('visibilitychange', onVisibility);
    this.cleanupFns.push(() => document.removeEventListener('visibilitychange', onVisibility));

    const canvasParent = this.game.canvas?.parentElement;
    if (canvasParent && this.game.canvas) {
      // The overlay uploads the native C64 frame canvas (not the Phaser canvas) — see CrtOverlay.
      this.crtOverlay = new CrtOverlay(canvasParent, this.game.canvas, this.texture.context.canvas, this.crtParams());
    }
    const postRender = () => this.crtOverlay?.render();
    this.game.events.on(Phaser.Core.Events.POST_RENDER, postRender);
    this.cleanupFns.push(() => this.game.events.off(Phaser.Core.Events.POST_RENDER, postRender));

    this.scale.on('resize', () => this.relayout());
    this.cleanupFns.push(mechanicusBridge.onCommand((cmd) => this.handleCommand(cmd)));

    this.lastMusic = this.engine.music;
    this.lastFx = this.engine.fx;
    sidAudio.setAudioConfig(this.settings.soundEnabled, this.settings.sidProfile);
    this.relayout();
    this.applyVisualStyle();
    this.uploadFrame();
    this.emitState(true);

    const cleanup = () => {
      for (const fn of this.cleanupFns.splice(0)) fn();
      this.crtOverlay?.destroy();
      this.crtOverlay = null;
      this.disposeMatter();
      sidAudio.setGamePaused(true);
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);
  }

  update(_time: number, delta: number): void {
    if (this.uiPaused || this.hidden) {
      this.accumulator = 0;
      this.msSinceStep = 0;
      return;
    }
    this.syncMatter();
    this.accumulator += Math.min(delta, 250);
    let frames = 0;
    while (this.accumulator >= FRAME_MS && frames < MAX_CATCHUP_FRAMES) {
      this.accumulator -= FRAME_MS;
      // The current bands become the history the next render extrapolates from.
      this.prev2Bands = this.prevBands;
      this.prevBands = this.engine.bands;
      this.matterWorld?.preStep();
      sidAudio.pushFrame(this.engine.step());
      this.matterWorld?.postStep(FRAME_MS);
      frames++;
      this.afterFrame();
      this.autoEnableSound();
    }
    if (frames === MAX_CATCHUP_FRAMES) this.accumulator = Math.min(this.accumulator, FRAME_MS);
    if (frames > 0) {
      this.msSinceStep = 0;
      this.updateSpriteMotion();
      this.frameDirty = true;
      this.uploadFrame();
      this.emitState(false);
    } else if (this.spriteMotion) {
      // No logic step, but objects are moving: show their in-between positions right away.
      this.msSinceStep += delta;
      this.frameDirty = true;
      this.uploadFrame();
    } else {
      this.msSinceStep += delta;
    }
  }

  /** True when any sprite register changed since the previous logic step (worth re-rendering). */
  private updateSpriteMotion(): void {
    const a = this.prevBands, b = this.engine.bands;
    if (!a || !b) { this.spriteMotion = true; return; }
    const sig = (bands: readonly DisplayBand[]): number[] => {
      const out: number[] = [];
      for (const bd of bands) {
        const v = bd.vic;
        out.push(bd.line, v[0x15], v[0x10]);
        for (let s = 0; s < 8; s++) out.push(v[s * 2], v[1 + s * 2]);
      }
      return out;
    };
    const sa = sig(a), sb = sig(b);
    this.spriteMotion = sa.length !== sb.length || sa.some((x, i) => x !== sb[i]);
  }

  /**
   * Sound is OFF at start. Switching MUSIC or FX on (F1 / F3 in the menu, the options window or
   * the touch buttons) switches the master sound on first, so the choice is actually heard.
   */
  private autoEnableSound(): void {
    const { music, fx } = this.engine;
    const turnedOn = (music && !this.lastMusic) || (fx && !this.lastFx);
    this.lastMusic = music;
    this.lastFx = fx;
    if (turnedOn && !this.settings.soundEnabled) {
      sidAudio.unlockFromUserGesture();
      this.applySettings({ soundEnabled: true });
    }
  }

  /** A key press is a user gesture: let the browser start the audio context right now. */
  private unlockOnGesture(code: string): void {
    if (this.settings.soundEnabled || this.engine.mode !== 'menu') return;
    if (code === 'F1' || code === 'F3' || code === 'F2' || code === 'F4') sidAudio.unlockFromUserGesture();
  }

  // ---------------------------------------------------------------- video
  private uploadFrame(): void {
    if (!this.frameDirty) return;
    this.frameDirty = false;
    const e = this.engine;
    const alpha = Math.max(0, Math.min(1, this.msSinceStep / FRAME_MS));
    const interp = this.prevBands && this.prev2Bands && this.spriteMotion
      ? { alpha, prev: this.prevBands, prev2: this.prev2Bands }
      : undefined;
    this.screenRenderer.render(e.screenMem, e.colorRam, e.bands, undefined, interp);
    new Uint32Array(this.imageData.data.buffer).set(this.screenRenderer.frame);
    this.texture.context.putImageData(this.imageData, 0, 0);
    this.texture.refresh();
  }

  private applyVisualStyle(): void {
    this.crtOverlay?.updateParams(this.crtParams());
  }

  private relayout(): void {
    const src = this.settings.fullBorder ? FULL_BORDER : TRIMMED_BORDER;
    const w = this.scale.width;
    const h = this.scale.height;
    this.layout = computeScreenLayout(w, h, src, this.reservedTop, this.reservedBottom);
    const { x, y, scale } = this.layout;
    this.screen.setCrop(src.cropX, src.cropY, src.width, src.height);
    this.screen.setScale(scale);
    this.screen.setPosition(x - src.cropX * scale, y - src.cropY * scale);
    this.crtOverlay?.updateParams(this.crtParams());
  }

  private crtParams() {
    const src = this.settings.fullBorder ? FULL_BORDER : TRIMMED_BORDER;
    const gw = Math.max(1, this.scale.width);
    const gh = Math.max(1, this.scale.height);
    return {
      // The CRT raster belongs to the authentic C64 picture only.
      enabled: this.settings.crtEnabled,
      antialiasing: this.settings.crtAntialiasing,
      colorMode: this.settings.crtColorMode,
      rasterWidth: this.settings.crtRasterWidth,
      intensity: this.settings.crtIntensity,
      c64PixelSize: Math.max(2, this.layout.scale),
      c64OriginY: this.layout.y,
      // Which part of the 384×272 frame is visible, and where it sits on the glass (UV).
      srcRect: [
        src.cropX / SCREEN_W,
        src.cropY / SCREEN_H,
        src.width / SCREEN_W,
        src.height / SCREEN_H,
      ] as const,
      dstRect: [
        this.layout.x / gw,
        this.layout.y / gh,
        this.layout.width / gw,
        this.layout.height / gh,
      ] as const,
    };
  }

  // ---------------------------------------------------------------- input
  private isTypingTarget(e: KeyboardEvent): boolean {
    const tag = (e.target as HTMLElement | null)?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  private handleKey(e: KeyboardEvent, down: boolean): void {
    if (this.isTypingTarget(e) || e.metaKey || e.altKey) return;
    if (e.ctrlKey && e.code !== 'ControlLeft') return; // keep browser shortcuts (Ctrl+R, Ctrl+W...)
    if (down && (this.uiPaused || this.hidden)) return;
    const mode = this.engine.mode;

    const special = mapSpecialCode(e.code);
    if (special) {
      // RESTORE: in a table the original NMI handler returns to the menu; it also closes the
      // intro and the highscore list.
      if (down && !e.repeat && special === 'restore' && mode !== 'menu') {
        e.preventDefault();
        this.engine.restoreKey();
      }
      return;
    }

    if (down) {
      const keys = mapKeyboardCode(e.code, mode);
      if (!keys) return;
      this.unlockOnGesture(e.code);
      e.preventDefault(); // F1/F5/F7/Space/Tab must not reach the browser
      if (e.repeat || this.codeKeys.has(e.code)) return;
      this.codeKeys.set(e.code, keys);
      for (const k of keys) this.hold(k);
    } else {
      const keys = this.codeKeys.get(e.code);
      if (!keys) return;
      e.preventDefault();
      this.codeKeys.delete(e.code);
      for (const k of keys) this.unhold(k);
    }
  }

  private hold(key: C64Key): void {
    const n = this.held.get(key) ?? 0;
    this.held.set(key, n + 1);
    if (n === 0) {
      this.seenDown.delete(key);
      if (this.pendingRelease.has(key) || this.upNextFrame.has(key)) this.deferredDown.add(key);
      else this.engine.keyDown(key); // takes effect in the very next game frame
    }
  }

  private unhold(key: C64Key): void {
    const n = this.held.get(key) ?? 0;
    if (n <= 0) return;
    if (n === 1) {
      this.held.delete(key);
      if (this.deferredDown.has(key)) return; // afterFrame() presses it for exactly one frame
      if (this.seenDown.has(key)) { this.engine.keyUp(key); this.upNextFrame.add(key); }
      else this.pendingRelease.add(key); // tap shorter than a frame: release after one frame
    } else {
      this.held.set(key, n - 1);
    }
  }

  private tap(key: C64Key, frames: number): void {
    if (this.taps.has(key)) return;
    this.taps.set(key, Math.max(1, frames));
    this.engine.keyDown(key);
  }

  /** Bookkeeping after each game frame (one-frame taps, touch taps). */
  private afterFrame(): void {
    this.upNextFrame.clear(); // the frame that just ran saw these keys up
    for (const k of this.held.keys()) if (!this.deferredDown.has(k)) this.seenDown.add(k);
    for (const k of this.pendingRelease) { this.engine.keyUp(k); this.upNextFrame.add(k); }
    this.pendingRelease.clear();
    for (const [k, left] of this.taps) {
      if (left <= 1) { this.taps.delete(k); this.engine.keyUp(k); this.upNextFrame.add(k); } else this.taps.set(k, left - 1);
    }
    for (const k of this.deferredDown) {
      if (this.upNextFrame.has(k)) continue;
      this.deferredDown.delete(k);
      this.engine.keyDown(k);
      if (!this.held.has(k)) this.pendingRelease.add(k);
    }
  }

  private releaseEverything(): void {
    this.held.clear();
    this.codeKeys.clear();
    this.pendingRelease.clear();
    this.seenDown.clear();
    this.upNextFrame.clear();
    this.deferredDown.clear();
    this.taps.clear();
    this.engine.releaseAll();
  }

  /** Create/dispose the Matter.js world when the mode or the setting changes. */
  private syncMatter(): void {
    const ready = this.settings.matterPhysics
      && this.engine.mode === 'playing'
      && edgeTablesReady(this.engine.mem.m);
    if (ready === !!this.matterWorld) return;
    if (ready) {
      (globalThis as Record<string, unknown>).__matter = true;
      try {
        this.matterWorld = new MatterWorld(this.engine);
      } catch (err) {
        console.error('[mechanicus] Matter.js init failed — falling back to the original physics', err);
        this.matterWorld = null;
        (globalThis as Record<string, unknown>).__matter = false;
      }
    } else {
      this.disposeMatter();
    }
  }

  private disposeMatter(): void {
    if (!this.matterWorld) return;
    this.matterWorld.dispose();
    this.matterWorld = null;
    (globalThis as Record<string, unknown>).__matter = false;
  }

  // -------------------------------------------------------------- bridge
  private handleCommand(cmd: MechanicusCommand): void {
    switch (cmd.type) {
      case 'key_down':
        if (!this.uiPaused) this.hold(cmd.key);
        break;
      case 'key_up':
        this.unhold(cmd.key);
        break;
      case 'tap_key':
        if (!this.uiPaused) this.tap(cmd.key, cmd.frames ?? 2);
        break;
      case 'show_intro':
        this.releaseEverything();
        this.engine.showIntro();
        this.emitState(true);
        break;
      case 'reset_highscores':
        this.engine.resetHighscores();
        break;
      case 'restore':
        this.engine.restoreKey();
        break;
      case 'set_paused':
        this.uiPaused = cmd.paused;
        if (cmd.paused) this.releaseEverything();
        sidAudio.setGamePaused(cmd.paused);
        this.accumulator = 0;
        this.emitState(true);
        break;
      case 'reset_machine':
        this.releaseEverything();
        sidAudio.resetChip();
        this.engine.reset();
        this.engine.trainer = { ...this.settings.trainer };
        this.lastMusic = this.engine.music;
        this.lastFx = this.engine.fx;
        this.accumulator = 0;
        this.frameDirty = true;
        this.uploadFrame();
        this.emitState(true);
        break;
      case 'set_music':
        if (cmd.on) sidAudio.unlockFromUserGesture();
        this.engine.setMusic(cmd.on);
        this.emitState(true);
        break;
      case 'set_fx':
        if (cmd.on) sidAudio.unlockFromUserGesture();
        this.engine.setFx(cmd.on);
        this.emitState(true);
        break;
      case 'set_players':
        this.engine.setPlayers(cmd.count);
        this.emitState(true);
        break;
      case 'set_table':
        this.engine.setTable(cmd.table);
        this.emitState(true);
        break;
      case 'set_reserved':
        this.reservedTop = Math.max(0, cmd.top);
        this.reservedBottom = Math.max(0, cmd.bottom);
        this.relayout();
        break;
      case 'update_settings':
        this.applySettings(cmd.patch);
        break;
    }
  }

  private applySettings(patch: Partial<MechanicusSettings>): void {
    const prev = this.settings;
    const next: MechanicusSettings = {
      ...prev,
      ...patch,
      trainer: { ...prev.trainer, ...(patch.trainer ?? {}) },
    };
    this.settings = next;
    saveSettings(next);
    this.engine.trainer = { ...next.trainer };
    this.engine.applyTrainers();
    if (next.palette !== prev.palette) {
      this.screenRenderer.setPalette(next.palette);
      this.applyVisualStyle();
      this.frameDirty = true;
      this.uploadFrame();
    }
    sidAudio.setAudioConfig(next.soundEnabled, next.sidProfile);
    this.relayout();
    this.emitState(true);
  }

  private emitState(force: boolean): void {
    const m = this.engine;
    const mode = m.mode;
    const key = `${mode}|${this.uiPaused}|${m.table}|${m.players}|${m.music}|${m.fx}|${m.nameEntry}`;
    if (!force && key === this.lastSnapshotKey) return;
    this.lastSnapshotKey = key;
    mechanicusBridge.emitState({
      mode,
      paused: this.uiPaused,
      table: m.table + 1,
      players: m.players,
      music: m.music,
      fx: m.fx,
      nameEntry: m.nameEntry,
      settings: this.settings,
    });
  }
}
