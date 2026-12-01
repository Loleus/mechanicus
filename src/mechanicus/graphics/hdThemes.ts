// Material themes of the modern HD renderer: every screen gets its own "repaint" of the 16 C64
// colours (new albedo, relief height, gloss, glow and surface type) plus its own floor, lights and
// shadow settings. The shapes come from the game screen; colours and materials do not.

/** Surface types (procedural micro detail and reflection behaviour in the shader). */
export const SURF = {
  ENAMEL: 0, // lacquered plastic / paint
  BRUSHED: 1, // brushed steel, copper, bronze
  STONE: 2, // granite / slate
  ORGANIC: 3, // bark, leaves, petals
  CHROME: 4, // mirror metal (gold when tinted)
  GEM: 5, // glass, jewels, lamps
} as const;

/** Floor (C64 background colour) patterns. */
export const FLOOR = {
  TECH: 0, // gunmetal panels, seams and rivets
  MOSS: 1, // dark soil and moss
  SLATE: 2, // slate tiles with cracks
  SPACE: 3, // deep blue night with nebula
  PANEL: 4, // brushed navy console
} as const;

export interface Material {
  /** New colour of the surface (#rrggbb). */
  albedo: string;
  /** Relief height 0..1 (the C64 background colour is the floor, 0). */
  height: number;
  /** Specular strength 0..1. */
  spec: number;
  /** Gloss 0..1 (higher = tighter, brighter highlights). */
  gloss: number;
  /** Self illumination 0..1 (lamps, neon text). */
  glow: number;
  surface: number;
}

export interface HdTheme {
  name: string;
  /** Materials for C64 colours 0..15. */
  materials: readonly Material[];
  floor: number;
  floorA: string;
  floorB: string;
  /** Key light colour (top left). */
  key: string;
  /** Rim / back light colour (bottom right). */
  rim: string;
  /** Colour of the reflected studio lights. */
  env: string;
  /** Relief strength of the edges. */
  bevel: number;
  /** Darkness of cast shadows 0..1. */
  shadow: number;
  /** Bloom strength of glowing parts. */
  bloom: number;
  ambient: number;
}

const m = (albedo: string, height: number, spec: number, gloss: number, glow: number, surface: number): Material =>
  ({ albedo, height, spec, gloss, glow, surface });

const { ENAMEL, BRUSHED, STONE, ORGANIC, CHROME, GEM } = SURF;

/** Table 1 — the skull machine: gunmetal, cobalt and violet anodised pipes, emerald enamel, copper. */
const TABLE1: HdTheme = {
  name: 'table1',
  materials: [
    m('#05070b', 0.0, 0.2, 0.3, 0, ENAMEL),
    m('#f2f7ff', 0.8, 1.0, 0.95, 0.35, CHROME),
    m('#d0142e', 0.55, 0.9, 0.85, 0.25, GEM),
    m('#30e6f0', 0.6, 0.85, 0.85, 0.35, GEM),
    m('#8a3cff', 0.62, 0.95, 0.8, 0.05, CHROME),
    m('#17b052', 0.5, 0.75, 0.7, 0.05, ENAMEL),
    m('#2848e8', 0.58, 0.95, 0.8, 0.04, CHROME),
    m('#ffcc33', 0.62, 1.0, 0.9, 0.3, CHROME),
    m('#e47a30', 0.5, 0.8, 0.65, 0.05, BRUSHED),
    m('#7e4a22', 0.38, 0.6, 0.5, 0, BRUSHED),
    m('#ff6670', 0.55, 0.85, 0.85, 0.4, GEM),
    m('#363d48', 0.28, 0.6, 0.55, 0, BRUSHED),
    m('#76808e', 0.45, 0.8, 0.65, 0, BRUSHED),
    m('#92ff66', 0.55, 0.8, 0.85, 0.45, GEM),
    m('#6f9dff', 0.62, 1.0, 0.85, 0.06, CHROME),
    m('#bcc6d4', 0.62, 1.0, 0.85, 0.02, CHROME),
  ],
  floor: 0, floorA: '#06090e', floorB: '#111824',
  key: '#fff4e2', rim: '#3d7bff', env: '#dff0ff',
  bevel: 5.0, shadow: 0.75, bloom: 1.0, ambient: 0.14,
};

