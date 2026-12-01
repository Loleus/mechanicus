import Phaser from 'phaser';
import { DIR_DOWN, DIR_LEFT, DIR_RIGHT, DIR_UP } from '../logic/wozzleEngine';
import { hdTileKey } from './textureFactory';

export function hdScreenKey(theme: number): string {
  return `hd_ind_screen_${theme & 7}`;
}

export function hdBoardFrameKey(theme: number): string {
  return `hd_ind_board_frame_${theme & 7}`;
}

export function hdHudPanelKey(theme: number): string {
  return `hd_ind_hud_panel_${theme & 7}`;
}

interface IndustrialPalette {
  /** Base dark cast iron / shadow */
  ironDeep: string;
  /** Dark steel plate body */
  plateDark: string;
  /** Mid steel plate */
  plateMid: string;
  /** Bright steel bevel / brushed highlight */
  plateLight: string;
  /** Pipe shadow edge */
  pipeShadow: string;
  /** Pipe body dark */
  pipeDark: string;
  /** Pipe mid brushed metal */
  pipeMid: string;
  /** Pipe bright metallic specular */
  pipeSpec: string;
  /** Pipe peak glint */
  pipePeak: string;
  /** Rust / aged bronze / brass patina accent */
  rustDark: string;
  rustMid: string;
  rustLight: string;
  /** Valve wheel metallic tint */
  valveDark: string;
  valveMid: string;
  valveLight: string;
  /** Subtle ambient metal tint for HUD gauges */
  gaugeGlow: string;
}

/**
 * 6 cohesive industrial steel/iron/rust/brass palettes inspired by heavy weathered refinery pipework.
 * Theme 0 is the signature galvanized steel + dark cast iron + aged rust/brass look.
 */
export const INDUSTRIAL_PALETTES: readonly IndustrialPalette[] = [
  // 0: Galvanized Steel, Cast Iron & Aged Rust (signature reference look)
  {
    ironDeep: '#0d1014',
    plateDark: '#1b1f25',
    plateMid: '#2a3038',
    plateLight: '#49525e',
    pipeShadow: '#15191f',
    pipeDark: '#363f4a',
    pipeMid: '#687686',
    pipeSpec: '#b5c4d3',
    pipePeak: '#e2ebf3',
    rustDark: '#352216',
    rustMid: '#6b462a',
    rustLight: '#a67448',
    valveDark: '#3b2417',
    valveMid: '#7c4c2c',
    valveLight: '#c48f5a',
    gaugeGlow: '#9ec5d8',
  },
  // 1: Weathered Boiler Steel & Oxidized Copper
  {
    ironDeep: '#0e1013',
    plateDark: '#1c1f22',
    plateMid: '#2d3135',
    plateLight: '#4d5258',
    pipeShadow: '#18191c',
    pipeDark: '#3f4246',
    pipeMid: '#727579',
    pipeSpec: '#bcc0c5',
    pipePeak: '#e5e8ec',
    rustDark: '#3b2116',
    rustMid: '#7c4529',
    rustLight: '#bd754a',
    valveDark: '#233633',
    valveMid: '#456b64',
    valveLight: '#7db0a5',
    gaugeGlow: '#d4a66a',
  },
  // 2: Heavy Gunmetal & Deep Oxide Rust
  {
    ironDeep: '#0c0e11',
    plateDark: '#181b1f',
    plateMid: '#262b31',
    plateLight: '#434b54',
    pipeShadow: '#121519',
    pipeDark: '#313840',
    pipeMid: '#5f6a75',
    pipeSpec: '#a9b5c1',
    pipePeak: '#d9e2ea',
    rustDark: '#3d1d14',
    rustMid: '#7a3b24',
    rustLight: '#b3613c',
    valveDark: '#472118',
    valveMid: '#8a422b',
    valveLight: '#cf7c55',
    gaugeGlow: '#e09a5c',
  },
  // 3: Olive Factory Steel & Tarnished Brass
  {
    ironDeep: '#0d100e',
    plateDark: '#1b201c',
    plateMid: '#2b322c',
    plateLight: '#4b554c',
    pipeShadow: '#161b17',
    pipeDark: '#3b453d',
    pipeMid: '#6c7a6e',
    pipeSpec: '#b5c3b6',
    pipePeak: '#e1eae1',
    rustDark: '#382c16',
    rustMid: '#735b2a',
    rustLight: '#b89448',
    valveDark: '#3f3016',
    valveMid: '#82642a',
    valveLight: '#cca656',
    gaugeGlow: '#b9d68e',
  },
  // 4: Cold Refinery Zinc & Slate Iron
  {
    ironDeep: '#0b0e13',
    plateDark: '#171d26',
    plateMid: '#252f3d',
    plateLight: '#435368',
    pipeShadow: '#121821',
    pipeDark: '#324052',
    pipeMid: '#607690',
    pipeSpec: '#adbfd4',
    pipePeak: '#dfe9f5',
    rustDark: '#332419',
    rustMid: '#664830',
    rustLight: '#9e7450',
    valveDark: '#2f271e',
    valveMid: '#6b5842',
    valveLight: '#b09370',
    gaugeGlow: '#8bc4e8',
  },
  // 5: Foundry Dark Iron & Burnished Bronze
  {
    ironDeep: '#0e0d0c',
    plateDark: '#1d1b19',
    plateMid: '#2f2c29',
    plateLight: '#514b45',
    pipeShadow: '#181614',
    pipeDark: '#433e38',
    pipeMid: '#787066',
    pipeSpec: '#c2b9ad',
    pipePeak: '#ebe4da',
    rustDark: '#3c2514',
    rustMid: '#7b4d27',
    rustLight: '#bc8148',
    valveDark: '#422815',
    valveMid: '#88532a',
    valveLight: '#d19256',
    gaugeGlow: '#e5b968',
  },
];

