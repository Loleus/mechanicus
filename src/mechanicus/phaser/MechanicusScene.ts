// Phaser scene hosting the emulated Commodore 64 running the original Mechanicus.
//
// Every display refresh the scene advances the C64 by as many PAL frames (50.125 Hz) as real time
// requires, hands each frame's SID writes to the audio engine and uploads the VIC-II frame into a
// canvas texture. The CRT raster shader (graphics/crtShader.ts) post-processes the Phaser canvas.

import Phaser from 'phaser';
import { sidAudio } from '../audio/sidAudio';
import { PAL_FPS, SCREEN_H, SCREEN_W, type C64Key } from '../emu/c64';
import { MechanicusMachine, type MachineMode } from '../emu/mechanicusMachine';
import { CrtOverlay } from '../graphics/crtShader';
import { blendFrames } from '../graphics/frameBlend';
import { mapKeyboardCode, mapSpecialCode } from '../input/keyboardMap';
import { loadSettings, saveSettings, type MechanicusSettings } from '../settings';
import { mechanicusBridge, type MechanicusCommand } from './MechanicusBridge';
import { computeScreenLayout, FULL_BORDER, TRIMMED_BORDER, type ScreenLayout } from './screenLayout';

const FRAME_MS = 1000 / PAL_FPS;
/** Never try to catch up more than this after a stall (tab switch, debugger). */
const MAX_CATCHUP_FRAMES = 4;
const TEXTURE_KEY = 'c64-screen';
/** The game scans the keyboard once per frame: a key must stay down at least this many frames. */
const MIN_HOLD_FRAMES = 3;

export class MechanicusScene extends Phaser.Scene {
  private machine!: MechanicusMachine;
  private settings: MechanicusSettings = loadSettings();
  private texture!: Phaser.Textures.CanvasTexture;
  private imageData!: ImageData;
  private screen!: Phaser.GameObjects.Image;
  private crtOverlay: CrtOverlay | null = null;
  private layout: ScreenLayout = { x: 0, y: 0, scale: 1, width: SCREEN_W, height: SCREEN_H };
  private reservedTop = 0;
  private reservedBottom = 0;

  private accumulator = 0;
  private uiPaused = false;
  private hidden = false;
  private frameDirty = true;
  /** Previous emulated frame (for SMOOTH MOTION frame blending) and the last blend weight shown. */
  private readonly prevFrame = new Uint32Array(SCREEN_W * SCREEN_H);
  private shownBlend = -1;

  /** Reference counts per C64 key (several PC keys / touch buttons may hold the same key). */
  private readonly held = new Map<C64Key, number>();
  /** PC key code → C64 keys it pressed (so key-up releases exactly what key-down pressed). */
  private readonly codeKeys = new Map<string, readonly C64Key[]>();
  /** C64 frame at which each key went down, and releases deferred until MIN_HOLD_FRAMES passed. */
  private readonly pressedAt = new Map<C64Key, number>();
  private readonly deferredRelease = new Set<C64Key>();

  private lastSnapshotKey = '';
  private cleanupFns: Array<() => void> = [];

  constructor() {
    super('MechanicusScene');
  }

  create(): void {
    this.machine = new MechanicusMachine(this.settings.palette);
    this.machine.trainer = { ...this.settings.trainer };
    if (import.meta.env.DEV) (window as unknown as { __mechanicus?: MechanicusMachine }).__mechanicus = this.machine;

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

    // Tap / click on the intro skips to the menu, exactly like SPACE.
    this.input.on('pointerdown', () => {
      if (this.settings.soundEnabled) sidAudio.unlockFromUserGesture();
      if (!this.uiPaused && this.machine.mode === 'intro') this.machine.tap('SPACE', 6);
    });

    // Pause emulation and audio while the tab is hidden.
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
      this.crtOverlay = new CrtOverlay(canvasParent, this.game.canvas, this.crtParams());
    }
    const postRender = () => this.crtOverlay?.render();
    this.game.events.on(Phaser.Core.Events.POST_RENDER, postRender);
    this.cleanupFns.push(() => this.game.events.off(Phaser.Core.Events.POST_RENDER, postRender));

    this.scale.on('resize', () => this.relayout());
    this.cleanupFns.push(mechanicusBridge.onCommand((cmd) => this.handleCommand(cmd)));

    sidAudio.setAudioConfig(this.settings.soundEnabled, this.settings.sidProfile);
    this.relayout();
    this.uploadFrame();
    this.emitState(true);