/** Table 2 — the overgrown garden: bark, moss and leaves, crimson petals, amethyst, silver stone. */
const TABLE2: HdTheme = {
  name: 'table2',
  materials: [
    m('#050804', 0.0, 0.2, 0.3, 0, ENAMEL),
    m('#fff8ea', 0.75, 0.9, 0.9, 0.35, GEM),
    m('#c01838', 0.5, 0.7, 0.7, 0.12, ORGANIC),
    m('#38e8c8', 0.55, 0.8, 0.8, 0.3, GEM),
    m('#a040ff', 0.6, 0.95, 0.9, 0.15, GEM),
    m('#2f9a2c', 0.48, 0.55, 0.55, 0.02, ORGANIC),
    m('#3456d8', 0.55, 0.85, 0.8, 0.05, GEM),
    m('#ffd84a', 0.6, 0.9, 0.85, 0.35, GEM),
    m('#c27434', 0.45, 0.5, 0.45, 0.02, ORGANIC),
    m('#5c3618', 0.36, 0.35, 0.35, 0, ORGANIC),
    m('#ff7f94', 0.55, 0.75, 0.75, 0.25, ORGANIC),
    m('#3b4038', 0.28, 0.45, 0.45, 0, STONE),
    m('#7b827a', 0.45, 0.65, 0.6, 0, STONE),
    m('#a6ec5c', 0.55, 0.6, 0.6, 0.18, ORGANIC),
    m('#7fb0ff', 0.6, 0.95, 0.85, 0.08, CHROME),
    m('#c3cbc0', 0.6, 0.9, 0.8, 0.02, CHROME),
  ],
  floor: 1, floorA: '#050904', floorB: '#121c0c',
  key: '#fff0cc', rim: '#5fe07a', env: '#f4ffe0',
  bevel: 4.6, shadow: 0.74, bloom: 0.9, ambient: 0.15,
};

/** Table 3 — the panther temple: granite, sapphire metal, bronze, copper fire, golden eyes. */
const TABLE3: HdTheme = {
  name: 'table3',
  materials: [
    m('#06050a', 0.0, 0.2, 0.3, 0, ENAMEL),
    m('#fffaf0', 0.78, 0.95, 0.9, 0.3, GEM),
    m('#c8202a', 0.52, 0.85, 0.8, 0.25, GEM),
    m('#38dcff', 0.58, 0.85, 0.8, 0.3, GEM),
    m('#7a40f0', 0.6, 0.95, 0.85, 0.06, CHROME),
    m('#22a868', 0.5, 0.9, 0.85, 0.08, GEM),
    m('#2a46e0', 0.58, 0.95, 0.85, 0.05, CHROME),
    m('#ffc83a', 0.62, 1.0, 0.95, 0.5, CHROME),
    m('#e8742a', 0.5, 0.85, 0.7, 0.15, BRUSHED),
    m('#7c4a26', 0.38, 0.65, 0.55, 0, BRUSHED),
    m('#ff6a50', 0.55, 0.85, 0.8, 0.35, GEM),
    m('#3a3840', 0.3, 0.4, 0.4, 0, STONE),
    m('#7a7882', 0.46, 0.5, 0.5, 0, STONE),
    m('#8eff8a', 0.55, 0.85, 0.85, 0.4, GEM),
    m('#78a4ff', 0.62, 1.0, 0.9, 0.06, CHROME),
    m('#c2c0c8', 0.6, 0.6, 0.55, 0, STONE),
  ],
  floor: 2, floorA: '#08070c', floorB: '#17151f',
  key: '#ffe8cc', rim: '#ff7a3a', env: '#fff2e0',
  bevel: 5.2, shadow: 0.78, bloom: 1.0, ambient: 0.14,
};