/** Deterministic fast PRNG for consistent metal grain & patina without flicker */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Adds subtle brushed metal scratches & oil/rust speckles inside a region */
function drawMetalGrain(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
  pal: IndustrialPalette,
  density = 1,
): void {
  const rand = mulberry32(seed);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Subtle horizontal brushed streaks
  const streaks = Math.floor(((w * h) / 2200) * density);
  for (let i = 0; i < streaks; i++) {
    const sx = x + rand() * w;
    const sy = y + rand() * h;
    const len = 10 + rand() * 48;
    const bright = rand() > 0.52;
    ctx.strokeStyle = bright ? 'rgba(210, 224, 240, 0.045)' : 'rgba(0, 0, 0, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + len, sy);
    ctx.stroke();
  }

  // Subtle rust/oil weathering patches
  const patches = Math.floor(((w * h) / 14000) * density);
  for (let i = 0; i < patches; i++) {
    const px = x + rand() * w;
    const py = y + rand() * h;
    const r = 6 + rand() * 22;
    const g = ctx.createRadialGradient(px, py, 1, px, py, r);
    const isRust = rand() > 0.35;
    g.addColorStop(0, isRust ? `${pal.rustMid}28` : 'rgba(0, 0, 0, 0.16)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/** Draws a single 3D metallic rivet / hex bolt head */
function drawRivet(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  pal: IndustrialPalette,
): void {
  ctx.save();
  // Drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.beginPath();
  ctx.arc(cx + r * 0.28, cy + r * 0.32, r * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // Metallic dome
  const g = ctx.createRadialGradient(
    cx - r * 0.35,
    cy - r * 0.35,
    r * 0.1,
    cx,
    cy,
    r,
  );
  g.addColorStop(0, pal.pipePeak);
  g.addColorStop(0.35, pal.pipeMid);
  g.addColorStop(0.8, pal.pipeDark);
  g.addColorStop(1, pal.ironDeep);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Subtle slot / bolt edge
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = Math.max(0.75, r * 0.22);
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.5, cy - r * 0.15);
  ctx.lineTo(cx + r * 0.5, cy + r * 0.15);
  ctx.stroke();
  ctx.restore();
}

/** Draws a beveled steel armor plate with corner rivets & weathering */
function drawSteelPlate(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  pal: IndustrialPalette,
  seed: number,
  rivetRadius = 3.2,
  rivetInset = 10,
): void {
  ctx.save();
  const bg = ctx.createLinearGradient(x, y, x, y + h);
  bg.addColorStop(0, pal.plateMid);
  bg.addColorStop(0.5, pal.plateDark);
  bg.addColorStop(1, pal.ironDeep);
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  drawMetalGrain(ctx, x, y, w, h, seed, pal, 0.9);

  // Outer bevel highlight (top/left) & deep shadow (bottom/right)
  ctx.strokeStyle = 'rgba(205, 220, 236, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 1, y + h - 1);
  ctx.lineTo(x + 1, y + 1);
  ctx.lineTo(x + w - 1, y + 1);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + w - 1, y + 1);
  ctx.lineTo(x + w - 1, y + h - 1);
  ctx.lineTo(x + 1, y + h - 1);
  ctx.stroke();

  // Seam border
  ctx.strokeStyle = pal.ironDeep;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  if (rivetRadius > 0 && w > rivetInset * 3 && h > rivetInset * 3) {
    drawRivet(ctx, x + rivetInset, y + rivetInset, rivetRadius, pal);
    drawRivet(ctx, x + w - rivetInset, y + rivetInset, rivetRadius, pal);
    drawRivet(ctx, x + rivetInset, y + h - rivetInset, rivetRadius, pal);
    drawRivet(ctx, x + w - rivetInset, y + h - rivetInset, rivetRadius, pal);
  }
  ctx.restore();
}

/** Draws a cylindrical metallic industrial pipe segment (horizontal or vertical) */
function drawCylindricalPipe(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  radius: number,
  pal: IndustrialPalette,
  withShadow = true,
): void {
  const horiz = Math.abs(y2 - y1) < Math.abs(x2 - x1);
  ctx.save();
  if (horiz) {
    const left = Math.min(x1, x2);
    const width = Math.abs(x2 - x1);
    const cy = (y1 + y2) / 2;

    if (withShadow) {
      ctx.fillStyle = 'rgba(0,0,0,0.58)';
      ctx.fillRect(left, cy - radius + 5, width, radius * 2 + 2);
    }

    const g = ctx.createLinearGradient(0, cy - radius, 0, cy + radius);
    g.addColorStop(0.0, pal.pipeShadow);
    g.addColorStop(0.14, pal.pipeDark);
    g.addColorStop(0.32, pal.pipeSpec);
    g.addColorStop(0.42, pal.pipePeak);
    g.addColorStop(0.58, pal.pipeMid);
    g.addColorStop(0.84, pal.pipeDark);
    g.addColorStop(1.0, pal.pipeShadow);
    ctx.fillStyle = g;
    ctx.fillRect(left, cy - radius, width, radius * 2);

    // Subtle rust underside bounce
    const rust = ctx.createLinearGradient(0, cy + radius * 0.4, 0, cy + radius);
    rust.addColorStop(0, 'rgba(0,0,0,0)');
    rust.addColorStop(1, `${pal.rustMid}55`);
    ctx.fillStyle = rust;
    ctx.fillRect(left, cy + radius * 0.4, width, radius * 0.6);
  } else {
    const top = Math.min(y1, y2);
    const height = Math.abs(y2 - y1);
    const cx = (x1 + x2) / 2;

    if (withShadow) {
      ctx.fillStyle = 'rgba(0,0,0,0.58)';
      ctx.fillRect(cx - radius + 5, top, radius * 2 + 2, height);
    }

    const g = ctx.createLinearGradient(cx - radius, 0, cx + radius, 0);
    g.addColorStop(0.0, pal.pipeShadow);
    g.addColorStop(0.14, pal.pipeDark);
    g.addColorStop(0.32, pal.pipeSpec);
    g.addColorStop(0.42, pal.pipePeak);
    g.addColorStop(0.58, pal.pipeMid);
    g.addColorStop(0.84, pal.pipeDark);
    g.addColorStop(1.0, pal.pipeShadow);
    ctx.fillStyle = g;
    ctx.fillRect(cx - radius, top, radius * 2, height);

    const rust = ctx.createLinearGradient(cx + radius * 0.4, 0, cx + radius, 0);
    rust.addColorStop(0, 'rgba(0,0,0,0)');
    rust.addColorStop(1, `${pal.rustMid}55`);
    ctx.fillStyle = rust;
    ctx.fillRect(cx + radius * 0.4, top, radius * 0.6, height);
  }
  ctx.restore();
}

/** Draws a bolted pipe flange / collar ring */
function drawPipeFlange(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pipeRadius: number,
  thickness: number,
  horizontalPipe: boolean,
  pal: IndustrialPalette,
  rusty = false,
): void {
  const halfSpan = pipeRadius + 4.5;
  ctx.save();
  if (horizontalPipe) {
    const x = cx - thickness / 2;
    const y = cy - halfSpan;
    const h = halfSpan * 2;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x + 2, y + 3, thickness, h);

    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, pal.ironDeep);
    g.addColorStop(0.18, rusty ? pal.rustDark : pal.pipeDark);
    g.addColorStop(0.38, rusty ? pal.rustLight : pal.pipeSpec);
    g.addColorStop(0.62, rusty ? pal.rustMid : pal.pipeMid);
    g.addColorStop(0.88, pal.pipeDark);
    g.addColorStop(1, pal.ironDeep);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, thickness, h);

    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x, y, thickness, h);

    // Flange bolts
    drawRivet(ctx, cx, y + 3.5, 2.0, pal);
    drawRivet(ctx, cx, y + h - 3.5, 2.0, pal);
  } else {
    const x = cx - halfSpan;
    const y = cy - thickness / 2;
    const w = halfSpan * 2;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x + 3, y + 2, w, thickness);

    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, pal.ironDeep);
    g.addColorStop(0.18, rusty ? pal.rustDark : pal.pipeDark);
    g.addColorStop(0.38, rusty ? pal.rustLight : pal.pipeSpec);
    g.addColorStop(0.62, rusty ? pal.rustMid : pal.pipeMid);
    g.addColorStop(0.88, pal.pipeDark);
    g.addColorStop(1, pal.ironDeep);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, thickness);

    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x, y, w, thickness);

    drawRivet(ctx, x + 3.5, cy, 2.0, pal);
    drawRivet(ctx, x + w - 3.5, cy, 2.0, pal);
  }
  ctx.restore();
}