    const cleanup = () => {
      for (const fn of this.cleanupFns.splice(0)) fn();
      this.crtOverlay?.destroy();
      this.crtOverlay = null;
      sidAudio.setEmulationPaused(true);
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);
  }

  update(_time: number, delta: number): void {
    if (this.uiPaused || this.hidden) {
      this.accumulator = 0;
      return;
    }
    this.accumulator += Math.min(delta, 250);
    let frames = 0;
    const smooth = this.settings.smoothMotion;
    while (this.accumulator >= FRAME_MS && frames < MAX_CATCHUP_FRAMES) {
      this.accumulator -= FRAME_MS;
      if (smooth) this.prevFrame.set(this.machine.c64.frame);
      sidAudio.pushFrame(this.machine.runFrame());
      frames++;
      if (this.deferredRelease.size) this.flushDeferredReleases();
    }
    if (frames === MAX_CATCHUP_FRAMES) this.accumulator = Math.min(this.accumulator, FRAME_MS);
    if (frames > 0) this.frameDirty = true;
    if (smooth) {
      // Show the display refresh's position between the last two emulated frames (quantised so
      // an unchanged weight does not re-upload the texture).
      const t = Math.round((this.accumulator / FRAME_MS) * 16) / 16;
      if (t !== this.shownBlend) { this.shownBlend = t; this.frameDirty = true; }
    }
    if (frames > 0 || this.frameDirty) this.uploadFrame();
    if (frames > 0) this.emitState(false);
  }

  // ---------------------------------------------------------------- video
  private uploadFrame(): void {
    if (!this.frameDirty) return;
    this.frameDirty = false;
    const pixels = new Uint32Array(this.imageData.data.buffer);
    if (this.settings.smoothMotion && this.shownBlend >= 0) {
      blendFrames(this.prevFrame, this.machine.c64.frame, this.shownBlend, pixels);
    } else {
      pixels.set(this.machine.c64.frame);
    }
    this.texture.context.putImageData(this.imageData, 0, 0);
    this.texture.refresh();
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
    return {
      enabled: this.settings.crtEnabled,
      antialiasing: this.settings.crtAntialiasing,
      colorMode: this.settings.crtColorMode,
      rasterWidth: this.settings.crtRasterWidth,
      intensity: this.settings.crtIntensity,
      c64PixelSize: Math.max(2, this.layout.scale),
      c64OriginY: this.layout.y,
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
    const mode = this.machine.mode;

    const special = mapSpecialCode(e.code);
    if (special) {
      // RESTORE is only wired up (NMI handler) while a table is running: back to the menu.
      if (down && !e.repeat && special === 'restore' && mode === 'playing') {
        e.preventDefault();
        this.machine.restoreKey();
      }
      return;
    }

    if (down) {
      const keys = mapKeyboardCode(e.code, mode);
      if (!keys) return;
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
      this.deferredRelease.delete(key);
      if (!this.pressedAt.has(key)) this.pressedAt.set(key, this.machine.c64.frameCount);
      this.machine.keyDown(key);
    }
  }

  private unhold(key: C64Key): void {
    const n = this.held.get(key) ?? 0;
    if (n <= 0) return;
    if (n === 1) {
      this.held.delete(key);
      const since = this.machine.c64.frameCount - (this.pressedAt.get(key) ?? 0);
      if (since < MIN_HOLD_FRAMES) {
        this.deferredRelease.add(key); // very short tap: keep it down until the game saw it
      } else {
        this.pressedAt.delete(key);
        this.machine.keyUp(key);
      }
    } else {
      this.held.set(key, n - 1);
    }
  }

  private flushDeferredReleases(): void {
    const now = this.machine.c64.frameCount;
    for (const key of [...this.deferredRelease]) {
      if (now - (this.pressedAt.get(key) ?? 0) >= MIN_HOLD_FRAMES) {
        this.deferredRelease.delete(key);
        this.pressedAt.delete(key);
        this.machine.keyUp(key);
      }
    }
  }

  private releaseEverything(): void {
    this.held.clear();
    this.codeKeys.clear();
    this.pressedAt.clear();
    this.deferredRelease.clear();
    this.machine.releaseAll();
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
        if (!this.uiPaused) this.machine.tap(cmd.key, cmd.frames ?? 5);
        break;
      case 'restore':
        if (this.machine.mode === 'playing') this.machine.restoreKey();
        break;
      case 'set_paused':
        this.uiPaused = cmd.paused;
        if (cmd.paused) this.releaseEverything();
        sidAudio.setEmulationPaused(cmd.paused);
        this.accumulator = 0;
        this.emitState(true);
        break;
      case 'reset_machine':
        this.releaseEverything();
        sidAudio.resetChip();
        this.machine.boot();
        this.machine.trainer = { ...this.settings.trainer };
        this.accumulator = 0;
        this.frameDirty = true;
        this.uploadFrame();
        this.emitState(true);
        break;
      case 'set_music':
        this.machine.setMusic(cmd.on);
        this.emitState(true);
        break;
      case 'set_fx':
        this.machine.setFx(cmd.on);
        this.emitState(true);
        break;
      case 'set_players':
        this.machine.setPlayers(cmd.count);
        this.emitState(true);
        break;
      case 'set_table':
        this.machine.setTable(cmd.table);
        this.emitState(true);
        break;
      case 'reset_highscores':
        this.machine.resetHighscores();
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
    this.machine.trainer = { ...next.trainer };
    if (this.machine.mode === 'playing') this.machine.applyTrainers();
    if (next.palette !== prev.palette) {
      this.machine.setPalette(next.palette);
    }
    if (next.smoothMotion !== prev.smoothMotion || next.palette !== prev.palette) {
      // Avoid blending against a stale frame (other palette / not tracked while disabled).
      this.prevFrame.set(this.machine.c64.frame);
      this.shownBlend = -1;
      this.frameDirty = true;
      this.uploadFrame();
    }
    sidAudio.setAudioConfig(next.soundEnabled, next.sidProfile);
    this.relayout();
    this.emitState(true);
  }

  private emitState(force: boolean): void {
    const m = this.machine;
    const mode: MachineMode = m.mode;
    const key = `${mode}|${this.uiPaused}|${m.selectedLevel}|${m.players}|${m.music}|${m.fx}`;
    if (!force && key === this.lastSnapshotKey) return;
    this.lastSnapshotKey = key;
    mechanicusBridge.emitState({
      mode,
      paused: this.uiPaused,
      table: m.selectedLevel + 1,
      players: m.players,
      music: m.music,
      fx: m.fx,
      settings: this.settings,
    });
  }
}
