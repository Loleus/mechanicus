import Phaser from 'phaser';
import { inflateSync } from 'fflate';
import {
  C64_PALETTE,
  CURSOR_SPRITE_FRAMES,
  ORIGINAL_TILESETS,
  THEME_PALETTES,
} from '../data/originalTilesets';
import { ORIGINAL_SCREEN_GFX_B64 } from '../data/originalScreenGfx';
import { ensureHdIndustrialTextures } from './hdIndustrialTextures';

export function c64TileKey(theme: number, mask: number): string {
  return `tile_c64_${theme & 7}_${mask & 15}`;
}

export function hdTileKey(theme: number, mask: number): string {
  return `tile_hd_${theme & 7}_${mask & 15}`;
}

export function cursorFrameKey(frame: number): string {
  return `cursor_c64_${frame & 15}`;
}

export function c64ScreenKey(theme: number): string {
  return `c64_screen_${theme & 7}`;
}

export function c64BoardFrameKey(theme: number): string {
  return `c64_board_frame_${theme & 7}`;
}

export function c64HudPanelKey(theme: number): string {
  return `c64_hud_panel_${theme & 7}`;
}

export function c64DigitKey(theme: number, digit: number): string {
  return `c64_digit_${theme & 7}_${digit}`;
}

export function c64TimeSegKey(theme: number, fill: number): string {
  return `c64_time_${theme & 7}_${Math.max(0, Math.min(8, fill))}`;
}

function hexToRgba(hex: string): [number, number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

function decodeOriginalScreenGfx(): {
  screen: Uint8Array;
  charsetTop: Uint8Array;
  charsetBot: Uint8Array;
} {
  const binStr = window.atob(ORIGINAL_SCREEN_GFX_B64);
  const comp = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    comp[i] = binStr.charCodeAt(i);
  }
  const raw = inflateSync(comp);
  return {
    screen: raw.subarray(0, 1000),
    charsetTop: raw.subarray(1000, 1000 + 2048),
    charsetBot: raw.subarray(1000 + 2048, 1000 + 4096),
  };
}

function drawMulticolorChar(
  data: Uint8ClampedArray,
  texW: number,
  destX: number,
  destY: number,
  charset: Uint8Array,
  ch: number,
  colors: Array<[number, number, number, number]>,
): void {
  const base = (ch & 0xff) * 8;
  for (let py = 0; py < 8; py++) {
    const b = charset[base + py];
    for (let px2 = 0; px2 < 4; px2++) {
      const ci = (b >> (6 - px2 * 2)) & 3;
      const [r, g, bl, a] = colors[ci];
      for (let dx = 0; dx < 2; dx++) {
        const idx = ((destY + py) * texW + (destX + px2 * 2 + dx)) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = bl;
        data[idx + 3] = a;
      }
    }
  }
}

/**
 * Generates all 6 original C64 multicolor tilesets ($5900-$5BFF),
 * 6 matching HD vector tilesets, all 16 frames of the original animated cursor sprite ($3C00-$3FFF),
 * AND the 100% authentic C64 WOZZLE screen graphics ($3800-$3BE7 + $2000-$2FFF charsets:
 * ornate 3D blue-violet board frames, ROUND+/SCORE/LIVES/TIME HUD panel, HIRES digits & 3D timer tube).
 */
