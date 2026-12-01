// Authentic Mechanicus sound: the ORIGINAL music/FX player ($1500, Markus Müller / Sidbusters),
// translated to TypeScript (logic/generated/music.ts), runs once per game frame. Every SID register
// write of a frame is queued here and replayed into the DeepSID WebSid WASM SID chip
// (MOS 6581 R2/R4 or 8580) — WebSid is used for sound synthesis only.
//
// - SOUND is always OFF on a fresh load (autoplay rules); turning it ON unlocks WebAudio.
// - MUSIC maps to the game's own music switches (menu F1 / F3), FX are part of the game and
//   always play while SOUND is ON.
// - Native WebAudio AudioBufferSourceNode streaming (no AudioWorklet / ScriptProcessorNode).

import { WebSid6581Core, type SidProfile } from './webSid6581Core';

/** Game frames per scheduled WebAudio buffer (2 x 20 ms). */
const FRAMES_PER_CHUNK = 2;
/** How far ahead audio is scheduled; keeps latency low enough for flipper FX. */
const LOOKAHEAD_SECONDS = 0.1;
const SCHEDULER_INTERVAL_MS = 15;
/** Frames waiting longer than this are merged (game ran ahead, e.g. tab was throttled). */
const MAX_QUEUED_FRAMES = 8;
const OUTPUT_GAIN = 1.6;

class SidAudioEngine {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private core: WebSid6581Core | null = null;
  private coreLoading: Promise<void> | null = null;
  private sidProfile: SidProfile = '6581-r2';
  private soundEnabled = false;
  private backgroundPaused = false;
  private gamePaused = false;
  private timer: number | null = null;
  private nextTime = 0;
  private readonly queue: number[][] = [];
  /** Last value written to each register — used to resync the chip when sound is switched on. */
  private readonly shadow = new Uint8Array(0x19);
  private needsResync = true;
  private readonly sources = new Set<AudioBufferSourceNode>();

  private get active(): boolean {
    return this.soundEnabled && !this.backgroundPaused && !this.gamePaused;
  }

  /** Call inside a user gesture (SOUND: ON) so Safari/Firefox allow the AudioContext. */
  public unlockFromUserGesture(): void {
    const ctx = this.createContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    try {
      const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch { /* ignore */ }
  }

  private createContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext
        || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.gain = ctx.createGain();
      this.gain.gain.value = 0;
      this.gain.connect(ctx.destination);
      ctx.addEventListener?.('statechange', () => this.sync());
      this.loadCore(ctx.sampleRate);
    }
    return this.ctx;
  }

  private loadCore(sampleRate: number): void {
    if (this.core || this.coreLoading) return;
    this.coreLoading = WebSid6581Core.create(sampleRate)
      .then((core) => {
        core.setProfile(this.sidProfile);
        this.core = core;
        this.coreLoading = null;
        this.needsResync = true;
        this.sync();
      })
      .catch((err) => {
        this.coreLoading = null;
        console.warn('[Mechanicus SID] WebSid WASM failed to initialise:', err);
      });
  }

  public setAudioConfig(soundEnabled: boolean, sidProfile: SidProfile = '6581-r2'): void {
    this.sidProfile = sidProfile;
    this.core?.setProfile(sidProfile);
    if (soundEnabled && !this.soundEnabled) this.needsResync = true;
    this.soundEnabled = soundEnabled;
    if (soundEnabled) this.createContext();
    this.sync();
  }

  public setBackgroundPaused(paused: boolean): void {
    if (this.backgroundPaused === paused) return;
    this.backgroundPaused = paused;
    this.sync();
  }

  /** The game is paused (PAUSE / options): hold the SID state, output silence. */
  public setGamePaused(paused: boolean): void {
    if (this.gamePaused === paused) return;
    this.gamePaused = paused;
    this.sync();
  }

  /** Register writes of one game frame: flat [reg, value, reg, value, ...]. */
  public pushFrame(writes: number[]): void {
    for (let i = 0; i < writes.length; i += 2) this.shadow[writes[i]] = writes[i + 1];
    if (!this.active || !this.core) return;
    this.queue.push(writes);
    while (this.queue.length > MAX_QUEUED_FRAMES) this.applyWrites(this.queue.shift()!);
  }

  /** Machine reset: forget queued writes and silence the chip. */
  public resetChip(): void {
    this.queue.length = 0;
    this.shadow.fill(0);
    this.core?.resetChip();
  }

  private applyWrites(writes: number[]): void {
    const core = this.core;
    if (!core) return;
    for (let i = 0; i < writes.length; i += 2) core.writeRegister(writes[i], writes[i + 1]);
  }

  private sync(): void {
    const ctx = this.ctx;
    const run = this.active && !!ctx && !!this.core;
    if (ctx && this.gain) this.gain.gain.value = run ? OUTPUT_GAIN : 0;
    if (!run) {
      this.stopScheduler();
      this.queue.length = 0;
      if (ctx && ctx.state === 'running' && (this.backgroundPaused || !this.soundEnabled)) {
        void ctx.suspend().catch(() => {});
      }
      return;
    }
    if (ctx!.state === 'suspended') void ctx!.resume().catch(() => {});
    if (this.needsResync && this.core) {
      // Bring the chip to the game's current register state (voices + filter + volume).
      for (let r = 0; r < 0x19; r++) this.core.writeRegister(r, this.shadow[r]);
      this.needsResync = false;
    }
    if (this.timer === null) {
      this.nextTime = 0;
      this.timer = window.setInterval(() => this.schedule(), SCHEDULER_INTERVAL_MS);
      this.schedule();
    }
  }

  private stopScheduler(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    for (const src of this.sources) {
      try { src.onended = null; src.stop(); src.disconnect(); } catch { /* already stopped */ }
    }
    this.sources.clear();
    this.needsResync = true;
  }

  private schedule(): void {
    const ctx = this.ctx;
    const core = this.core;
    const out = this.gain;
    if (!ctx || !core || !out || ctx.state !== 'running' || !this.active) return;
    const now = ctx.currentTime;
    if (this.nextTime < now + 0.005) this.nextTime = now + 0.02;
    let safety = 0;
    while (this.nextTime < now + LOOKAHEAD_SECONDS && safety++ < 4) {
      const frames: Float32Array[] = [];
      let total = 0;
      for (let f = 0; f < FRAMES_PER_CHUNK; f++) {
        const writes = this.queue.shift();
        if (writes) this.applyWrites(writes);
        const pcm = core.renderFrame();
        frames.push(pcm.slice());
        total += pcm.length;
      }
      if (total === 0) return;
      const buffer = ctx.createBuffer(1, total, core.sampleRateHz);
      const data = buffer.getChannelData(0);
      let pos = 0;
      for (const pcm of frames) { data.set(pcm, pos); pos += pcm.length; }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(out);
      this.sources.add(src);
      src.onended = () => {
        this.sources.delete(src);
        try { src.disconnect(); } catch { /* ignore */ }
      };
      const startAt = Math.max(now + 0.005, this.nextTime);
      src.start(startAt);
      this.nextTime = startAt + total / core.sampleRateHz;
    }
  }
}

export const sidAudio = new SidAudioEngine();
