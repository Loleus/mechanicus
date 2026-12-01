// Authentic C64 MOS 6581 SID Audio Engine (Embedded cycle-accurate DeepSID WebSid WASM)
// - Master SOUND permission switch (always OFF on fresh load; when OFF, MUSIC & FX are strictly OFF)
// - Turning SOUND ON unlocks WebAudio ONLY — MUSIC & FX stay OFF until explicitly enabled by the user
// - Native WebAudio AudioBufferSourceNode streaming (zero AudioWorklet, zero ScriptProcessorNode,
//   zero dynamics compression, zero EQ hacks, 100% offline embedded WASM)

import { inflateSync } from 'fflate';
import { WOZZLE_SID_DEFLATED_BASE64 } from '../data/wozzleSidBinary';
import { WebSid6581Core, type SidProfile } from './webSid6581Core';

export type WozzleMusicTrack =
  | 'none'
  | 'title'
  | 'game'
  | 'bonus_intro'
  | 'bonus'
  | 'timeout'
  | 'highscore';

const CHUNK_SECONDS = 0.12;
const LOOKAHEAD_SECONDS = 0.6;
const SCHEDULER_INTERVAL_MS = 80;
const MUSIC_GAIN = 1.75;

function mapTrackToSubtune(track: Exclude<WozzleMusicTrack, 'none'>): number {
  switch (track) {
    case 'game':
      return 0; // Subtune 0 ($6000): Gameplay + Level Completed (uninterrupted)
    case 'bonus_intro':
      return 1; // Subtune 1 ($7700): BONUSROUND / FIGHT FOR LIVES! banner ($155F)
    case 'title':
    case 'bonus':
      return 2; // Subtune 2 ($7E00): Title menu ($0894) & Bonus round + Access Code ($0DD2)
    case 'timeout':
      return 3; // Subtune 3 ($8900): TIME OUT ($1550) & GAME OVER ($08C4)
    case 'highscore':
      return 4; // Subtune 4 ($9000): HIGHSCORES / VICTORY ($08D1)
  }
}

class SidAudioEngine {
  private ctx: AudioContext | null = null;
  private musicInput: AudioNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  private sidProfile: SidProfile = '6581-r2';
  private sidCore: WebSid6581Core | null = null;
  private sidCoreLoading: Promise<void> | null = null;
  private sidBinary: Uint8Array | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private schedulerTimer: number | null = null;
  private nextChunkTime = 0;

  // Always OFF by default on every fresh load / reload / restart
  private soundEnabled = false;
  private musicEnabled = false;
  private sfxEnabled = false;
  private backgroundPaused = false;

  private currentTrack: WozzleMusicTrack = 'none';
  private playingTrack: WozzleMusicTrack = 'none';
  private activeSceneToken: object | null = null;

  private effectiveMusicOn(): boolean {
    return this.soundEnabled && this.musicEnabled && !this.backgroundPaused;
  }

  private effectiveSfxOn(): boolean {
    return this.soundEnabled && this.sfxEnabled && !this.backgroundPaused;
  }