/** Draws a classic industrial handwheel valve (spoked cast-iron / aged brass wheel) */
function drawValveWheel(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  spokes: number,
  pal: IndustrialPalette,
): void {
  ctx.save();
  // Drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.62)';
  ctx.beginPath();
  ctx.arc(cx + 2.5, cy + 3, radius * 1.05, 0, Math.PI * 2);
  ctx.fill();

  // Spokes
  for (let i = 0; i < spokes; i++) {
    const ang = (i * Math.PI * 2) / spokes + Math.PI / 6;
    const x2 = cx + Math.cos(ang) * (radius - 2);
    const y2 = cy + Math.sin(ang) * (radius - 2);
    ctx.strokeStyle = pal.ironDeep;
    ctx.lineWidth = Math.max(2.6, radius * 0.22);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = pal.valveMid;
    ctx.lineWidth = Math.max(1.5, radius * 0.13);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Outer rim
  const rimW = Math.max(2.6, radius * 0.24);
  ctx.strokeStyle = pal.ironDeep;
  ctx.lineWidth = rimW + 1.8;
  ctx.beginPath();
  ctx.arc(cx, cy, radius - rimW * 0.45, 0, Math.PI * 2);
  ctx.stroke();

  const rimGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  rimGrad.addColorStop(0, pal.valveLight);
  rimGrad.addColorStop(0.45, pal.valveMid);
  rimGrad.addColorStop(1, pal.valveDark);
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = rimW;
  ctx.beginPath();
  ctx.arc(cx, cy, radius - rimW * 0.45, 0, Math.PI * 2);
  ctx.stroke();

  // Specular rim arc (top-left)
  ctx.strokeStyle = 'rgba(255, 240, 215, 0.42)';
  ctx.lineWidth = Math.max(1, rimW * 0.35);
  ctx.beginPath();
  ctx.arc(cx, cy, radius - rimW * 0.55, Math.PI * 1.08, Math.PI * 1.55);
  ctx.stroke();

  // Center valve nut
  const nutR = Math.max(2.8, radius * 0.28);
  const nutG = ctx.createRadialGradient(
    cx - nutR * 0.3,
    cy - nutR * 0.3,
    0.5,
    cx,
    cy,
    nutR,
  );
  nutG.addColorStop(0, pal.pipePeak);
  nutG.addColorStop(0.5, pal.pipeMid);
  nutG.addColorStop(1, pal.ironDeep);
  ctx.fillStyle = nutG;
  ctx.beginPath();
  ctx.arc(cx, cy, nutR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Draws a small analog pressure gauge dial for industrial HUD panels */
function drawPressureGauge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  needleAngle: number,
  pal: IndustrialPalette,
): void {
  ctx.save();
  // Cast housing
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.beginPath();
  ctx.arc(cx + 2, cy + 2.5, r + 3, 0, Math.PI * 2);
  ctx.fill();

  const bezel = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  bezel.addColorStop(0, pal.pipeSpec);
  bezel.addColorStop(0.5, pal.pipeDark);
  bezel.addColorStop(1, pal.ironDeep);
  ctx.fillStyle = bezel;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Dark weathered dial face
  const face = ctx.createRadialGradient(cx, cy, 1, cx, cy, r);
  face.addColorStop(0, '#1e242a');
  face.addColorStop(1, '#0b0e12');
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
  ctx.fill();

  // Tick marks
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI * 0.78 + (i / 8) * Math.PI * 1.44;
    ctx.strokeStyle = i >= 7 ? '#b8543d' : pal.pipeSpec;
    ctx.lineWidth = i % 2 === 0 ? 1.4 : 0.9;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
    ctx.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
    ctx.stroke();
  }

  // Needle
  ctx.strokeStyle = '#d9884a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(needleAngle) * (r - 4.5), cy + Math.sin(needleAngle) * (r - 4.5));
  ctx.stroke();

  // Center cap + glass glint
  ctx.fillStyle = pal.pipeSpec;
  ctx.beginPath();
  ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(220, 238, 255, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 2.5, Math.PI * 1.05, Math.PI * 1.6);
  ctx.stroke();
  ctx.restore();
}

/** Draws the recessed bolted industrial steel deck inside an 8x8 board cavity */
function drawBoardDeck(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  size: number,
  pal: IndustrialPalette,
  seed: number,
): void {
  const cell = size / 8;
  ctx.save();
  // Deep base metal deck
  ctx.fillStyle = '#0e1115';
  ctx.fillRect(bx, by, size, size);

  const rand = mulberry32(seed);
  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      const cx = bx + gx * cell;
      const cy = by + gy * cell;
      const shade = ((gx + gy) & 1) === 0 ? '#14181e' : '#11151a';
      ctx.fillStyle = shade;
      ctx.fillRect(cx + 1, cy + 1, cell - 2, cell - 2);

      // Subtle bevel & seam on floor tile
      ctx.strokeStyle = 'rgba(180, 200, 220, 0.055)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + 1.5, cy + cell - 1.5);
      ctx.lineTo(cx + 1.5, cy + 1.5);
      ctx.lineTo(cx + cell - 1.5, cy + 1.5);
      ctx.stroke();

      // Tiny recessed corner deck rivets
      ctx.fillStyle = 'rgba(160, 178, 198, 0.14)';
      const ins = Math.max(4, cell * 0.11);
      ctx.fillRect(cx + ins, cy + ins, 2, 2);
      ctx.fillRect(cx + cell - ins - 2, cy + ins, 2, 2);
      ctx.fillRect(cx + ins, cy + cell - ins - 2, 2, 2);
      ctx.fillRect(cx + cell - ins - 2, cy + cell - ins - 2, 2, 2);

      // Occasional oil/rust stain on floor plate
      if (rand() > 0.72) {
        const rg = ctx.createRadialGradient(
          cx + cell * 0.5,
          cy + cell * 0.5,
          2,
          cx + cell * 0.5,
          cy + cell * 0.5,
          cell * 0.52,
        );
        rg.addColorStop(0, `${pal.rustDark}38`);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(cx, cy, cell, cell);
      }
    }
  }

  // Deep inner shadow cast by the raised steel frame around the board cavity
  const topSh = ctx.createLinearGradient(0, by, 0, by + 18);
  topSh.addColorStop(0, 'rgba(0,0,0,0.82)');
  topSh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topSh;
  ctx.fillRect(bx, by, size, 18);

  const leftSh = ctx.createLinearGradient(bx, 0, bx + 16, 0);
  leftSh.addColorStop(0, 'rgba(0,0,0,0.75)');
  leftSh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = leftSh;
  ctx.fillRect(bx, by, 16, size);

  // Heavy recessed iron lip around the cavity
  ctx.strokeStyle = pal.ironDeep;
  ctx.lineWidth = 4;
  ctx.strokeRect(bx - 2, by - 2, size + 4, size + 4);
  ctx.strokeStyle = 'rgba(205, 222, 238, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bx - 4, by - 4, size + 8, size + 8);
  ctx.restore();
}