export function generateWozzleTextures(scene: Phaser.Scene): void {
  if (scene.textures.exists(c64TileKey(0, 1))) return;

  const { screen, charsetTop, charsetBot } = decodeOriginalScreenGfx();

  // 1. Original C64 Multicolor 16x16 tiles (rendered crisp at 32x32 = 2x integer pixel scale)
  for (let theme = 0; theme < ORIGINAL_TILESETS.length; theme++) {
    const pal = THEME_PALETTES[theme];
    const tileColors: Array<[number, number, number, number]> = [
      [0, 0, 0, 0], // 00 = transparent
      hexToRgba(C64_PALETTE[pal.d022]), // 01 = $d022 (shadow)
      hexToRgba(C64_PALETTE[pal.d023]), // 10 = $d023 (midtone body)
      hexToRgba(C64_PALETTE[pal.colorRam]), // 11 = color RAM (highlight)
    ];
    const screenColors: Array<[number, number, number, number]> = [
      [0, 0, 0, 255], // 00 = $d021 black background
      hexToRgba(C64_PALETTE[pal.d022]),
      hexToRgba(C64_PALETTE[pal.d023]),
      hexToRgba(C64_PALETTE[pal.colorRam]),
    ];

    for (let mask = 0; mask < 16; mask++) {
      const bytes = ORIGINAL_TILESETS[theme][mask];
      const key = c64TileKey(theme, mask);
      const tex = scene.textures.createCanvas(key, 32, 32);
      if (!tex) continue;
      const ctx = tex.getContext();
      const img = ctx.createImageData(32, 32);
      const data = img.data;

      const quadrants: Array<[number, number, number]> = [
        [0, 0, 0],
        [8, 16, 0],
        [16, 0, 16],
        [24, 16, 16],
      ];

      for (const [offset, ox, oy] of quadrants) {
        for (let row = 0; row < 8; row++) {
          const b = bytes[offset + row];
          for (let px = 0; px < 4; px++) {
            const ci = (b >> (6 - px * 2)) & 3;
            const [r, g, bl, a] = tileColors[ci];
            if (a === 0) continue;
            const startX = ox + px * 4;
            const startY = oy + row * 2;
            for (let dy = 0; dy < 2; dy++) {
              for (let dx = 0; dx < 4; dx++) {
                const idx = ((startY + dy) * 32 + (startX + dx)) * 4;
                data[idx] = r;
                data[idx + 1] = g;
                data[idx + 2] = bl;
                data[idx + 3] = a;
              }
            }
          }
        }
      }

      ctx.putImageData(img, 0, 0);
      tex.refresh();
    }

    // 1b. Authentic full 320x200 C64 playfield + HUD screen texture
    const fullTex = scene.textures.createCanvas(c64ScreenKey(theme), 320, 200);
    if (fullTex) {
      const ctx = fullTex.getContext();
      const img = ctx.createImageData(320, 200);
      for (let row = 0; row < 25; row++) {
        const cs = row < 20 ? charsetTop : charsetBot;
        for (let col = 0; col < 40; col++) {
          const ch = screen[row * 40 + col];
          drawMulticolorChar(img.data, 320, col * 8, row * 8, cs, ch, screenColors);
        }
      }
      ctx.putImageData(img, 0, 0);
      fullTex.refresh();
    }

    // 1c. Authentic 160x160 single-board 3D frame (20x20 chars) for mobile Portrait layout
    // Uses columns 0..17 of the left frame + columns 38..39 for a perfectly symmetrical right border!
    const singleTex = scene.textures.createCanvas(c64BoardFrameKey(theme), 160, 160);
    if (singleTex) {
      const ctx = singleTex.getContext();
      const img = ctx.createImageData(160, 160);
      for (let row = 0; row < 20; row++) {
        for (let col = 0; col < 20; col++) {
          const srcCol = col < 18 ? col : col + 20; // cols 0..17 + cols 38..39
          const ch = screen[row * 40 + srcCol];
          drawMulticolorChar(img.data, 160, col * 8, row * 8, charsetTop, ch, screenColors);
        }
      }
      ctx.putImageData(img, 0, 0);
      singleTex.refresh();
    }

    // 1d. Authentic 320x40 HUD panel (rows 20..24: ROUND+ / SCORE / LIVES / TIME) for Portrait layout
    const hudTex = scene.textures.createCanvas(c64HudPanelKey(theme), 320, 40);
    if (hudTex) {
      const ctx = hudTex.getContext();
      const img = ctx.createImageData(320, 40);
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 40; col++) {
          const ch = screen[(row + 20) * 40 + col];
          drawMulticolorChar(img.data, 320, col * 8, row * 8, charsetBot, ch, screenColors);
        }
      }
      ctx.putImageData(img, 0, 0);
      hudTex.refresh();
    }

    // 1e. Authentic HIRES 8x8 HUD digits '0'-'9' ($30-$39 in $2800) + '-' for INF
    const [dr, dg, db] = hexToRgba(C64_PALETTE[pal.colorRam]);
    for (let d = 0; d <= 9; d++) {
      const dTex = scene.textures.createCanvas(c64DigitKey(theme, d), 8, 8);
      if (!dTex) continue;
      const ctx = dTex.getContext();
      const img = ctx.createImageData(8, 8);
      const base = (0x30 + d) * 8;
      for (let py = 0; py < 8; py++) {
        const b = charsetBot[base + py];
        for (let px = 0; px < 8; px++) {
          const on = ((b >> (7 - px)) & 1) !== 0;
          const idx = (py * 8 + px) * 4;
          img.data[idx] = on ? dr : 0;
          img.data[idx + 1] = on ? dg : 0;
          img.data[idx + 2] = on ? db : 0;
          img.data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      dTex.refresh();
    }

    // 1f. Authentic 3D cylindrical timer bar segments ($70-$78 in $2800, 8x8 multicolor)
    for (let fill = 0; fill <= 8; fill++) {
      const tTex = scene.textures.createCanvas(c64TimeSegKey(theme, fill), 8, 8);
      if (!tTex) continue;
      const ctx = tTex.getContext();
      const img = ctx.createImageData(8, 8);
      drawMulticolorChar(img.data, 8, 0, 0, charsetBot, 0x70 | fill, screenColors);
      ctx.putImageData(img, 0, 0);
      tTex.refresh();
    }
  }

  // 2. HD Industrial tileset & console panels (theme 0 pre-warmed; themes 1..5 generated lazily on demand)
  ensureHdIndustrialTextures(scene, 0);

  // 3. Original 16-frame animated C64 multicolor cursor sprite ($3C00-$3FFF)
  const sprColors: Array<[number, number, number, number]> = [
    [0, 0, 0, 0],
    hexToRgba(C64_PALETTE[4]),
    hexToRgba(C64_PALETTE[7]),
    hexToRgba(C64_PALETTE[2]),
  ];

  for (let f = 0; f < CURSOR_SPRITE_FRAMES.length; f++) {
    const bytes = CURSOR_SPRITE_FRAMES[f];
    const key = cursorFrameKey(f);
    const tex = scene.textures.createCanvas(key, 48, 42);
    if (!tex) continue;
    const ctx = tex.getContext();
    const img = ctx.createImageData(48, 42);
    const data = img.data;

    for (let row = 0; row < 21; row++) {
      for (let col = 0; col < 3; col++) {
        const b = bytes[row * 3 + col];
        for (let px = 0; px < 4; px++) {
          const ci = (b >> (6 - px * 2)) & 3;
          const [r, g, bl, a] = sprColors[ci];
          if (a === 0) continue;
          const sx = (col * 4 + px) * 4;
          const sy = row * 2;
          for (let dy = 0; dy < 2; dy++) {
            for (let dx = 0; dx < 4; dx++) {
              const idx = ((sy + dy) * 48 + (sx + dx)) * 4;
              data[idx] = r;
              data[idx + 1] = g;
              data[idx + 2] = bl;
              data[idx + 3] = a;
            }
          }
        }
      }
    }

    ctx.putImageData(img, 0, 0);
    tex.refresh();
  }
}
