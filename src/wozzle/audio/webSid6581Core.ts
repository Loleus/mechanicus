// Cycle-accurate Commodore 64 MOS 6581 SID engine powered by embedded DeepSID WebSid WASM.
// Pure standalone WebAssembly instantiation (zero external .wasm fetch, zero ScriptProcessorNode,
// zero AudioWorklet, zero dynamics compression, zero artificial reverb/stereo).

import { inflateSync } from 'fflate';
import { WEBSID_WASM_DEFLATED_BASE64 } from '../data/webSidWasmBinary';

export type SidProfile = '6581-r2' | '6581-r4' | '8580';
type FilterConfig = [number, number, number, number, number, number, number, number, number];

const TOTAL_MEMORY = 16777216; // 16 MiB (256 x 64 KiB pages)
const TOTAL_STACK = 5242880; // 5 MiB
const STATIC_BASE = 1024;
const STATIC_BUMP = 2344208;
const DYNAMICTOP_PTR = STATIC_BASE + STATIC_BUMP + 16; // 2345248
const STACKTOP = (DYNAMICTOP_PTR + 4 + 15) & -16; // 2345264
const DYNAMIC_BASE = Math.ceil((STACKTOP + TOTAL_STACK) / 16) * 16; // 7588144
const WASM_TABLE_SIZE = 82;

interface WebSidExports {
  __GLOBAL__sub_I_wavegenerator_cpp: () => void;
  __GLOBAL__sub_I_sid_cpp: () => void;
  _emu_load_file: (
    filenamePtr: number,
    dataPtr: number,
    dataLen: number,
    sampleRate: number,
    procBufSize: number,
    scopeEnabled: number,
    basicPtr: number,
    charPtr: number,
    kernalPtr: number,
    enableMd5: number,
  ) => number;
  _emu_set_subsong: (subsong: number) => number;
  _emu_compute_audio_samples: () => number;
  _emu_get_audio_buffer: () => number;
  _emu_get_audio_buffer_length: () => number;
  _emu_get_filter_cfg_6581: () => number;
  _emu_set_6581: (is6581: number) => void;
  _emu_set_filter_config_6581: (
    base: number,
    max: number,
    steepness: number,
    xOffset: number,
    distort: number,
    distortOffset: number,
    distortScale: number,
    distortThreshold: number,
    kink: number,
  ) => number;
  _emu_set_ntsc: (isNtsc: number) => void;
  _emu_set_stereo_level: (level: number) => void;
  _emu_set_reverb: (level: number) => void;
  _emu_enable_voice: (sidIdx: number, voiceIdx: number, on: number) => number;
  _emu_teardown: () => void;
  _malloc: (size: number) => number;
  _free: (ptr: number) => void;
}

// Exact DeepSID default WebSid (HQ) MOS 6581 R2 filter curve (js/player.js -> filterWebSid).
// Raw websid.wasm defaults to an ultra-dark R4 curve (x_offset=1473.75) that chokes Wozzle's
// filtered noise drums ($D416=$60-$68) down to ~230 Hz; R2 opens them cleanly just like DeepSID.
const DEEPSID_6581_R2_FILTER = [
  0.02387, // base
  0.92, // max
  360, // steepness
  957, // x_offset
  9.36, // distort
  118400, // distortOffset
  66.1125, // distortScale
  974, // distortThreshold
  325, // kink
] as const;

let cachedWasmBytes: Uint8Array | null = null;

function decodeBase64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getWasmBytes(): Uint8Array {
  if (!cachedWasmBytes) {
    cachedWasmBytes = inflateSync(decodeBase64ToBytes(WEBSID_WASM_DEFLATED_BASE64));
  }
  return cachedWasmBytes;
}

export class WebSid6581Core {
  private profile: SidProfile = '6581-r2';
  private readonly r4Filter: FilterConfig;
  private readonly exports: WebSidExports;
  private readonly heap16: Int16Array;
  private readonly sampleRate: number;
  private readonly dcHpAlpha: number;
  private readonly startFadeSamples: number;

  private pending = new Float32Array(0);
  private pendingPos = 0;
  private hpPrevIn = 0;
  private hpPrevOut = 0;
  private sampleCounter = 0;
  private playing = false;
  private muted = false;

  private constructor(exports: WebSidExports, memory: WebAssembly.Memory, sampleRate: number, r4Filter: FilterConfig) {
    this.r4Filter = r4Filter;
    this.exports = exports;
    this.heap16 = new Int16Array(memory.buffer);
    this.sampleRate = sampleRate;
    this.dcHpAlpha = Math.exp((-2.0 * Math.PI * 25.0) / this.sampleRate);
    this.startFadeSamples = Math.max(1, Math.round(this.sampleRate * 0.015));
  }

