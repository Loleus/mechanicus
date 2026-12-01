import { useEffect, useMemo, useRef } from 'react';
import {
  WOZZLE_FONT_2X2,
  WOZZLE_INTRO_SPARKLES,
  WOZZLE_INTRO_SPARKLE_COLORS,
  WOZZLE_LOGO_CHARSET,
  WOZZLE_LOGO_COLORS,
  WOZZLE_LOGO_COLS,
  WOZZLE_LOGO_HEIGHT,
  WOZZLE_LOGO_MAP,
  WOZZLE_LOGO_ROWS,
  WOZZLE_LOGO_WIDTH,
} from '../data/originalIntroGfx';
import { CURSOR_SPRITE_FRAMES } from '../data/originalTilesets';

export type C64FontPalette =
  | 'blue'
  | 'yellow'
  | 'cyan'
  | 'green'
  | 'white'
  | 'muted'
  | 'red'
  | 'purple';

// Shared subdued UI colors: teal accents (WOZZEDIT), silver labels (OPTIONS).
// Dark bevels and restrained highlights keep the original multicolor glyphs
// dimensional without making their lit strokes look inflated.
const TEAL_TEXT = ['#245052', '#83bfbd', '#a2d0ce'] as const;
const SILVER_TEXT = ['#343e50', '#b2bdce', '#c5cedc'] as const;
const PALETTES: Record<C64FontPalette, readonly [string, string, string]> = {
  yellow: TEAL_TEXT, // Legacy accent name; intentionally no yellow text.
  cyan: TEAL_TEXT,
  blue: SILVER_TEXT,
  green: SILVER_TEXT,
  white: SILVER_TEXT,
  muted: ['#293140', '#788398', '#919caf'],
  red: SILVER_TEXT,
  purple: SILVER_TEXT,
};

// Extra matching 16x16 multicolor glyphs (for symbols not present in original $2000 set)
// Encoded as 16 rows of 8 multicolor pixels ('0'=transparent, '1'=shadow, '2'=main, '3'=highlight)
const EXTRA_GLYPHS_ROWS: Record<string, readonly string[]> = {
  '+': [
    '00000000',
    '00000000',
    '00023000',
    '00021000',
    '00021000',
    '02223220',
    '01121110',
    '00021000',
    '00021000',
    '00021000',
    '00011000',
    '00000000',
    '00000000',
    '00000000',
    '00000000',
    '00000000',
  ],
  '/': [
    '00000000',
    '00000230',
    '00000210',
    '00002300',
    '00002100',
    '00023000',
    '00021000',
    '00230000',
    '00210000',
    '02300000',
    '02100000',
    '01100000',
    '00000000',
    '00000000',
    '00000000',
    '00000000',
  ],
  '(': [
    '00002300',
    '00023100',
    '00231000',
    '00210000',
    '00210000',
    '00210000',
    '00210000',
    '00210000',
    '00210000',
    '00210000',
    '00231000',
    '00021000',
    '00001100',
    '00000000',
    '00000000',
    '00000000',
  ],
  ')': [
    '00230000',
    '00123000',
    '00012300',
    '00002100',
    '00002100',
    '00002100',
    '00002100',
    '00002100',
    '00002100',
    '00002100',
    '00012300',
    '00121000',
    '00110000',
    '00000000',
    '00000000',
    '00000000',
  ],
  '%': [
    '00000000',
    '02300023',
    '02100021',
    '01100230',
    '00000210',
    '00002300',
    '00021000',
    '00230000',
    '00210230',
    '02300210',
    '02100110',
    '01100000',
    '00000000',
    '00000000',
    '00000000',
    '00000000',
  ],
  '?': [
    '00222300',
    '02311230',
    '02100210',
    '00002310',
    '00023100',
    '00021000',
    '00021000',
    '00011000',
    '00000000',
    '00023000',
    '00021000',
    '00011000',
    '00000000',
    '00000000',
    '00000000',
    '00000000',
  ],
  '&': [
    '00223000',
    '02312100',
    '02102100',
    '00221000',
    '02312300',
    '02100210',
    '02100230',
    '02102310',
    '02323121',
    '00221011',
    '00110000',
    '00000000',
    '00000000',
    '00000000',
    '00000000',
    '00000000',
  ],
};

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

let cachedLogoCanvas: HTMLCanvasElement | null = null;
let cachedLogoDataUrl: string | null = null;
let cachedSparkleCanvases: HTMLCanvasElement[] | null = null;

