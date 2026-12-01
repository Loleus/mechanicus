// UI text drawn with the ORIGINAL Mechanicus menu charset ($ca00-$cbff, reverse video), 8x8 glyphs,
// with a one-pixel drop shadow. Rendered once per (text, size, palette) to a canvas.

import { useEffect, useMemo, useRef } from 'react';
import { MECHANICUS_FONT_BASE64 } from '../data/mechanicusBinary';

export type C64FontPalette = 'yellow' | 'cyan' | 'white' | 'muted' | 'green' | 'red' | 'blue';

/** [shadow, main] — colours taken from the C64 palette used by the original menu. */
const PALETTES: Record<C64FontPalette, readonly [string, string]> = {
  yellow: ['#3a2a00', '#edf171'],
  cyan: ['#123c3c', '#75cec8'],
  white: ['#262b36', '#c8ccd6'],
  muted: ['#151820', '#6c7488'],
  green: ['#0f3016', '#a9ff9f'],
  red: ['#3a1012', '#ff8a8a'],
  blue: ['#141244', '#8f8cff'],
};

let fontBytes: Uint8Array | null = null;
function font(): Uint8Array {
  if (!fontBytes) {
    const bin = atob(MECHANICUS_FONT_BASE64);
    fontBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) fontBytes[i] = bin.charCodeAt(i);
  }
  return fontBytes;
}

/** ASCII → C64 screen code (upper case set, 0..63). */
export function toScreenCode(ch: string): number {
  const c = ch.toUpperCase().charCodeAt(0);
  if (c === 64) return 0; // @
  if (c >= 65 && c <= 90) return c - 64; // A-Z
  if (c >= 32 && c <= 63) return c; // space, digits, punctuation
  if (ch === '[') return 27;
  if (ch === ']') return 29;
  return 32;
}

function drawText(canvas: HTMLCanvasElement, text: string, height: number, palette: C64FontPalette): void {
  const glyphs = font();
  const dpr = typeof window !== 'undefined' ? Math.min(3, window.devicePixelRatio || 1) : 1;
  // Integer device pixels per font pixel keep the glyphs crisp.
  const px = Math.max(1, Math.round((height / 8) * dpr));
  const chars = [...text];
  canvas.width = Math.max(1, (chars.length * 8 + 1) * px);
  canvas.height = 9 * px;
  canvas.style.height = `${(9 * px) / dpr}px`;
  canvas.style.width = `${canvas.width / dpr}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const [shadow, main] = PALETTES[palette];
  for (const [color, off] of [[shadow, px], [main, 0]] as const) {
    ctx.fillStyle = color;
    chars.forEach((ch, i) => {
      const base = toScreenCode(ch) * 8;
      for (let row = 0; row < 8; row++) {
        // The menu charset is stored in reverse video: ink is where the bit is CLEAR.
        const bits = ~glyphs[base + row] & 0xff;
        if (!bits) continue;
        for (let col = 0; col < 8; col++) {
          if (bits & (0x80 >> col)) ctx.fillRect((i * 8 + col) * px + off, row * px + off, px, px);
        }
      }
    });
  }
}

export function C64BitmapText({
  text,
  height = 12,
  palette = 'white',
  className = '',
}: {
  text: string;
  height?: number;
  palette?: C64FontPalette;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawText(ref.current, text, height, palette);
  }, [text, height, palette]);
  return (
    <canvas
      ref={ref}
      className={`block shrink-0 ${className}`}
      style={{ imageRendering: 'pixelated' }}
      role="img"
      aria-label={text}
    />
  );
}

/** "MECHANICUS" in the menu charset, used as the header logo. */
export function MechanicusLogo({ height = 12 }: { height?: number }) {
  const label = useMemo(() => 'MECHANICUS', []);
  return <C64BitmapText text={label} height={height} palette="cyan" />;
}