/** Draws a stamped metallic nameplate / recessed gauge window */
function drawHudWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  pal: IndustrialPalette,
): void {
  ctx.save();
  // Outer bevel bezel
  ctx.fillStyle = pal.ironDeep;
  ctx.fillRect(x - 3, y - 3, w + 6, h + 6);

  // Dark glass interior
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#07090d');
  g.addColorStop(0.5, '#0e1319');
  g.addColorStop(1, '#141b22');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);

  // Inner top shadow + bottom steel lip catchlight
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

  ctx.strokeStyle = 'rgba(200, 220, 238, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x - 2, y + h + 2);
  ctx.lineTo(x + w + 2, y + h + 2);
  ctx.lineTo(x + w + 2, y - 2);
  ctx.stroke();

  // Subtle curved glass reflection bar across upper third
  ctx.fillStyle = 'rgba(200, 224, 245, 0.06)';
  ctx.fillRect(x + 2, y + 2, w - 4, Math.max(4, h * 0.34));
  ctx.restore();
}

/** Renders the industrial bottom HUD panel (1280x160 = 4x C64 320x40 HUD region) */
function drawIndustrialHudPanel(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  pal: IndustrialPalette,
  theme: number,
): void {
  const W = 1280;
  const H = 160;

  // Main riveted base plate
  drawSteelPlate(ctx, ox, oy, W, H, pal, 5000 + theme * 97, 4.2, 14);

  // Horizontal separation pipe between top playfield and bottom control panels
  drawCylindricalPipe(ctx, ox + 10, oy + 5, ox + W - 10, oy + 5, 5.5, pal, true);
  drawPipeFlange(ctx, ox + 64, oy + 5, 5.5, 9, true, pal, true);
  drawPipeFlange(ctx, ox + 416, oy + 5, 5.5, 9, true, pal, false);
  drawPipeFlange(ctx, ox + 864, oy + 5, 5.5, 9, true, pal, false);
  drawPipeFlange(ctx, ox + 1216, oy + 5, 5.5, 9, true, pal, true);

  // Three riveted bottom sub-panels (ROUND / SCORE / LIVES) matching C64 row 21 spacing
  // 1. Left panel: ROUND
  drawSteelPlate(ctx, ox + 28, oy + 16, 376, 68, pal, 5100 + theme * 31, 3.0, 9);
  drawPressureGauge(ctx, ox + 66, oy + 50, 17, -Math.PI * 0.72, pal);
  ctx.save();
  ctx.font = 'bold 18px "Courier New", monospace';
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillText('ROUND', ox + 99, oy + 57);
  ctx.fillStyle = pal.pipeSpec;
  ctx.fillText('ROUND', ox + 98, oy + 56);
  ctx.restore();
  drawHudWindow(ctx, ox + 206, oy + 28, 178, 44, pal);

  // 2. Center panel: SCORE
  drawSteelPlate(ctx, ox + 422, oy + 16, 436, 68, pal, 5200 + theme * 37, 3.0, 9);
  ctx.save();
  ctx.font = 'bold 18px "Courier New", monospace';
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillText('SCORE', ox + 455, oy + 57);
  ctx.fillStyle = pal.rustLight;
  ctx.fillText('SCORE', ox + 454, oy + 56);
  ctx.restore();
  drawHudWindow(ctx, ox + 558, oy + 28, 280, 44, pal);

  // 3. Right panel: LIVES
  drawSteelPlate(ctx, ox + 876, oy + 16, 376, 68, pal, 5300 + theme * 41, 3.0, 9);
  ctx.save();
  ctx.font = 'bold 18px "Courier New", monospace';
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillText('LIVES', ox + 905, oy + 57);
  ctx.fillStyle = pal.pipeSpec;
  ctx.fillText('LIVES', ox + 904, oy + 56);
  ctx.restore();
  drawHudWindow(ctx, ox + 1004, oy + 28, 174, 44, pal);
  drawValveWheel(ctx, ox + 1214, oy + 50, 18, 4, pal);

  // Connecting short pipes between the 3 sub-panels
  drawCylindricalPipe(ctx, ox + 404, oy + 50, ox + 422, oy + 50, 6, pal, false);
  drawCylindricalPipe(ctx, ox + 858, oy + 50, ox + 876, oy + 50, 6, pal, false);

  // Bottom full-width TIME pressure tube panel (y = 92..148)
  drawSteelPlate(ctx, ox + 28, oy + 92, 1224, 56, pal, 5400 + theme * 53, 3.0, 9);
  drawValveWheel(ctx, ox + 64, oy + 120, 16, 4, pal);
  ctx.save();
  ctx.font = 'bold 18px "Courier New", monospace';
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillText('TIME', ox + 97, oy + 127);
  ctx.fillStyle = pal.rustLight;
  ctx.fillText('TIME', ox + 96, oy + 126);
  ctx.restore();

  // Pressure tube glass trough (x = 188..1224, y = 104..136)
  drawHudWindow(ctx, ox + 188, oy + 104, 1036, 32, pal);
  // End iron collars on the pressure tube
  drawPipeFlange(ctx, ox + 184, oy + 120, 15, 10, true, pal, true);
  drawPipeFlange(ctx, ox + 1228, oy + 120, 15, 10, true, pal, true);

  // Engraved scale ticks along the bottom rim of the pressure tube
  ctx.save();
  for (let i = 0; i <= 31; i++) {
    const tx = ox + 190 + (i / 31) * 1032;
    const major = i % 5 === 0;
    ctx.strokeStyle = major ? 'rgba(205, 222, 238, 0.42)' : 'rgba(160, 176, 192, 0.22)';
    ctx.lineWidth = major ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(tx, oy + 137);
    ctx.lineTo(tx, oy + (major ? 144 : 141));
    ctx.stroke();
  }
  ctx.restore();
}