/** Intro — the chrome hand and logo against a night sky. */
const INTRO: HdTheme = {
  name: 'intro',
  materials: [
    m('#03040a', 0.0, 0.2, 0.3, 0, ENAMEL),
    m('#ffffff', 0.85, 1.0, 0.95, 0.4, CHROME),
    m('#d0203a', 0.55, 0.9, 0.85, 0.2, GEM),
    m('#38e8f0', 0.6, 0.9, 0.85, 0.3, GEM),
    m('#8c48ff', 0.62, 1.0, 0.9, 0.1, CHROME),
    m('#26c060', 0.55, 0.95, 0.85, 0.08, CHROME),
    m('#3050f0', 0.6, 1.0, 0.9, 0.08, CHROME),
    m('#ffd040', 0.62, 1.0, 0.9, 0.3, CHROME),
    m('#e88a3a', 0.55, 0.9, 0.85, 0.06, CHROME),
    m('#8a5428', 0.45, 0.85, 0.8, 0.02, CHROME),
    m('#ff7080', 0.55, 0.85, 0.85, 0.3, GEM),
    m('#3a4250', 0.32, 0.9, 0.8, 0, CHROME),
    m('#7c8696', 0.5, 1.0, 0.85, 0, CHROME),
    m('#9cff70', 0.58, 0.9, 0.85, 0.35, GEM),
    m('#7aa6ff', 0.65, 1.0, 0.9, 0.08, CHROME),
    m('#c4cedc', 0.68, 1.0, 0.92, 0.04, CHROME),
  ],
  floor: 3, floorA: '#02030a', floorB: '#0e1636',
  key: '#ffffff', rim: '#7a5cff', env: '#e8f0ff',
  bevel: 5.4, shadow: 0.7, bloom: 1.1, ambient: 0.16,
};

/** Title menu — chrome logo and neon text over a console panel. */
const MENU: HdTheme = {
  name: 'menu',
  materials: [
    m('#04060c', 0.0, 0.2, 0.3, 0, ENAMEL),
    m('#ffffff', 0.7, 1.0, 0.95, 0.7, GEM),
    m('#ff3050', 0.55, 0.9, 0.85, 0.55, GEM),
    m('#40f0ff', 0.6, 0.9, 0.85, 0.7, GEM),
    m('#8c48ff', 0.62, 1.0, 0.9, 0.1, CHROME),
    m('#28c862', 0.55, 0.95, 0.85, 0.1, CHROME),
    m('#3050f0', 0.6, 1.0, 0.9, 0.08, CHROME),
    m('#ffd848', 0.6, 0.95, 0.9, 0.7, GEM),
    m('#e88a3a', 0.55, 0.9, 0.85, 0.1, CHROME),
    m('#8a5428', 0.45, 0.85, 0.8, 0.02, CHROME),
    m('#ff7a8a', 0.55, 0.85, 0.85, 0.6, GEM),
    m('#3a4250', 0.32, 0.9, 0.8, 0, CHROME),
    m('#7c8696', 0.5, 1.0, 0.85, 0.05, CHROME),
    m('#a2ff74', 0.5, 0.9, 0.9, 0.75, GEM),
    m('#7aa6ff', 0.65, 1.0, 0.9, 0.1, CHROME),
    m('#c4cedc', 0.66, 1.0, 0.9, 0.06, CHROME),
  ],
  floor: 4, floorA: '#060914', floorB: '#141c34',
  key: '#ffffff', rim: '#4f7dff', env: '#e8f0ff',
  bevel: 4.8, shadow: 0.68, bloom: 1.2, ambient: 0.18,
};