  /**
   * Call directly inside a user click/tap handler (e.g. SOUND: ON) to create and resume
   * the AudioContext under strict Firefox / Safari autoplay rules.
   */
  public unlockFromUserGesture(): void {
    if (typeof window === 'undefined') return;
    const ctx = this.createContextIfNeeded();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => this.onContextRunning())
        .catch(() => {});
    }

    // 1-sample silent warm-up wakes Firefox/Safari audio thread immediately on SOUND: ON
    try {
      const silentBuf = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }
  }

  private createContextIfNeeded(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Pure dry signal path: cycle-accurate MOS 6581 -> linear GainNode -> destination
      // (zero dynamics compression, zero limiter, zero artificial EQ)
      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = this.effectiveMusicOn() ? MUSIC_GAIN : 0;
      this.musicGain.connect(ctx.destination);
      this.musicInput = this.musicGain;

      // Pre-warm embedded WebSid WASM immediately on context creation (~15 ms async)
      this.ensureSidCoreLoading(ctx.sampleRate);

      this.sfxGain = ctx.createGain();
      this.sfxGain.gain.value = this.effectiveSfxOn() ? 0.28 : 0;
      this.sfxGain.connect(ctx.destination);

      if (typeof ctx.addEventListener === 'function') {
        ctx.addEventListener('statechange', () => {
          if (this.ctx === ctx && ctx.state === 'running') {
            this.onContextRunning();
          }
        });
      }
    }
    return this.ctx;
  }

  private ensureContext(): AudioContext | null {
    if (!this.soundEnabled || this.backgroundPaused) return null;

    const ctx = this.createContextIfNeeded();
    if (!ctx) return null;

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => this.onContextRunning())
        .catch(() => {});
    }
    return ctx;
  }

  private onContextRunning(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.musicGain) {
      this.musicGain.gain.value = this.effectiveMusicOn() ? MUSIC_GAIN : 0;
    }
    if (this.sfxGain) {
      this.sfxGain.gain.value = this.effectiveSfxOn() ? 0.28 : 0;
    }
    if (this.effectiveMusicOn() && this.currentTrack !== 'none') {
      this.syncMusicPlayback();
    }
  }

  private ensureSidCoreLoading(sampleRate: number): void {
    if (this.sidCore || this.sidCoreLoading) return;
    this.sidCoreLoading = WebSid6581Core.create(sampleRate, this.getSidBinary())
      .then((core) => {
        core.setProfile(this.sidProfile);
        this.sidCore = core;
        this.sidCoreLoading = null;
        if (this.effectiveMusicOn() && this.currentTrack !== 'none') {
          this.syncMusicPlayback();
        }
      })
      .catch((err) => {
        this.sidCoreLoading = null;
        console.warn('[Wozzle SID] Failed to initialize WebSid WASM:', err);
      });
  }

  private getSidBinary(): Uint8Array {
    if (this.sidBinary) return this.sidBinary;
    const binStr = window.atob(WOZZLE_SID_DEFLATED_BASE64);
    const compressed = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      compressed[i] = binStr.charCodeAt(i);
    }
    this.sidBinary = inflateSync(compressed);
    return this.sidBinary;
  }

  private stopScheduledAudio(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.clearScheduledSources();
    if (this.sidCore) {
      this.sidCore.setMuted(true);
      this.sidCore.stop();
    }
    this.playingTrack = 'none';
  }

  /** Drop WebAudio buffers without resetting the running C64/SID state. */
  private clearScheduledSources(): void {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    this.nextChunkTime = 0;
  }

  private scheduleChunks(): void {
    const ctx = this.ctx;
    const out = this.musicInput;
    const core = this.sidCore;
    if (!ctx || !out || !core || !this.effectiveMusicOn()) return;
    if (this.playingTrack === 'none') return;
    if (ctx.state !== 'running') return;

    const now = ctx.currentTime;
    if (this.activeSources.size === 0 || this.nextChunkTime < now - 0.05) {
      this.nextChunkTime = now + 0.02;
    }

    const chunkSamples = Math.max(4096, Math.round(ctx.sampleRate * CHUNK_SECONDS));
    const chunkDur = chunkSamples / ctx.sampleRate;

    let safety = 0;
    while (this.nextChunkTime < now + LOOKAHEAD_SECONDS && safety < 2) {
      safety++;
      const audioBuf = ctx.createBuffer(1, chunkSamples, ctx.sampleRate);
      const channelData = audioBuf.getChannelData(0);
      core.render(channelData);

      const src = ctx.createBufferSource();
      src.buffer = audioBuf;
      src.connect(out);
      this.activeSources.add(src);
      src.onended = () => {
        this.activeSources.delete(src);
        try {
          src.disconnect();
        } catch {
          // ignore
        }
      };

      const startAt = Math.max(ctx.currentTime + 0.005, this.nextChunkTime);
      src.start(startAt);
      this.nextChunkTime = startAt + chunkDur;
    }
  }

  private syncMusicPlayback(): void {
    const shouldPlay = this.effectiveMusicOn() && this.currentTrack !== 'none';

    if (!shouldPlay) {
      if (this.musicGain) {
        this.musicGain.gain.value = 0;
      }
      this.stopScheduledAudio();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.musicGain) return;
    this.musicGain.gain.value = MUSIC_GAIN;

    // Wait until Firefox/Safari transitions AudioContext to 'running'
    if (ctx.state !== 'running') {
      return;
    }

    // If the same underlying SID subtune is already streaming, keep playing without interruption
    if (
      this.playingTrack !== 'none' &&
      mapTrackToSubtune(this.playingTrack) ===
        mapTrackToSubtune(this.currentTrack as Exclude<WozzleMusicTrack, 'none'>) &&
      this.sidCore &&
      this.schedulerTimer !== null
    ) {
      this.playingTrack = this.currentTrack;
      this.scheduleChunks();
      return;
    }

    // Start or switch subtune cleanly from init
    this.stopScheduledAudio();

    if (!this.sidCore) {
      this.ensureSidCoreLoading(ctx.sampleRate);
      return;
    }

    try {
      const subtune = mapTrackToSubtune(this.currentTrack as Exclude<WozzleMusicTrack, 'none'>);
      this.sidCore.setMuted(false);
      this.sidCore.selectSubtune(subtune);
      this.playingTrack = this.currentTrack;
      this.nextChunkTime = ctx.currentTime + 0.02;

      this.scheduleChunks();

      this.schedulerTimer = window.setInterval(() => {
        this.scheduleChunks();
      }, SCHEDULER_INTERVAL_MS);
    } catch (err) {
      console.warn('[Wozzle SID] Failed to start music playback:', err);
    }
  }

  private syncPowerState(): void {
    if (this.backgroundPaused || !this.soundEnabled) {
      this.stopScheduledAudio();
      if (this.musicGain) this.musicGain.gain.value = 0;
      if (this.sfxGain) this.sfxGain.gain.value = 0;
      if (this.ctx && this.ctx.state === 'running' && this.backgroundPaused) {
        void this.ctx.suspend().catch(() => {});
      }
      return;
    }

    // Keep AudioContext warm and running as soon as master SOUND is ON
    this.ensureContext();

    if (this.sfxGain) {
      this.sfxGain.gain.value = this.effectiveSfxOn() ? 0.28 : 0;
    }

    this.syncMusicPlayback();
  }

  public unlock(): void {
    if (!this.soundEnabled) return;
    this.ensureContext();
    this.syncPowerState();
  }

  public setAudioConfig(soundEnabled: boolean, musicEnabled: boolean, sfxEnabled: boolean, sidProfile: SidProfile = '6581-r2'): void {
    const profileChanged = this.sidProfile !== sidProfile;
    this.sidProfile = sidProfile;
    this.sidCore?.setProfile(sidProfile);
    // Already-rendered WebAudio buffers still contain the old chip sound.
    // Flush those, but keep the emulator, subtune and scheduler running.
    if (profileChanged && this.playingTrack !== 'none') {
      this.clearScheduledSources();
    }
    this.soundEnabled = soundEnabled;
    this.musicEnabled = soundEnabled ? musicEnabled : false;
    this.sfxEnabled = soundEnabled && !this.musicEnabled ? sfxEnabled : false;
    if (!this.effectiveMusicOn()) {
      this.stopScheduledAudio();
    }
    this.syncPowerState();
  }

  public setBackgroundPaused(paused: boolean): void {
    if (this.backgroundPaused === paused) return;
    this.backgroundPaused = paused;
    this.syncPowerState();
  }

  public registerScene(token: object): void {
    this.activeSceneToken = token;
  }

  public unregisterScene(token: object): void {
    // Only stop music if the currently active scene is unmounting (prevents StrictMode ghost cleanup)
    if (this.activeSceneToken === token) {
      this.activeSceneToken = null;
      this.stopMusic();
    }
  }

  public playMusic(track: WozzleMusicTrack): void {
    const isOneShot = track === 'bonus_intro' || track === 'timeout';
    if (isOneShot && this.currentTrack !== track) {
      this.playingTrack = 'none';
    }
    this.currentTrack = track;
    this.syncMusicPlayback();
  }

  public stopMusic(): void {
    this.currentTrack = 'none';
    this.syncMusicPlayback();
  }

  // --- Independent Crisp Retro SFX ---

  private sfxTone(
    freq: number,
    type: OscillatorType,
    vol: number,
    dur: number,
    delaySec = 0,
  ): void {
    if (!this.effectiveSfxOn()) return;
    const ctx = this.ensureContext();
    const out = this.sfxGain;
    if (!ctx || !out) return;

    const fire = () => {
      if (!this.effectiveSfxOn() || !this.ctx || !this.sfxGain) return;
      const startTime = this.ctx.currentTime + delaySec;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(vol, startTime + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.max(0.02, dur));
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(startTime);
      osc.stop(startTime + Math.max(0.03, dur + 0.01));
    };

    if (ctx.state === 'running') {
      fire();
    } else {
      void ctx
        .resume()
        .then(fire)
        .catch(() => {});
    }
  }

  public sfxMove(): void {
    this.sfxTone(520, 'square', 0.08, 0.025, 0);
  }

  public sfxRotate(neighborCount: number): void {
    this.sfxTone(330, 'square', 0.16, 0.055, 0);
    for (let i = 0; i < Math.min(4, neighborCount); i++) {
      this.sfxTone(440 + i * 110, 'triangle', 0.14, 0.045, 0.025 + i * 0.02);
    }
  }

  public sfxBonusClear(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      this.sfxTone(f, 'square', 0.18, 0.08, idx * 0.05);
    });
  }

  public sfxScoreTick(pitchOffset = 0): void {
    this.sfxTone(660 + (pitchOffset % 16) * 28, 'square', 0.09, 0.025, 0);
  }

  public sfxLevelComplete(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.sfxTone(f, 'square', 0.16, 0.08, i * 0.07);
    });
  }

  public sfxTimeOut(): void {
    [440, 392, 349.23, 293.66].forEach((f, i) => {
      this.sfxTone(f, 'sawtooth', 0.16, 0.14, i * 0.12);
    });
  }

  public sfxEditorClick(): void {
    this.sfxTone(740, 'triangle', 0.12, 0.035, 0);
  }

  public sfxUiClick(): void {
    this.sfxTone(660, 'square', 0.12, 0.035, 0);
  }

  public sfxStart(): void {
    this.sfxTone(440, 'square', 0.16, 0.055, 0);
    this.sfxTone(659.25, 'square', 0.16, 0.065, 0.05);
    this.sfxTone(880, 'square', 0.18, 0.09, 0.105);
  }
}

export const sidAudio = new SidAudioEngine();