/** Renders a single 96x96 HD industrial pipe & valve tile for masks 0..15 */
function drawIndustrialTile(
  ctx: CanvasRenderingContext2D,
  mask: number,
  pal: IndustrialPalette,
  theme: number,
): void {
  const S = 96;
  const cx = S / 2;
  const cy = S / 2;
  const r = 14.5; // Pipe cylinder radius (~30% of tile width — beefy industrial look)

  ctx.clearRect(0, 0, S, S);
  if (mask === 0) return;

  const up = (mask & DIR_UP) !== 0;
  const right = (mask & DIR_RIGHT) !== 0;
  const down = (mask & DIR_DOWN) !== 0;
  const left = (mask & DIR_LEFT) !== 0;
  const armCount = (up ? 1 : 0) + (right ? 1 : 0) + (down ? 1 : 0) + (left ? 1 : 0);

  // 1. Soft ambient drop shadows under pipe assembly
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
  if (up) ctx.fillRect(cx - r + 5, 0, r * 2 + 2, cy + 4);
  if (down) ctx.fillRect(cx - r + 5, cy - 2, r * 2 + 2, S - cy + 2);
  if (left) ctx.fillRect(0, cy - r + 5, cx + 4, r * 2 + 2);
  if (right) ctx.fillRect(cx - 2, cy - r + 5, S - cx + 2, r * 2 + 2);
  ctx.beginPath();
  ctx.arc(cx + 5, cy + 5, r + 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2. Cylindrical brushed steel pipe arms
  if (up) drawCylindricalPipe(ctx, cx, 0, cx, cy, r, pal, false);
  if (down) drawCylindricalPipe(ctx, cx, cy, cx, S, r, pal, false);
  if (left) drawCylindricalPipe(ctx, 0, cy, cx, cy, r, pal, false);
  if (right) drawCylindricalPipe(ctx, cx, cy, S, cy, r, pal, false);

  // 3. Center cast-iron junction / elbow body
  ctx.save();
  const hubR = armCount >= 3 ? r + 5.5 : r + 2.5;
  const hubG = ctx.createRadialGradient(
    cx - hubR * 0.35,
    cy - hubR * 0.35,
    2,
    cx,
    cy,
    hubR,
  );
  if (armCount >= 3) {
    // Heavy cast-iron / oxidized junction housing for T and X valves
    hubG.addColorStop(0, pal.pipeSpec);
    hubG.addColorStop(0.32, pal.pipeMid);
    hubG.addColorStop(0.7, pal.pipeDark);
    hubG.addColorStop(1, pal.ironDeep);
  } else {
    hubG.addColorStop(0, pal.pipePeak);
    hubG.addColorStop(0.32, pal.pipeSpec);
    hubG.addColorStop(0.65, pal.pipeMid);
    hubG.addColorStop(0.9, pal.pipeDark);
    hubG.addColorStop(1, pal.pipeShadow);
  }
  ctx.fillStyle = hubG;
  ctx.beginPath();
  ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
  ctx.fill();

  // Subtle seam ring on hub
  ctx.strokeStyle = 'rgba(0,0,0,0.52)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, hubR - 0.8, 0, Math.PI * 2);
  ctx.stroke();

  // Rust patina touch around the hub collar
  const rustG = ctx.createRadialGradient(cx + 4, cy + 4, 2, cx, cy, hubR);
  rustG.addColorStop(0, 'rgba(0,0,0,0)');
  rustG.addColorStop(0.7, `${pal.rustMid}35`);
  rustG.addColorStop(1, `${pal.rustDark}75`);
  ctx.fillStyle = rustG;
  ctx.beginPath();
  ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 4. Bolted coupling flanges near each active tile edge (interlock cleanly with neighbors!)
  const fDist = 7.5;
  if (up) drawPipeFlange(ctx, cx, fDist, r, 8.5, false, pal, (mask & 1) === 1);
  if (down) drawPipeFlange(ctx, cx, S - fDist, r, 8.5, false, pal, false);
  if (left) drawPipeFlange(ctx, fDist, cy, r, 8.5, true, pal, false);
  if (right) drawPipeFlange(ctx, S - fDist, cy, r, 8.5, true, pal, (mask & 2) === 2);

  // 5. Mechanical center detail by pipe topology
  if (armCount === 1) {
    // Pressurized end-cap dome with perimeter bolts
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      drawRivet(ctx, cx + Math.cos(a) * (hubR - 5.5), cy + Math.sin(a) * (hubR - 5.5), 2.1, pal);
    }
    drawRivet(ctx, cx, cy, 4.2, pal);
  } else if (armCount === 2) {
    const straight = (up && down) || (left && right);
    if (straight) {
      // Center reinforcing collar band on straight pipes
      drawPipeFlange(ctx, cx, cy, r, 10, left && right, pal, true);
    } else {
      // Corner elbow weld ring + bolt
      ctx.save();
      ctx.strokeStyle = 'rgba(220, 236, 250, 0.35)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, hubR - 5, Math.PI * 1.0, Math.PI * 1.65);
      ctx.stroke();
      ctx.restore();
      drawRivet(ctx, cx, cy, 3.6, pal);
    }
  } else if (armCount === 3) {
    // 4-spoke industrial valve handwheel on T-junctions
    drawValveWheel(ctx, cx, cy, 15.5, 4, pal);
  } else if (armCount === 4) {
    // Heavy 6-spoke main valve handwheel on 4-way cross junctions
    drawValveWheel(ctx, cx, cy, 17.5, 6, pal);
  }

  // Subtle directional brushing over tile
  drawMetalGrain(ctx, 8, 8, S - 16, S - 16, 8000 + theme * 131 + mask * 17, pal, 0.35);
}

