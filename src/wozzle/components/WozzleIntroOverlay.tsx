import { useEffect, useRef } from 'react';
import {
  WOZZLE_FONT_2X2,
  WOZZLE_INTRO_SCRIPT,
  WOZZLE_INTRO_SPARKLES,
} from '../data/originalIntroGfx';
import { WozzleCrtOverlay } from '../graphics/crtShader';
import { sidAudio } from '../audio/sidAudio';
import type { WozzleSettings } from '../logic/wozzleEngine';
import {
  getIntroSparkleSpriteCanvases,
  getWozzleLogoCanvas,
} from './C64BitmapText';

interface WozzleIntroOverlayProps {
  settings: WozzleSettings;
  onClose: () => void;
}

// Native C64 320x200 screen layout matching original WOZZLE_intro ($5800-$5D67)
const SCREEN_W = 320;
const SCREEN_H = 200;
// Top zone: rows 0..10 (88px) — WOZZLE logo sits at col 1 (x=8), row 3 (y=24)
const LOGO_X = 8;
const LOGO_Y = 24;
// Raster split black bar ($5A0D-$5A23): y=88..95
// Bottom vertical scroller zone: rows 12..24 (y=96..200, 104px tall)
const SCROLLER_TOP_Y = 96;
const SCROLLER_H = SCREEN_H - SCROLLER_TOP_Y; // 104px
// Exact PAL 50 Hz frame interval (20ms/frame)
const PAL_FRAME_MS = 20;
// Original IRQ ($5A18) 2x2 scroller palette: $D022=$06 (Blue), $D023=$0E (Light Blue), highlight
export const C64_SCREEN_TEXT_COLORS: readonly [string, string, string] = [
  '#2e2c9b', // 01 ($D022 = 6 Blue)
  '#706deb', // 10 ($D023 = 14 Light Blue)
  '#8e3c97', // 11 (ColorRAM $0C: multicolor foreground $04, Purple)
];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const SCROLLER_RGB = C64_SCREEN_TEXT_COLORS.map(hexToRgb);