export function getWozzleLogoCanvas(): HTMLCanvasElement | null {
  if (cachedLogoCanvas) return cachedLogoCanvas;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = WOZZLE_LOGO_WIDTH;
  canvas.height = WOZZLE_LOGO_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(WOZZLE_LOGO_WIDTH, WOZZLE_LOGO_HEIGHT);
  const data = img.data;
  const cols = WOZZLE_LOGO_COLORS.map(hexToRgb);

  for (let r = 0; r < WOZZLE_LOGO_ROWS; r++) {
    for (let c = 0; c < WOZZLE_LOGO_COLS; c++) {
      const tileIdx = WOZZLE_LOGO_MAP[r * WOZZLE_LOGO_COLS + c];
      const baseOff = tileIdx * 8;
      for (let y = 0; y < 8; y++) {
        const byte = WOZZLE_LOGO_CHARSET[baseOff + y];
        for (let x = 0; x < 4; x++) {
          const bits = (byte >> (6 - x * 2)) & 3;
          if (bits === 0) continue; // transparent background
          const [cr, cg, cb] = cols[bits - 1];
          const py = r * 8 + y;
          const px0 = c * 8 + x * 2;
          for (let dx = 0; dx < 2; dx++) {
            const idx = (py * WOZZLE_LOGO_WIDTH + px0 + dx) * 4;
            data[idx] = cr;
            data[idx + 1] = cg;
            data[idx + 2] = cb;
            data[idx + 3] = 255;
          }
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  cachedLogoCanvas = canvas;
  return cachedLogoCanvas;
}

export function getWozzleLogoDataUrl(): string {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  const canvas = getWozzleLogoCanvas();
  if (!canvas) return '';
  cachedLogoDataUrl = canvas.toDataURL('image/png');
  return cachedLogoDataUrl;
}

/** Pre-render all 16 authentic C64 intro multicolor sparkle sprite frames (24x21 native px). */
export function getIntroSparkleSpriteCanvases(): HTMLCanvasElement[] {
  if (cachedSparkleCanvases) return cachedSparkleCanvases;
  if (typeof document === 'undefined') return [];

  const cols = WOZZLE_INTRO_SPARKLE_COLORS.map(hexToRgb);
  const canvases: HTMLCanvasElement[] = [];

  for (let f = 0; f < CURSOR_SPRITE_FRAMES.length; f++) {
    const frame = CURSOR_SPRITE_FRAMES[f];
    const canvas = document.createElement('canvas');
    canvas.width = 24;
    canvas.height = 21;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const img = ctx.createImageData(24, 21);
      const data = img.data;
      for (let y = 0; y < 21; y++) {
        for (let b = 0; b < 3; b++) {
          const byte = frame[y * 3 + b];
          for (let p = 0; p < 4; p++) {
            const bits = (byte >> (6 - p * 2)) & 3;
            if (bits === 0) continue;
            const [cr, cg, cb] = cols[bits - 1];
            const px0 = b * 8 + p * 2;
            for (let dx = 0; dx < 2; dx++) {
              const idx = (y * 24 + px0 + dx) * 4;
              data[idx] = cr;
              data[idx + 1] = cg;
              data[idx + 2] = cb;
              data[idx + 3] = 255;
            }
          }
        }
      }
      ctx.putImageData(img, 0, 0);
    }
    canvases.push(canvas);
  }

  cachedSparkleCanvases = canvases;
  return canvases;
}

interface RenderedBitmapText {
  url: string;
  width: number;
  height: number;
}

const textRenderCache = new Map<string, RenderedBitmapText>();
const MAX_CACHE_ENTRIES = 640;

function normalizeText(input: string): string {
  return input
    .toUpperCase()
    .replace(/×/g, 'X')
    .replace(/[–—]/g, '-')
    .replace(/·/g, '-')
    .replace(/♪/g, '')
    .trim();
}

function getGlyphAdvance(ch: string): number {
  if (ch === ' ') return 10;
  if (ch === ':' || ch === '!' || ch === '.' || ch === ',' || ch === "'") return 12;
  return 16;
}

function scale2xPass(src: Uint8Array, w: number, h: number): Uint8Array {
  const outW = w * 2;
  const out = new Uint8Array(outW * h * 2);
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    const nOff = y > 0 ? (y - 1) * w : -1;
    const sOff = y + 1 < h ? (y + 1) * w : -1;
    const outTop = y * 2 * outW;
    const outBot = (y * 2 + 1) * outW;
    for (let x = 0; x < w; x++) {
      const P = src[rowOff + x] ?? 0;
      const N = nOff >= 0 ? (src[nOff + x] ?? 0) : 0;
      const S = sOff >= 0 ? (src[sOff + x] ?? 0) : 0;
      const W = x > 0 ? (src[rowOff + x - 1] ?? 0) : 0;
      const E = x + 1 < w ? (src[rowOff + x + 1] ?? 0) : 0;

      let tl = P;
      let tr = P;
      let bl = P;
      let br = P;
      if (N !== S && W !== E) {
        if (N === W) tl = N;
        if (N === E) tr = N;
        if (S === W) bl = S;
        if (S === E) br = S;
      }

      const ox = x * 2;
      out[outTop + ox] = tl;
      out[outTop + ox + 1] = tr;
      out[outBot + ox] = bl;
      out[outBot + ox + 1] = br;
    }
  }
  return out;
}

function renderBitmapText(rawText: string, palette: C64FontPalette): RenderedBitmapText {
  const text = normalizeText(rawText);
  const key = `${palette}|${text}`;
  const cached = textRenderCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined' || text.length === 0) {
    return { url: '', width: 1, height: 16 };
  }

  let totalW = 0;
  for (let i = 0; i < text.length; i++) {
    totalW += getGlyphAdvance(text[i]);
  }
  totalW = Math.max(2, totalW);
  const height = 16;

  // Native C64 multicolor grid: 1 cell = 2 logical px wide x 1 logical px tall
  const cellW = Math.max(1, Math.ceil(totalW / 2));
  const grid = new Uint8Array(cellW * height);

  const setCell = (cx: number, cy: number, colorSlot: number) => {
    if (colorSlot <= 0 || cx < 0 || cx >= cellW || cy < 0 || cy >= height) return;
    grid[cy * cellW + cx] = colorSlot;
  };

  let penX = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const adv = getGlyphAdvance(ch);

    if (ch !== ' ') {
      const authentic = WOZZLE_FONT_2X2[ch];
      if (authentic) {
        // 4 quadrants: TL (0..7), TR (8..15), BL (16..23), BR (24..31)
        const offsetX = adv < 16 ? -2 : 0;
        const baseCellX = Math.floor((penX + offsetX) / 2);
        for (let q = 0; q < 4; q++) {
          const qcx = (q & 1) * 4;
          const qy = (q >> 1) * 8;
          const qBase = q * 8;
          for (let y = 0; y < 8; y++) {
            const byte = authentic[qBase + y];
            if (byte === 0) continue;
            for (let x = 0; x < 4; x++) {
              const bits = (byte >> (6 - x * 2)) & 3;
              if (bits === 0) continue;
              setCell(baseCellX + qcx + x, qy + y, bits);
            }
          }
        }
      } else {
        const extra = EXTRA_GLYPHS_ROWS[ch];
        if (extra) {
          const baseCellX = Math.floor(penX / 2);
          for (let y = 0; y < 16; y++) {
            const row = extra[y];
            for (let x = 0; x < 8; x++) {
              const bits = row.charCodeAt(x) - 48;
              if (bits <= 0) continue;
              setCell(baseCellX + x, y, bits);
            }
          }
        }
      }
    }

    penX += adv;
  }

  // Two Scale2x/EPX passes smooth diagonal staircases on both silhouette and 3D bevel
  // while keeping horizontal & vertical strokes slim and crisp (zero bloating!)
  const g2 = scale2xPass(grid, cellW, height);
  const g4 = scale2xPass(g2, cellW * 2, height * 2);
  const g4W = cellW * 4;
  const g4H = height * 4; // 64px high-res smooth-curve source

  // Output at exact 2:1 cell aspect (4x logical resolution) for crisp browser supersampled AA
  const outW = g4W * 2;
  const outH = g4H;
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { url: '', width: totalW, height };

  const img = ctx.createImageData(outW, outH);
  const data = img.data;
  const palRgb = PALETTES[palette].map(hexToRgb);

  for (let y = 0; y < g4H; y++) {
    const srcRow = y * g4W;
    const dstRow = y * outW;
    for (let x = 0; x < g4W; x++) {
      const bits = g4[srcRow + x];
      if (bits === 0) continue;
      // A quarter native cell of shaded edge reduces apparent stroke weight;
      // retain the authentic glyph silhouette rather than widening/eroding it.
      const edge = bits > 1 && (
        x === 0 || x === g4W - 1 || y === 0 || y === g4H - 1 ||
        g4[srcRow + x - 1] === 0 || g4[srcRow + x + 1] === 0 ||
        g4[srcRow + x - g4W] === 0 || g4[srcRow + x + g4W] === 0
      );
      const [cr, cg, cb] = palRgb[edge ? 0 : bits - 1];
      const off = (dstRow + x * 2) * 4;
      data[off] = cr;
      data[off + 1] = cg;
      data[off + 2] = cb;
      data[off + 3] = 255;
      data[off + 4] = cr;
      data[off + 5] = cg;
      data[off + 6] = cb;
      data[off + 7] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  const result: RenderedBitmapText = {
    url: canvas.toDataURL('image/png'),
    width: cellW * 2,
    height,
  };

  if (textRenderCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = textRenderCache.keys().next().value;
    if (firstKey !== undefined) textRenderCache.delete(firstKey);
  }
  textRenderCache.set(key, result);
  return result;
}

// Canvas padding around the 296x56 WOZZLE logo when rendering the 8 animated intro sparkle sprites
// Sprites span logoX [5..301] and logoY [-11..50], so padLeft=8, padRight=8, padTop=12, padBottom=4 => 312x72
const SPARKLE_LOGO_PAD_X = 8;
const SPARKLE_LOGO_PAD_TOP = 12;
const SPARKLE_LOGO_WIDTH = WOZZLE_LOGO_WIDTH + SPARKLE_LOGO_PAD_X * 2; // 312
const SPARKLE_LOGO_HEIGHT = WOZZLE_LOGO_HEIGHT + SPARKLE_LOGO_PAD_TOP + 4; // 72
// Exact C64 PAL intro cadence ($5B96): advance sprite pointer every 3 PAL frames (3 / 50s = 60ms)
const SPARKLE_FRAME_MS = 60;

export function WozzleIntroLogo({
  className = '',
  alt = 'WOZZLE',
  sparkles = false,
}: {
  className?: string;
  alt?: string;
  sparkles?: boolean;
}) {
  const url = useMemo(() => (sparkles ? '' : getWozzleLogoDataUrl()), [sparkles]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!sparkles) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const logoCanvas = getWozzleLogoCanvas();
    const spriteFrames = getIntroSparkleSpriteCanvases();
    if (!ctx || !logoCanvas || spriteFrames.length === 0) return;

    ctx.imageSmoothingEnabled = false;
    let rafId = 0;
    let lastTick = -1;
    const startTime = performance.now();

    const draw = (now: number) => {
      const tick = Math.floor((now - startTime) / SPARKLE_FRAME_MS);
      if (tick !== lastTick) {
        lastTick = tick;
        ctx.clearRect(0, 0, SPARKLE_LOGO_WIDTH, SPARKLE_LOGO_HEIGHT);
        ctx.drawImage(logoCanvas, SPARKLE_LOGO_PAD_X, SPARKLE_LOGO_PAD_TOP);
        for (let i = 0; i < WOZZLE_INTRO_SPARKLES.length; i++) {
          const sp = WOZZLE_INTRO_SPARKLES[i];
          const frameIdx = (sp.initialFrame + tick) & 15;
          ctx.drawImage(
            spriteFrames[frameIdx],
            SPARKLE_LOGO_PAD_X + sp.logoX,
            SPARKLE_LOGO_PAD_TOP + sp.logoY,
          );
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [sparkles]);

  if (sparkles) {
    return (
      <canvas
        ref={canvasRef}
        width={SPARKLE_LOGO_WIDTH}
        height={SPARKLE_LOGO_HEIGHT}
        role="img"
        aria-label={alt}
        style={{ imageRendering: 'pixelated' }}
        className={className}
      />
    );
  }

  if (!url) return null;
  return (
    <img
      src={url}
      alt={alt}
      width={WOZZLE_LOGO_WIDTH}
      height={WOZZLE_LOGO_HEIGHT}
      draggable={false}
      style={{ imageRendering: 'pixelated' }}
      className={className}
    />
  );
}

// Global +30% scale boost applied to all original C64 bitmap text labels
const C64_FONT_EXTRA_SCALE = 1.3;

export function C64BitmapText({
  text,
  height = 12,
  palette = 'blue',
  className = '',
}: {
  text: string;
  height?: number;
  palette?: C64FontPalette;
  className?: string;
}) {
  const rendered = useMemo(() => renderBitmapText(text, palette), [text, palette]);
  if (!rendered.url) return null;

  const effectiveHeight = Math.max(10, Math.round(height * C64_FONT_EXTRA_SCALE));
  const displayWidth = Math.max(
    1,
    Math.round((rendered.width / rendered.height) * effectiveHeight),
  );

  return (
    <img
      src={rendered.url}
      alt={text}
      draggable={false}
      style={{
        height: 'auto',
        maxHeight: `${effectiveHeight}px`,
        width: `${displayWidth}px`,
        maxWidth: '100%',
        aspectRatio: `${rendered.width} / ${rendered.height}`,
        imageRendering: 'auto',
      }}
      className={`inline-block shrink-0 align-middle ${className}`}
    />
  );
}