/**
 * Lazily generates all HD Industrial textures (16 pipe/valve tiles + 1280x800 landscape console
 * with full bottom panels + 640x640 single board frame + 1280x160 portrait HUD panel) for a theme.
 */
export function ensureHdIndustrialTextures(scene: Phaser.Scene, themeIndex: number): void {
  const theme = ((themeIndex % INDUSTRIAL_PALETTES.length) + INDUSTRIAL_PALETTES.length) % INDUSTRIAL_PALETTES.length;
  if (scene.textures.exists(hdScreenKey(theme))) return;

  const pal = INDUSTRIAL_PALETTES[theme];

  // 1. 16 HD Industrial Pipe/Valve Tiles (96x96)
  for (let mask = 0; mask < 16; mask++) {
    const key = hdTileKey(theme, mask);
    if (scene.textures.exists(key)) {
      scene.textures.remove(key);
    }
    const tex = scene.textures.createCanvas(key, 96, 96);
    if (!tex) continue;
    drawIndustrialTile(tex.getContext(), mask, pal, theme);
    tex.refresh();
  }

  // 2. Full Landscape Industrial Console Screen (1280x800 = exact 4x C64 320x200 geometry!)
  //    Play board cavity:   (64,  64, 512, 512)  -> C64 (16,  16, 128, 128)
  //    Target board cavity: (704, 64, 512, 512)  -> C64 (176, 16, 128, 128)
  //    Bottom HUD panel:    (0,  640, 1280, 160) -> C64 (0,  160, 320, 40)
  const fullTex = scene.textures.createCanvas(hdScreenKey(theme), 1280, 800);
  if (fullTex) {
    const ctx = fullTex.getContext();
    // Base armored steel chassis (top 1280x640)
    drawSteelPlate(ctx, 0, 0, 1280, 640, pal, 1000 + theme * 71, 4.5, 16);

    // Sub-plate seams along top, bottom, sides and center pillar
    drawSteelPlate(ctx, 0, 0, 640, 58, pal, 1100 + theme * 19, 3.2, 11);
    drawSteelPlate(ctx, 640, 0, 640, 58, pal, 1200 + theme * 23, 3.2, 11);
    drawSteelPlate(ctx, 0, 582, 640, 58, pal, 1300 + theme * 29, 3.2, 11);
    drawSteelPlate(ctx, 640, 582, 640, 58, pal, 1400 + theme * 31, 3.2, 11);
    drawSteelPlate(ctx, 582, 58, 116, 524, pal, 1500 + theme * 37, 3.5, 12);

    // Perimeter industrial header & footer pipes with flanges
    drawCylindricalPipe(ctx, 20, 26, 1260, 26, 7.5, pal, true);
    drawPipeFlange(ctx, 64, 26, 7.5, 10, true, pal, true);
    drawPipeFlange(ctx, 576, 26, 7.5, 10, true, pal, false);
    drawPipeFlange(ctx, 704, 26, 7.5, 10, true, pal, false);
    drawPipeFlange(ctx, 1216, 26, 7.5, 10, true, pal, true);

    drawCylindricalPipe(ctx, 20, 612, 1260, 612, 7.5, pal, true);
    drawPipeFlange(ctx, 64, 612, 7.5, 10, true, pal, false);
    drawPipeFlange(ctx, 576, 612, 7.5, 10, true, pal, true);
    drawPipeFlange(ctx, 704, 612, 7.5, 10, true, pal, true);
    drawPipeFlange(ctx, 1216, 612, 7.5, 10, true, pal, false);

    // Left & right vertical feeder pipes
    drawCylindricalPipe(ctx, 28, 26, 28, 612, 7.5, pal, true);
    drawPipeFlange(ctx, 28, 192, 7.5, 10, false, pal, true);
    drawPipeFlange(ctx, 28, 448, 7.5, 10, false, pal, false);

    drawCylindricalPipe(ctx, 1252, 26, 1252, 612, 7.5, pal, true);
    drawPipeFlange(ctx, 1252, 192, 7.5, 10, false, pal, false);
    drawPipeFlange(ctx, 1252, 448, 7.5, 10, false, pal, true);

    // Center manifold column between Play & Target boards (dual vertical pipes + central valve + pressure gauges)
    drawCylindricalPipe(ctx, 618, 26, 618, 612, 8, pal, true);
    drawCylindricalPipe(ctx, 662, 26, 662, 612, 8, pal, true);
    drawPipeFlange(ctx, 618, 140, 8, 10, false, pal, true);
    drawPipeFlange(ctx, 662, 140, 8, 10, false, pal, false);
    drawPipeFlange(ctx, 618, 500, 8, 10, false, pal, false);
    drawPipeFlange(ctx, 662, 500, 8, 10, false, pal, true);

    // Crossbar connecting center pipes with heavy main handwheel valve
    drawCylindricalPipe(ctx, 608, 320, 672, 320, 9, pal, true);
    drawValveWheel(ctx, 640, 320, 26, 6, pal);
    drawPressureGauge(ctx, 640, 215, 19, -Math.PI * 0.45, pal);
    drawPressureGauge(ctx, 640, 425, 19, -Math.PI * 0.85, pal);

    // Corner junction valves on outer perimeter
    drawValveWheel(ctx, 28, 26, 15, 4, pal);
    drawValveWheel(ctx, 1252, 26, 15, 4, pal);
    drawValveWheel(ctx, 28, 612, 15, 4, pal);
    drawValveWheel(ctx, 1252, 612, 15, 4, pal);

    // Recessed riveted steel decks for Play Board & Target Board
    drawBoardDeck(ctx, 64, 64, 512, pal, 2000 + theme * 43);
    drawBoardDeck(ctx, 704, 64, 512, pal, 3000 + theme * 47);

    // Stamped steel nameplates centered on top frame over each board
    const drawBadge = (bx: number, text: string) => {
      drawSteelPlate(ctx, bx - 108, 10, 216, 32, pal, 4000 + bx, 2.3, 8);
      ctx.save();
      ctx.font = 'bold 15px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.8)';
      ctx.fillText(text, bx + 1, 32);
      ctx.fillStyle = pal.pipePeak;
      ctx.fillText(text, bx, 31);
      ctx.restore();
    };
    drawBadge(320, 'PLAY BOARD');
    drawBadge(960, 'TARGET BOARD');

    // Bottom Industrial Control Panels (1280x160 at y=640)
    drawIndustrialHudPanel(ctx, 0, 640, pal, theme);

    fullTex.refresh();
  }

  // 3. Portrait Single-Board Industrial Frame (640x640 = exact 4x C64 160x160 frame!)
  //    Board cavity: (64, 64, 512, 512) -> C64 (16, 16, 128, 128)
  const singleTex = scene.textures.createCanvas(hdBoardFrameKey(theme), 640, 640);
  if (singleTex) {
    const ctx = singleTex.getContext();
    drawSteelPlate(ctx, 0, 0, 640, 640, pal, 6000 + theme * 61, 4.2, 14);
    drawCylindricalPipe(ctx, 26, 26, 614, 26, 7, pal, true);
    drawCylindricalPipe(ctx, 26, 614, 614, 614, 7, pal, true);
    drawCylindricalPipe(ctx, 26, 26, 26, 614, 7, pal, true);
    drawCylindricalPipe(ctx, 614, 26, 614, 614, 7, pal, true);

    drawPipeFlange(ctx, 320, 26, 7, 10, true, pal, true);
    drawPipeFlange(ctx, 320, 614, 7, 10, true, pal, false);
    drawPipeFlange(ctx, 26, 320, 7, 10, false, pal, false);
    drawPipeFlange(ctx, 614, 320, 7, 10, false, pal, true);

    drawValveWheel(ctx, 26, 26, 15, 4, pal);
    drawValveWheel(ctx, 614, 26, 15, 4, pal);
    drawValveWheel(ctx, 26, 614, 15, 4, pal);
    drawValveWheel(ctx, 614, 614, 15, 4, pal);

    drawBoardDeck(ctx, 64, 64, 512, pal, 6500 + theme * 79);
    singleTex.refresh();
  }

  // 4. Portrait Industrial HUD Panel (1280x160 = exact 4x C64 320x40 HUD!)
  const hudTex = scene.textures.createCanvas(hdHudPanelKey(theme), 1280, 160);
  if (hudTex) {
    drawIndustrialHudPanel(hudTex.getContext(), 0, 0, pal, theme);
    hudTex.refresh();
  }
}