  public static async create(sampleRate: number, sidBinary: Uint8Array): Promise<WebSid6581Core> {
    const sr = sampleRate > 8000 ? Math.round(sampleRate) : 44100;
    const memory = new WebAssembly.Memory({
      initial: TOTAL_MEMORY / 65536,
      maximum: TOTAL_MEMORY / 65536,
    });
    const heapU8 = new Uint8Array(memory.buffer);
    const heap32 = new Int32Array(memory.buffer);

    const table = new WebAssembly.Table({
      initial: WASM_TABLE_SIZE,
      maximum: WASM_TABLE_SIZE,
      element: 'anyfunc',
    });

    const imports: WebAssembly.Imports = {
      global: {
        Infinity: Number.POSITIVE_INFINITY,
      },
      env: {
        memory,
        table,
        tableBase: 0,
        DYNAMICTOP_PTR,
        STACKTOP,
        abort: (msg?: number) => {
          throw new Error(`WebSid WASM abort (${msg ?? 0})`);
        },
        _abort: () => {
          throw new Error('WebSid WASM _abort');
        },
        abortOnCannotGrowMemory: () => {
          throw new Error('WebSid WASM out of memory');
        },
        enlargeMemory: () => 0,
        getTotalMemory: () => TOTAL_MEMORY,
        ___setErrNo: (err: number) => err,
        ___syscall6: () => 0,
        ___syscall140: () => 0,
        ___syscall146: () => 0,
        _emscripten_asm_const_i: () => 0,
        _emscripten_asm_const_ii: () => 0,
        _emscripten_memcpy_big: (dest: number, src: number, num: number) => {
          heapU8.set(heapU8.subarray(src, src + num), dest);
          return dest;
        },
        _llvm_exp2_f64: (x: number) => Math.pow(2, x),
      },
    };

    const wasmBytes = getWasmBytes();
    const wasmBuf = new ArrayBuffer(wasmBytes.byteLength);
    new Uint8Array(wasmBuf).set(wasmBytes);
    const { instance } = await WebAssembly.instantiate(wasmBuf, imports);
    const exports = instance.exports as unknown as WebSidExports;

    // Must initialize DYNAMICTOP *after* WebAssembly.instantiate (data segments zero that region)
    heap32[DYNAMICTOP_PTR >> 2] = DYNAMIC_BASE;

    // Run static C++ constructors for wavegenerator & SID engine
    exports.__GLOBAL__sub_I_wavegenerator_cpp();
    exports.__GLOBAL__sub_I_sid_cpp();

    // Load original PSID binary into emulator memory
    const nameBytes = new TextEncoder().encode('Wozzle.sid\0');
    const namePtr = exports._malloc(nameBytes.length);
    const dataPtr = exports._malloc(sidBinary.length);
    heapU8.set(nameBytes, namePtr);
    heapU8.set(sidBinary, dataPtr);

    const rc = exports._emu_load_file(namePtr, dataPtr, sidBinary.length, sr, 1024, 0, 0, 0, 0, 0);
    exports._free(namePtr);
    exports._free(dataPtr);
    if (rc !== 0) {
      throw new Error(`WebSid failed to load PSID binary (rc=${rc})`);
    }

    // Preserve the embedded engine's native dark R4 curve before applying R2.
    // The getter returns a pointer to nine doubles, not individual coefficients.
    const r4Filter = Array.from(new Float64Array(
      memory.buffer, exports._emu_get_filter_cfg_6581(), 9,
    )) as FilterConfig;
    const core = new WebSid6581Core(exports, memory, sr, r4Filter);
    core.applyProfile();
    return core;
  }

  private applyProfile(): void {
    this.exports._emu_set_6581(this.profile === '8580' ? 0 : 1);
    if (this.profile !== '8580') {
      const config: readonly [...FilterConfig] = this.profile === '6581-r2'
        ? DEEPSID_6581_R2_FILTER : this.r4Filter;
      this.exports._emu_set_filter_config_6581(...config);
    }
  }

  public setProfile(profile: SidProfile): void {
    if (this.profile === profile) return;
    this.profile = profile;
    this.applyProfile();
    // Discard samples synthesized under the previous chip/curve.
    this.pending = new Float32Array(0);
    this.pendingPos = 0;
  }

  public selectSubtune(subtune: number): void {
    this.exports._emu_set_subsong(subtune);
    this.applyProfile();
    this.exports._emu_set_reverb(0);
    this.pending = new Float32Array(0);
    this.pendingPos = 0;
    this.hpPrevIn = 0;
    this.hpPrevOut = 0;
    this.sampleCounter = 0;
    this.playing = true;
  }

  public stop(): void {
    this.playing = false;
    this.pending = new Float32Array(0);
    this.pendingPos = 0;
    this.hpPrevIn = 0;
    this.hpPrevOut = 0;
    this.sampleCounter = 0;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public setVoiceEnabled(voiceIdx: number, enabled: boolean): void {
    this.exports._emu_enable_voice(0, voiceIdx, enabled ? 1 : 0);
  }

  public render(out: Float32Array): void {
    if (!this.playing || this.muted) {
      out.fill(0);
      return;
    }

    const dcHpAlpha = this.dcHpAlpha;
    const fadeLen = this.startFadeSamples;
    let written = 0;

    while (written < out.length) {
      if (this.pendingPos >= this.pending.length) {
        this.exports._emu_compute_audio_samples();
        const ptr = this.exports._emu_get_audio_buffer();
        const len = this.exports._emu_get_audio_buffer_length();
        if (len <= 0) {
          out.fill(0, written);
          return;
        }
        const i16Start = ptr >> 1;
        if (this.pending.length !== len) {
          this.pending = new Float32Array(len);
        }
        for (let i = 0; i < len; i++) {
          const idx = i16Start + i * 2;
          this.pending[i] = (this.heap16[idx] + this.heap16[idx + 1]) / 65536.0;
        }
        this.pendingPos = 0;
      }

      const take = Math.min(out.length - written, this.pending.length - this.pendingPos);
      for (let i = 0; i < take; i++) {
        const raw = this.pending[this.pendingPos++];
        // 25 Hz DC blocker removes MOS 6581 power-on DC step without altering bass/kick
        const hp = dcHpAlpha * (this.hpPrevOut + raw - this.hpPrevIn);
        this.hpPrevIn = raw;
        this.hpPrevOut = hp;

        // 15 ms linear fade-in eliminates the initial D418 0->15 click on track start
        const fade = this.sampleCounter < fadeLen ? this.sampleCounter / fadeLen : 1.0;
        this.sampleCounter++;

        const s = hp * fade;
        out[written++] = s > 0.98 ? 0.98 : s < -0.98 ? -0.98 : s;
      }
    }
  }
}