/** Render a single 20-character 2x2 C64 multicolor text row (320x16 native px) onto a cached canvas. */
export function renderIntroRowCanvas(text: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SCREEN_W;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(SCREEN_W, 16);
  const data = img.data;
  const padded = text.toUpperCase().padEnd(20, ' ').slice(0, 20);

  for (let i = 0; i < 20; i++) {
    const ch = padded[i];
    if (ch === ' ') continue;
    const glyph = WOZZLE_FONT_2X2[ch];
    if (!glyph) continue;
    const charX = i * 16;

    // 4 quadrants: TL (0..7), TR (8..15), BL (16..23), BR (24..31)
    for (let q = 0; q < 4; q++) {
      const qx = q === 1 || q === 3 ? 8 : 0;
      const qy = q >= 2 ? 8 : 0;
      const base = q * 8;
      for (let y = 0; y < 8; y++) {
        const byte = glyph[base + y];
        if (byte === 0) continue;
        for (let p = 0; p < 4; p++) {
          const bits = (byte >> (6 - p * 2)) & 3;
          if (bits === 0) continue;
          const [cr, cg, cb] = SCROLLER_RGB[bits - 1];
          const py = qy + y;
          const px0 = charX + qx + p * 2;
          for (let dx = 0; dx < 2; dx++) {
            const idx = (py * SCREEN_W + px0 + dx) * 4;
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
  return canvas;
}

interface ScrollerRow {
  canvas: HTMLCanvasElement | null;
  y: number; // relative to SCREEN_H (starts entering at y = SCREEN_H)
}

export function WozzleIntroOverlay({ settings, onClose }: WozzleIntroOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenRef = useRef<HTMLDivElement | null>(null);
  const crtRef = useRef<WozzleCrtOverlay | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = screenRef.current;
    if (!canvas || !host) return;
    const crt = new WozzleCrtOverlay(host, canvas, {
      enabled: settings.crtEnabled,
      antialiasing: settings.crtAntialiasing,
      colorMode: settings.crtColorMode,
      rasterWidth: settings.crtRasterWidth,
      intensity: settings.crtIntensity,
      c64PixelSize: canvas.getBoundingClientRect().height / SCREEN_H,
      c64OriginY: 0,
    });
    crtRef.current = crt;
    const resize = new ResizeObserver(() => crt.updateParams({
      c64PixelSize: canvas.getBoundingClientRect().height / SCREEN_H,
      c64OriginY: 0,
    }));
    resize.observe(canvas);
    crt.render();
    return () => {
      resize.disconnect();
      crt.destroy();
      crtRef.current = null;
    };
  }, [settings.crtEnabled, settings.crtRasterWidth, settings.crtIntensity, settings.crtColorMode, settings.crtAntialiasing]);

  // Ensure authentic intro music (subtune #2 'title', $5820: LDA #$02 / JSR $9800) plays when audio is enabled
  useEffect(() => {
    if (settings.soundEnabled && settings.musicEnabled) {
      sidAudio.playMusic('title');
    }
  }, [settings.soundEnabled, settings.musicEnabled]);

  // Allow skipping at any time via Space, Enter, or Escape (original $5970 checks joystick/keyboard)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        sidAudio.sfxUiClick();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // Authentic 50 Hz PAL C64 intro state machine ($5800-$5D67)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const logoCanvas = getWozzleLogoCanvas();
    const spriteFrames = getIntroSparkleSpriteCanvases();
    if (!ctx || !logoCanvas || spriteFrames.length === 0) return;

    ctx.imageSmoothingEnabled = false;

    // Pre-render all unique text lines from the original script
    const rowCache = new Map<string, HTMLCanvasElement>();
    for (const cmd of WOZZLE_INTRO_SCRIPT) {
      if (cmd.type === 'text' && !rowCache.has(cmd.text)) {
        rowCache.set(cmd.text, renderIntroRowCanvas(cmd.text));
      }
    }

    let scriptIdx = 0;
    let pauseFrames = 0;
    let scrollSubPx = 0; // 0..15 pixels scrolled since last script row spawn
    let sparklesEnabled = false;
    let sparkleTick = 0;
    let palFrameCount = 0;
    let finished = false;
    const activeRows: ScrollerRow[] = [];

    const consumeNextRow = () => {
      while (scriptIdx < WOZZLE_INTRO_SCRIPT.length) {
        const cmd = WOZZLE_INTRO_SCRIPT[scriptIdx++];
        if (cmd.type === 'enable_sparkles') {
          sparklesEnabled = true;
          return;
        }
        if (cmd.type === 'pause') {
          pauseFrames = cmd.frames;
          return;
        }
        if (cmd.type === 'blank') {
          activeRows.push({ canvas: null, y: SCREEN_H });
          return;
        }
        if (cmd.type === 'text') {
          activeRows.push({
            canvas: rowCache.get(cmd.text) ?? null,
            y: SCREEN_H,
          });
          return;
        }
      }
      finished = true;
    };

    const stepPalFrame = () => {
      palFrameCount++;
      // Sprite animation advances every 3 PAL frames ($5B96)
      if (palFrameCount % 3 === 0) {
        sparkleTick = (sparkleTick + 1) & 15;
      }

      if (finished) return;

      if (pauseFrames > 0) {
        pauseFrames--;
        return;
      }

      // Advance vertical scroll by 1 native C64 pixel per PAL frame (50 px/sec)
      for (let i = 0; i < activeRows.length; i++) {
        activeRows[i].y -= 1;
      }
      // Drop rows that scrolled completely past the raster split
      while (activeRows.length > 0 && activeRows[0].y + 16 <= SCROLLER_TOP_Y) {
        activeRows.shift();
      }

      scrollSubPx++;
      if (scrollSubPx >= 16) {
        scrollSubPx = 0;
        consumeNextRow();
      }
    };

    const renderScreen = () => {
      // Pure C64 black screen ($D020=$00, $D021=$00)
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

      // Original $02 cue reveals the logo AND starts the sparkle sprites.
      // Before this cue only the opening text is visible on black.
      if (sparklesEnabled) {
        ctx.drawImage(logoCanvas, LOGO_X, LOGO_Y);
        for (let i = 0; i < WOZZLE_INTRO_SPARKLES.length; i++) {
          const sp = WOZZLE_INTRO_SPARKLES[i];
          const frameIdx = (sp.initialFrame + sparkleTick) & 15;
          ctx.drawImage(spriteFrames[frameIdx], sp.screenX, sp.screenY);
        }
      }

      // 3. Bottom zone (rows 12..24, clipped cleanly below the raster split at y=96)
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, SCROLLER_TOP_Y, SCREEN_W, SCROLLER_H);
      ctx.clip();

      for (let i = 0; i < activeRows.length; i++) {
        const row = activeRows[i];
        if (row.canvas) {
          ctx.drawImage(row.canvas, 0, row.y);
        }
      }
      ctx.restore();
    };

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;

    const loop = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastTime));
      lastTime = now;
      accumulator += dt;

      while (accumulator >= PAL_FRAME_MS) {
        stepPalFrame();
        accumulator -= PAL_FRAME_MS;
      }

      renderScreen();
      crtRef.current?.render();

      if (finished) {
        onCloseRef.current();
        return;
      }

      rafId = window.requestAnimationFrame(loop);
    };

    renderScreen();
    crtRef.current?.render();
    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      onClick={() => {
        sidAudio.sfxUiClick();
        onClose();
      }}
      className="fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center bg-transparent select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Original 1992 C64 Wozzle Intro"
    >
      <div
        ref={screenRef}
        className="relative overflow-hidden bg-black"
        style={{ width: 'min(100vw, 160dvh)', aspectRatio: '8 / 5' }}
      >
        <canvas
          ref={canvasRef}
          width={SCREEN_W}
          height={SCREEN_H}
          style={{
            imageRendering: 'pixelated',
            aspectRatio: '8 / 5',
          }}
          className="block h-full w-full bg-black"
        />

      </div>
    </div>
  );
}