/** Best ten scores — golden neon digits and glowing stars in deep space. */
const SCORES: HdTheme = {
  name: 'scores',
  materials: [
    m('#02030a', 0.0, 0.2, 0.3, 0, ENAMEL),
    m('#ffffff', 0.7, 1.0, 0.95, 1.0, GEM),
    m('#ff3a4a', 0.55, 0.9, 0.85, 0.7, GEM),
    m('#48f0ff', 0.6, 0.9, 0.85, 0.8, GEM),
    m('#a050ff', 0.6, 0.9, 0.85, 0.6, GEM),
    m('#30d070', 0.55, 0.9, 0.85, 0.6, GEM),
    m('#4060ff', 0.55, 0.9, 0.85, 0.6, GEM),
    m('#ffd040', 0.6, 1.0, 0.95, 0.8, CHROME),
    m('#ff9a40', 0.55, 0.9, 0.85, 0.6, GEM),
    m('#a06030', 0.45, 0.8, 0.8, 0.3, GEM),
    m('#ff8090', 0.55, 0.9, 0.85, 0.7, GEM),
    m('#5a6478', 0.35, 0.8, 0.8, 0.5, GEM),
    m('#94a0b8', 0.5, 0.9, 0.85, 0.7, GEM),
    m('#a8ff80', 0.55, 0.9, 0.85, 0.8, GEM),
    m('#88b0ff', 0.6, 0.9, 0.85, 0.8, GEM),
    m('#d8e0f0', 0.65, 0.9, 0.9, 0.9, GEM),
  ],
  floor: 3, floorA: '#020309', floorB: '#101a40',
  key: '#ffffff', rim: '#6a5cff', env: '#e8f0ff',
  bevel: 4.2, shadow: 0.6, bloom: 0.85, ambient: 0.2,
};

/** Theme order = row blocks in the lookup texture. */
export const HD_THEMES: readonly HdTheme[] = [INTRO, MENU, SCORES, TABLE1, TABLE2, TABLE3];
export const THEME_INTRO = 0;
export const THEME_MENU = 1;
export const THEME_SCORES = 2;
export const THEME_TABLE1 = 3;

/** Rows per theme in the lookup texture. */
export const LUT_ROWS = 3;
export const LUT_W = 16;
export const LUT_H = HD_THEMES.length * LUT_ROWS;

const rgb = (hex: string): [number, number, number] => {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
const byte = (x: number) => Math.max(0, Math.min(255, Math.round(x * 255)));

/**
 * 16 x (themes * 3) RGBA lookup texture:
 *  row 0: albedo RGB, A = height
 *  row 1: R = spec, G = gloss, B = glow, A = surface type * 32
 *  row 2: columns 0..5 = floorA, floorB, key light, rim light, env light, params
 *         (params: R = floor pattern * 32, G = bevel / 10, B = shadow, A = bloom / 2), col 6 R = ambient
 */
export function buildThemeLut(): Uint8Array {
  const out = new Uint8Array(LUT_W * LUT_H * 4);
  const put = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    const o = (y * LUT_W + x) * 4;
    out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a;
  };
  HD_THEMES.forEach((t, ti) => {
    const y = ti * LUT_ROWS;
    t.materials.forEach((mat, c) => {
      const [r, g, b] = rgb(mat.albedo);
      put(c, y, r, g, b, byte(mat.height));
      put(c, y + 1, byte(mat.spec), byte(mat.gloss), byte(mat.glow), mat.surface * 32);
    });
    [t.floorA, t.floorB, t.key, t.rim, t.env].forEach((hex, i) => {
      const [r, g, b] = rgb(hex);
      put(i, y + 2, r, g, b, 255);
    });
    put(5, y + 2, t.floor * 32, byte(t.bevel / 10), byte(t.shadow), byte(t.bloom / 2));
    put(6, y + 2, byte(t.ambient), 0, 0, 255);
  });
  return out;
}
