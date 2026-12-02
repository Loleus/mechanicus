// Modern HD renderer ("remake" look). It does not scale up the C64 picture: every frame it takes
// the game's screen as a map of shapes (C64 colour index + layer: floor, background, foreground,
// sprite) and paints it anew on the GPU at the display resolution:
//  - every screen has its own material theme (new colours, metal / stone / organic / gem surfaces
//    with procedural micro detail, see hdThemes.ts) and a newly drawn floor;
//  - shapes get real relief: rounded 3D edges from a height field, a strong key light, a coloured
//    rim light, cast shadows, ambient occlusion;
//  - glossy parts reflect studio lights; a slow light sweep travels over chrome; lamps, neon text
//    and stars glow and light up the floor around them.
// All passes but the last one work at the native 384x272 resolution, so the cost is one
// full-screen shader at the display size.

import { buildThemeLut, HD_THEMES, LUT_H, LUT_ROWS, LUT_W } from './hdThemes';
import { buildLineRemap, HD_ART } from './hdArt';
import { SCREEN_H, SCREEN_W } from './screenRenderer';

export interface HdView {
  /** Picture rectangle in CSS px (relative to the host element). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Part of the 384x272 frame shown in the rectangle. */
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
}

const VS = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const HEADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
const vec2 NAT = vec2(${SCREEN_W.toFixed(1)}, ${SCREEN_H.toFixed(1)});
const float LUT_W = ${LUT_W.toFixed(1)};
const float LUT_H = ${LUT_H.toFixed(1)};
uniform sampler2D u_lut;
uniform float u_row;
vec4 lut(float c, float r) {
  return texture2D(u_lut, vec2((c + 0.5) / LUT_W, (u_row + r + 0.5) / LUT_H));
}
float idxOf(vec4 m) { return floor(m.r * 255.0 + 0.5); }
float layOf(vec4 m) { return floor(m.g * 255.0 + 0.5); }
// The floor is the outer border and every black background pixel; other background colours (e.g.
// the light green behind the menu's reverse-video text) are raised surfaces.
bool isFloor(float c, float lay) { return lay < 0.5 || (lay < 3.5 && c < 0.5); }
// Black never becomes a raised surface (no grey "ghost" blocks); it stays floor or shadow.
`;

/** Native pass: relief height, sprite mask, floor mask, glow amount. */
const FS_MAT = HEADER + `
uniform sampler2D u_map;
void main() {
  vec4 px = texture2D(u_map, v_uv);
  float c = idxOf(px);
  float lay = layOf(px);
  vec4 a = lut(c, 0.0);
  vec4 b = lut(c, 1.0);
  float floorM = isFloor(c, lay) ? 1.0 : 0.0;
  float spr = lay > 3.5 ? 1.0 : 0.0;
  float h = floorM > 0.5 ? 0.0 : a.a * (lay < 2.5 ? 0.82 : 1.0);
  if (spr > 0.5) h = min(1.0, h + 0.28);
  float glow = floorM > 0.5 ? 0.0 : b.b * (spr > 0.5 ? 1.3 : 1.0);
  gl_FragColor = vec4(h, spr, floorM, clamp(glow, 0.0, 1.0));
}
`;

/** Native pass: colour of the light emitted by lamps / neon parts. */
const FS_GLOW = HEADER + `
uniform sampler2D u_map;
void main() {
  vec4 px = texture2D(u_map, v_uv);
  float c = idxOf(px);
  float lay = layOf(px);
  float g = isFloor(c, lay) ? 0.0 : lut(c, 1.0).b * (lay > 3.5 ? 1.3 : 1.0);
  gl_FragColor = vec4(lut(c, 0.0).rgb * clamp(g, 0.0, 1.0), 1.0);
}
`;

/** Native pass: new albedo per pixel (used to turn dithered areas into smooth tones). */
const FS_ALB = HEADER + `
uniform sampler2D u_map;
void main() {
  vec4 px = texture2D(u_map, v_uv);
  float c = idxOf(px);
  gl_FragColor = vec4(isFloor(c, layOf(px)) ? vec3(0.025, 0.03, 0.045) : lut(c, 0.0).rgb, 1.0);
}
`;

/** 9-tap separable Gaussian (linear sampling). */
const FS_BLUR = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_src;
uniform vec2 u_dir;
void main() {
  vec4 s = texture2D(u_src, v_uv) * 0.2270270270;
  s += (texture2D(u_src, v_uv + u_dir * 1.3846153846) + texture2D(u_src, v_uv - u_dir * 1.3846153846)) * 0.3162162162;
  s += (texture2D(u_src, v_uv + u_dir * 3.2307692308) + texture2D(u_src, v_uv - u_dir * 3.2307692308)) * 0.0702702703;
  gl_FragColor = s;
}
`;

const FS_FINAL = HEADER + `
uniform sampler2D u_map;
uniform sampler2D u_matS;
uniform sampler2D u_matW;
uniform sampler2D u_glow;
uniform sampler2D u_alb;
uniform vec2 u_res;
uniform vec4 u_rect;
uniform vec4 u_crop;
uniform float u_px;
uniform float u_time;
uniform vec3 u_floorA;
uniform vec3 u_floorB;
uniform vec3 u_key;
uniform vec3 u_rim;
uniform vec3 u_env;
uniform vec4 u_params; // floor pattern, bevel, shadow, bloom
uniform float u_ambient;
// Painted artwork (see hdArt.ts).
uniform sampler2D u_art;
uniform sampler2D u_base;
uniform sampler2D u_remap;
uniform float u_artOn;
uniform vec4 u_artRect;
uniform float u_spriteMaxY;

float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * noise(p);
    p = p * 2.03 + vec2(17.1, 9.7);
    a *= 0.5;
  }
  return s;
}
vec2 g_sc = vec2(1.0);
// Grid cell ip of the current pixel grid (multicolour graphics use double-width pixels).
vec4 mapAt(vec2 ip) { return texture2D(u_map, (ip * g_sc + 0.5) / NAT); }
vec2 nuv(vec2 n) { return n / NAT; }
float hS(vec2 n) { return texture2D(u_matS, nuv(n)).r; }
float hMix(vec2 n) { return texture2D(u_matS, nuv(n)).r * 0.55 + texture2D(u_matW, nuv(n)).r * 0.45; }

// Newly drawn floors; returns albedo, writes a small normal tilt into nrm.
vec3 floorColor(vec2 n, out vec2 nrm) {
  float pat = floor(u_params.x * 255.0 / 32.0 + 0.5);
  nrm = vec2(0.0);
  float big = fbm(n * 0.035);
  vec3 base = mix(u_floorA, u_floorB, smoothstep(0.25, 0.85, big));
  if (pat < 0.5) {
    // Gunmetal panels with bevelled seams and rivets.
    vec2 sz = vec2(48.0, 40.0);
    vec2 cell = n / sz;
    vec2 f = fract(cell);
    vec2 e = min(f, 1.0 - f) * sz;
    float seam = 1.0 - smoothstep(0.3, 0.9, min(e.x, e.y));
    nrm = vec2(f.x < 0.5 ? 1.0 : -1.0, f.y < 0.5 ? 1.0 : -1.0) * (1.0 - smoothstep(0.0, 1.6, vec2(e.x, e.y))) * 0.45;
    float brushed = noise(vec2(n.x * 0.4, n.y * 12.0));
    float tone = hash(floor(cell) + 2.0);
    vec3 c = base * (0.8 + 0.25 * tone) * (0.92 + 0.16 * brushed) * (1.0 - seam * 0.6);
    vec2 r = (f - vec2(0.05, 0.06)) * sz;
    float rivet = 1.0 - smoothstep(0.6, 1.1, length(r));
    c += rivet * u_floorB * 0.6;
    nrm += rivet * normalize(r + 0.001) * 0.6;
    return c;
  } else if (pat < 1.5) {
    // Dark soil with moss and roots.
    float m = fbm(n * 0.12 + 3.0);
    float roots = smoothstep(0.03, 0.0, abs(noise(n * vec2(0.05, 0.11)) - 0.5)) * 0.6;
    vec3 c = mix(u_floorA, u_floorB, smoothstep(0.35, 0.75, m)) * (0.88 + 0.24 * noise(n * 0.45));
    c = mix(c, u_floorA * 0.5, roots);
    nrm = (vec2(noise(n * 0.3), noise(n * 0.3 + 5.0)) - 0.5) * 0.35;
    return c;
  } else if (pat < 2.5) {
    // Slate tiles with cracks.
    vec2 t = n / vec2(28.0, 18.0);
    t.x += floor(t.y) * 0.5;
    vec2 f = fract(t);
    vec2 e = min(f, 1.0 - f) * vec2(28.0, 18.0);
    float seam = 1.0 - smoothstep(0.4, 1.3, min(e.x, e.y));
    float crack = smoothstep(0.025, 0.0, abs(fbm(n * 0.09 + floor(t) * 7.0) - 0.5));
    float tone = hash(floor(t));
    vec3 c = mix(u_floorA, u_floorB, 0.35 + 0.5 * tone) * (0.8 + 0.35 * fbm(n * 0.5));
    c *= 1.0 - seam * 0.8 - crack * 0.5;
    nrm = vec2(f.x < 0.5 ? 1.0 : -1.0, f.y < 0.5 ? 1.0 : -1.0) * (1.0 - smoothstep(0.0, 2.5, vec2(e.x, e.y))) * 0.7;
    return c;
  } else if (pat < 3.5) {
    // Deep night: gradient, nebula, faint distant stars.
    float g = n.y / NAT.y;
    vec3 c = mix(u_floorB, u_floorA, smoothstep(0.0, 1.0, g));
    float neb = fbm(n * 0.02 + vec2(2.0, 7.0));
    c += u_rim * 0.10 * smoothstep(0.45, 0.85, neb);
    vec2 sc = floor(n * 0.5);
    float st = step(0.985, hash(sc)) * (1.0 - smoothstep(0.1, 0.45, length(fract(n * 0.5) - 0.5)));
    c += vec3(0.55, 0.62, 0.8) * st * hash(sc + 3.0);
    return c;
  }
  // Brushed console panel with fine diagonal lines.
  float d = noise(vec2((n.x + n.y) * 0.15, (n.x - n.y) * 4.0));
  vec3 c = base * (0.85 + 0.3 * d);
  float lines = smoothstep(0.92, 1.0, fract((n.x - n.y) / 6.0));
  return c * (1.0 - lines * 0.25);
}

// (full, dim) painting weights of native pixel ip: full = the painting replaces the pixel,
// dim = live area (scores, texts) whose background shows a darkened painting.
vec2 artW(vec2 ip) {
  vec4 rm = texture2D(u_remap, vec2((ip.y + 0.5) / NAT.y, 0.5));
  if (rm.b < 0.5) return vec2(0.0);
  float by = floor(rm.r * 255.0 + 0.5) + 256.0 * floor(rm.g * 255.0 + 0.5);
  vec4 cur = texture2D(u_map, (ip + 0.5) / NAT);
  bool sprite = cur.b > 0.002;
  // Sprites stay live (ball, flippers, emblems) — except the original logo animation of the
  // menu, which the painting replaces (its moving parts are painted into the new logo).
  if (sprite && ip.y >= u_spriteMaxY) return vec2(0.0);
  float v = floor(texture2D(u_base, (vec2(ip.x, by) + 0.5) / NAT).r * 255.0 + 0.5);
  float bIdx = mod(v, 16.0);
  float full = mod(floor(v / 16.0), 2.0);
  float bFloor = floor(v / 32.0);
  if (!sprite && abs(idxOf(cur) - bIdx) > 0.5) return vec2(0.0);
  if (full > 0.5) return vec2(1.0, 0.0);
  return vec2(0.0, bFloor);
}

void main() {
  vec2 frag = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
  vec2 q = (frag - u_rect.xy) / u_rect.zw;
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 n = u_crop.xy + q * u_crop.zw;

  // ---- shapes: smooth contours. Each of the 4 nearest screen pixels is a candidate; its score
  // mixes a 2x2 bilinear vote (keeps single pixels and 1-pixel lines) with a 4x4 cubic B-spline vote
  // (rounds off the staircases).
  g_sc = texture2D(u_map, (floor(n) + 0.5) / NAT).a < 0.75 ? vec2(2.0, 1.0) : vec2(1.0);
  vec2 f = n / g_sc - 0.5;
  vec2 i0 = floor(f);
  vec2 t = f - i0;
  vec4 m0 = mapAt(i0);
  vec4 m1 = mapAt(i0 + vec2(1.0, 0.0));
  vec4 m2 = mapAt(i0 + vec2(0.0, 1.0));
  vec4 m3 = mapAt(i0 + vec2(1.0, 1.0));
  float k0 = idxOf(m0) + 16.0 * min(layOf(m0), 2.0);
  float k1 = idxOf(m1) + 16.0 * min(layOf(m1), 2.0);
  float k2 = idxOf(m2) + 16.0 * min(layOf(m2), 2.0);
  float k3 = idxOf(m3) + 16.0 * min(layOf(m3), 2.0);
  float w0 = (1.0 - t.x) * (1.0 - t.y);
  float w1 = t.x * (1.0 - t.y);
  float w2 = (1.0 - t.x) * t.y;
  float w3 = t.x * t.y;
  float s0 = w0 + (k1 == k0 ? w1 : 0.0) + (k2 == k0 ? w2 : 0.0) + (k3 == k0 ? w3 : 0.0);
  float s1 = w1 + (k0 == k1 ? w0 : 0.0) + (k2 == k1 ? w2 : 0.0) + (k3 == k1 ? w3 : 0.0);
  float s2 = w2 + (k0 == k2 ? w0 : 0.0) + (k1 == k2 ? w1 : 0.0) + (k3 == k2 ? w3 : 0.0);
  float s3 = w3 + (k0 == k3 ? w0 : 0.0) + (k1 == k3 ? w1 : 0.0) + (k2 == k3 ? w2 : 0.0);
  vec2 t2 = t * t;
  vec2 t3 = t2 * t;
  vec4 bx = vec4((1.0 - t.x) * (1.0 - t.x) * (1.0 - t.x), 3.0 * t3.x - 6.0 * t2.x + 4.0, -3.0 * t3.x + 3.0 * t2.x + 3.0 * t.x + 1.0, t3.x) / 6.0;
  vec4 by = vec4((1.0 - t.y) * (1.0 - t.y) * (1.0 - t.y), 3.0 * t3.y - 6.0 * t2.y + 4.0, -3.0 * t3.y + 3.0 * t2.y + 3.0 * t.y + 1.0, t3.y) / 6.0;
  float c0s = 0.0, c1s = 0.0, c2s = 0.0, c3s = 0.0;
  // Also count checkerboard quads: that's how the C64 graphics dither (mix two colours).
  float changes = 0.0;
  float rough = 0.0;
  vec4 above = vec4(-1.0);
  for (int yy = 0; yy < 4; yy++) {
    float wy = yy == 0 ? by.x : yy == 1 ? by.y : yy == 2 ? by.z : by.w;
    float left = -1.0;
    vec4 rowK = vec4(0.0);
    for (int xx = 0; xx < 4; xx++) {
      float wx = xx == 0 ? bx.x : xx == 1 ? bx.y : xx == 2 ? bx.z : bx.w;
      vec4 mm = mapAt(i0 + vec2(float(xx) - 1.0, float(yy) - 1.0));
      float kk = idxOf(mm) + 16.0 * min(layOf(mm), 2.0);
      float up = xx == 0 ? above.x : xx == 1 ? above.y : xx == 2 ? above.z : above.w;
      float upL = xx == 1 ? above.x : xx == 2 ? above.y : above.z;
      // Checkerboard quad (the dither cell): diagonals equal, neighbours different.
      if (xx > 0 && yy > 0 && upL == kk && up == left && kk != left) changes += 1.0;
      // Noisy mixes of several solid colours (no floor involved) count as dithering too.
      bool solid = kk >= 16.0 && mod(kk, 16.0) > 0.5;
      if (solid && xx > 0 && kk != left && left >= 16.0 && mod(left, 16.0) > 0.5) rough += 1.0;
      if (solid && yy > 0 && kk != up && up >= 16.0 && mod(up, 16.0) > 0.5) rough += 1.0;
      left = kk;
      if (xx == 0) rowK.x = kk; else if (xx == 1) rowK.y = kk; else if (xx == 2) rowK.z = kk; else rowK.w = kk;
      float ww = wx * wy;
      c0s += kk == k0 ? ww : 0.0;
      c1s += kk == k1 ? ww : 0.0;
      c2s += kk == k2 ? ww : 0.0;
      c3s += kk == k3 ? ww : 0.0;
    }
    above = rowK;
  }
  // 9 quads: a 1-pixel diagonal line makes ~3 checker quads, a dithered area nearly all of them.
  float dith = max(smoothstep(3.5, 6.5, changes), smoothstep(8.0, 14.0, rough));
  s0 = 0.5 * s0 + 0.5 * c0s;
  s1 = 0.5 * s1 + 0.5 * c1s;
  s2 = 0.5 * s2 + 0.5 * c2s;
  s3 = 0.5 * s3 + 0.5 * c3s;
  vec4 best = m0; float sb = s0; float kb = k0;
  if (s1 > sb) { best = m1; sb = s1; kb = k1; }
  if (s2 > sb) { best = m2; sb = s2; kb = k2; }
  if (s3 > sb) { best = m3; sb = s3; kb = k3; }
  vec4 sec = best; float ss = 0.0;
  if (k0 != kb && s0 > ss) { sec = m0; ss = s0; }
  if (k1 != kb && s1 > ss) { sec = m1; ss = s1; }
  if (k2 != kb && s2 > ss) { sec = m2; ss = s2; }
  if (k3 != kb && s3 > ss) { sec = m3; ss = s3; }
  float aa = ss > 0.0 ? clamp(0.5 + (sb - ss) * g_sc.x / (1.6 * u_px), 0.0, 1.0) : 1.0;

  float c1 = idxOf(best), l1 = layOf(best);
  float c2 = idxOf(sec), l2 = layOf(sec);
  vec4 a1 = lut(c1, 0.0), b1 = lut(c1, 1.0);
  vec4 a2 = lut(c2, 0.0), b2 = lut(c2, 1.0);
  bool fl1 = isFloor(c1, l1);
  bool fl2 = isFloor(c2, l2);
  vec2 fn;
  vec3 floorAlb = floorColor(n, fn);
  if (l1 < 0.5) floorAlb *= 0.45; // outer border: darker frame
  vec3 alb1 = fl1 ? floorAlb : a1.rgb;
  vec3 alb2 = fl2 ? floorAlb : a2.rgb;
  float floorW = mix(fl2 ? 1.0 : 0.0, fl1 ? 1.0 : 0.0, aa);
  vec3 alb = mix(alb2, alb1, aa);
  // A remake has no dithering: dithered areas become the smooth tone they stood for.
  vec3 albSmooth = texture2D(u_alb, nuv(n)).rgb;
  alb = mix(alb, albSmooth * 1.08, dith * (1.0 - floorW * 0.5));
  floorW *= 1.0 - dith;
  float spec = mix(fl2 ? 0.25 : b2.r, fl1 ? 0.25 : b1.r, aa);
  float gloss = mix(fl2 ? 0.3 : b2.g, fl1 ? 0.3 : b1.g, aa);
  float glow = mix(fl2 ? 0.0 : b2.b, fl1 ? 0.0 : b1.b, aa);
  float surf = floor((aa > 0.5 ? b1.a : b2.a) * 255.0 / 32.0 + 0.5);
  bool isSprite = (aa > 0.5 ? l1 : l2) > 3.5;
  if (isSprite) { spec = max(spec, 0.85); gloss = max(gloss, 0.85); }

  // ---- relief normal
  float bevel = u_params.y * 10.0;
  float d = 0.7;
  float hx = hMix(n + vec2(d, 0.0)) - hMix(n - vec2(d, 0.0));
  float hy = hMix(n + vec2(0.0, d)) - hMix(n - vec2(0.0, d));
  vec2 g = vec2(hx, hy) / (2.0 * d) * bevel;
  // Surface micro detail (new texture, not in the original).
  vec2 dn = vec2(0.0);
  float detail = 1.0;
  if (surf > 0.5 && surf < 1.5) { // brushed metal
    float br = noise(vec2(n.x * 0.5, n.y * 14.0)) * 0.6 + noise(vec2(n.x * 1.3, n.y * 31.0)) * 0.4;
    detail = 0.9 + 0.2 * br;
    dn.y += (br - 0.5) * 0.18;
  } else if (surf > 1.5 && surf < 2.5) { // stone
    float s = noise(n * 0.3) * 0.65 + noise(n * 0.75 + 7.0) * 0.35;
    float sx = noise((n + vec2(0.6, 0.0)) * 0.3) * 0.65 + noise((n + vec2(0.6, 0.0)) * 0.75 + 7.0) * 0.35;
    float sy = noise((n + vec2(0.0, 0.6)) * 0.3) * 0.65 + noise((n + vec2(0.0, 0.6)) * 0.75 + 7.0) * 0.35;
    detail = 0.86 + 0.28 * s;
    dn += vec2(sx - s, sy - s) * 1.4;
  } else if (surf > 2.5 && surf < 3.5) { // organic
    float warp = fbm(n * 0.25);
    float st = noise(vec2(n.x * 0.55 + warp * 3.0, n.y * 2.4));
    detail = 0.72 + 0.5 * st;
    dn += vec2(st - 0.5, 0.0) * 0.6;
  } else if (surf > 3.5 && surf < 4.5) { // chrome
    detail = 1.0;
  } else if (surf > 4.5) { // gem
    detail = 1.0;
  }
  g = mix(g, fn, floorW) + dn * (1.0 - floorW);
  vec3 N = normalize(vec3(-g, 1.0));

  // ---- lights
  vec3 L = normalize(vec3(-0.55, -0.7, 0.75));
  vec3 L2 = normalize(vec3(0.7, 0.6, 0.45));
  vec3 V = vec3(0.0, 0.0, 1.0);
  float diff = max(dot(N, L), 0.0);
  float shin = mix(10.0, 180.0, gloss);
  float specK = pow(max(dot(N, normalize(L + V)), 0.0), shin) * spec * (1.0 + 2.2 * gloss);
  float rimD = pow(max(dot(N, L2), 0.0), 2.0);
  float rimS = pow(max(dot(N, normalize(L2 + V)), 0.0), shin * 0.6) * spec;

  // Reflected studio lights (only on slopes: flat areas reflect the dark ceiling).
  vec3 R = reflect(vec3(0.0, 0.0, -1.0), N);
  float strip = smoothstep(0.18, 0.3, -R.y) * smoothstep(0.85, 0.55, -R.y) * smoothstep(0.9, 0.4, abs(R.x + 0.2));
  float window = smoothstep(0.35, 0.5, -R.x) * smoothstep(0.95, 0.7, -R.x) * smoothstep(0.6, 0.2, abs(R.y));
  float env = (strip * 1.1 + window * 0.6) * spec * (0.4 + 0.6 * gloss) * (1.0 - 0.85 * floorW);
  float sweep = 0.0; // removed: the moving light band was visual noise

  // ---- shadows and occlusion
  float hc = hS(n);
  float hcur = mix(hc, 0.0, floorW);
  vec2 Ld = normalize(vec2(-0.55, -0.7));
  float occ = 0.0;
  occ = max(occ, hS(n + Ld * 1.3) - hcur - 0.09);
  occ = max(occ, hS(n + Ld * 2.6) - hcur - 0.18);
  occ = max(occ, hS(n + Ld * 4.2) - hcur - 0.29);
  occ = max(occ, hS(n + Ld * 6.5) - hcur - 0.45);
  float shadow = 1.0 - u_params.z * clamp(occ * 3.5, 0.0, 1.0);
  float hw = texture2D(u_matW, nuv(n)).r;
  float ao = 1.0 - 0.75 * clamp((hw - hcur) * 1.8, 0.0, 1.0);

  // ---- compose
  bool metal = surf > 3.5 && surf < 4.5;
  vec3 diffAlb = alb * detail * (metal ? 0.35 : 1.0);
  vec3 tint = metal ? mix(vec3(1.0), alb * 1.4, 0.65) : vec3(1.0);
  vec3 col = diffAlb * (u_ambient + diff * u_key * 1.4 + rimD * u_rim * 0.6) * shadow * ao;
  col += (specK * u_key + rimS * u_rim * 0.8) * tint * shadow;
  col += env * u_env * tint * (metal ? 1.4 : 0.8);
  if (surf > 4.5) col += alb * spec * 0.18; // light inside glass and gems
  vec3 glowL = texture2D(u_glow, nuv(n)).rgb;
  float bloom = u_params.w * 2.0;
  col += glowL * bloom * (0.9 + floorW * 0.9);
  col += alb * glow * 1.5;

  // Filmic tone curve, a little extra saturation, soft vignette.
  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), 0.0, 1.0);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = clamp(mix(vec3(lum), col, 1.15), 0.0, 1.0);
  vec2 vq = (q - 0.5) * vec2(1.0, 1.1);
  float artCov = 0.0;
  // ---- painted artwork: shown where the live screen still matches the painting's baseline.
  if (u_artOn > 0.5) {
    vec2 a0 = floor(n - 0.5);
    vec2 at = n - 0.5 - a0;
    vec2 wa = artW(a0);
    vec2 wb = artW(a0 + vec2(1.0, 0.0));
    vec2 wc = artW(a0 + vec2(0.0, 1.0));
    vec2 wd = artW(a0 + vec2(1.0, 1.0));
    vec2 w = mix(mix(wa, wb, at.x), mix(wc, wd, at.x), at.y);
    artCov = max(artCov, max(w.x, w.y));
    // Sharpen the blend edge to about one display pixel.
    w = clamp((w - 0.5) * (0.5 / max(u_px, 0.05)) + 0.5, 0.0, 1.0) * step(0.001, w);
    vec4 rm = texture2D(u_remap, vec2((floor(n.y) + 0.5) / NAT.y, 0.5));
    if (rm.b > 0.5) {
      float by = floor(rm.r * 255.0 + 0.5) + 256.0 * floor(rm.g * 255.0 + 0.5) + fract(n.y);
      vec2 auv = (vec2(n.x, by) - u_artRect.xy) / u_artRect.zw;
      vec3 art = texture2D(u_art, clamp(auv, 0.0, 1.0)).rgb;
      // Live lights also glow over the painting.
      art += glowL * bloom * 0.35;
      col = mix(col, art, w.x);
      col = mix(col, art * 0.45, w.y * (1.0 - w.x));
    }
  }
  // Classic black stays pure black — material grain on it reads as noise or stars.
  vec4 livePx = texture2D(u_map, (n - 0.5) / NAT);
  if (artCov < 0.001 && livePx.b < 0.002 && idxOf(livePx) < 0.5) col = vec3(0.0);
  col *= 0.78 + 0.22 * smoothstep(0.85, 0.3, length(vq));
  gl_FragColor = vec4(col, 1.0);
}
`;

interface Target { tex: WebGLTexture; fb: WebGLFramebuffer }

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn('[hd] shader compile failed', gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

const hex3 = (hex: string): [number, number, number] => {
  const v = parseInt(hex.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};

export class HdRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private progs: Record<'mat' | 'glow' | 'alb' | 'blur' | 'final', WebGLProgram> | null = null;
  private mapTex: WebGLTexture | null = null;
  private lutTex: WebGLTexture | null = null;
  private targets: Record<'mat' | 'tmp' | 'matS' | 'matW' | 'glowSrc' | 'glow' | 'albSrc' | 'alb', Target> | null = null;
  private buffer: WebGLBuffer | null = null;
  private failed = false;
  private visible = false;
  private remapTex: WebGLTexture | null = null;
  private readonly remap = new Uint8Array(SCREEN_H * 4);
  /** Per theme: painting + baseline textures once both images are loaded. */
  private readonly art: ({ art: WebGLTexture; base: WebGLTexture } | 'loading' | 'failed' | undefined)[] = [];

  constructor(private readonly host: HTMLElement) {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:4;display:none;';
    canvas.setAttribute('aria-hidden', 'true');
    this.canvas = canvas;
    if (window.getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.appendChild(canvas);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.failed = true;
      this.setVisible(false);
    });
    this.init();
  }

  /** False when WebGL is not available (the classic picture is used instead). */
  get ok(): boolean {
    return !this.failed && this.gl !== null;
  }

  private init(): void {
    const gl = this.canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false });
    if (!gl) { this.failed = true; return; }
    const link = (fs: string): WebGLProgram | null => {
      const v = compile(gl, gl.VERTEX_SHADER, VS);
      const f = compile(gl, gl.FRAGMENT_SHADER, fs);
      if (!v || !f) return null;
      const p = gl.createProgram()!;
      gl.attachShader(p, v);
      gl.attachShader(p, f);
      gl.bindAttribLocation(p, 0, 'a_pos');
      gl.linkProgram(p);
      gl.deleteShader(v);
      gl.deleteShader(f);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        console.warn('[hd] link failed', gl.getProgramInfoLog(p));
        return null;
      }
      return p;
    };
    const mat = link(FS_MAT), glow = link(FS_GLOW), alb = link(FS_ALB), blur = link(FS_BLUR), fin = link(FS_FINAL);
    if (!mat || !glow || !alb || !blur || !fin) { this.failed = true; return; }
    this.progs = { mat, glow, alb, blur, final: fin };

    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const tex = (w: number, h: number, linear: boolean, data: Uint8Array | null): WebGLTexture => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return t;
    };
    this.mapTex = tex(SCREEN_W, SCREEN_H, false, null);
    this.remapTex = tex(SCREEN_H, 1, false, null);
    this.lutTex = tex(LUT_W, LUT_H, false, buildThemeLut());
    const target = (): Target => {
      const t = tex(SCREEN_W, SCREEN_H, true, null);
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { tex: t, fb };
    };
    this.targets = {
      mat: target(), tmp: target(), matS: target(), matW: target(), glowSrc: target(), glow: target(), albSrc: target(), alb: target(),
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.gl = gl;
  }

  setVisible(on: boolean): void {
    this.visible = on && this.ok;
    this.canvas.style.display = this.visible ? 'block' : 'none';
  }

  /** Starts loading the painting of a theme; returns its textures once ready. */
  private artFor(theme: number): { art: WebGLTexture; base: WebGLTexture } | null {
    const gl = this.gl;
    const cur = this.art[theme];
    if (cur && typeof cur === 'object') return cur;
    if (cur || !gl || !HD_ART[theme]) return null;
    // Needs 9 texture units (WebGL only guarantees 8; practically every GPU has 16+).
    if ((gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) as number) < 9) { this.art[theme] = 'failed'; return null; }
    this.art[theme] = 'loading';
    const load = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`[hd] cannot load ${src}`));
      img.src = src;
    });
    Promise.all([load(HD_ART[theme].art), load(HD_ART[theme].base)]).then(([art, base]) => {
      if (this.gl !== gl) return;
      const upload = (img: HTMLImageElement, linear: boolean) => {
        const t = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR : gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
        // The baseline stores exact byte values: no colour-space conversion.
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, linear ? gl.BROWSER_DEFAULT_WEBGL : gl.NONE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
        return t;
      };
      this.art[theme] = { art: upload(art, true), base: upload(base, false) };
    }).catch((e) => {
      console.warn(String(e));
      this.art[theme] = 'failed';
    });
    return null;
  }

  /**
   * @param map   ScreenRenderer.hdMap (384x272 RGBA: colour index, layer, sprite)
   * @param theme index into HD_THEMES
   */
  render(map: Uint8Array, theme: number, view: HdView, timeSec: number, lineKeys?: Int32Array): void {
    const gl = this.gl;
    const progs = this.progs;
    const T = this.targets;
    if (!gl || !progs || !T || this.failed) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = this.host.clientWidth || 1;
    const cssH = this.host.clientHeight || 1;
    const outW = Math.max(1, Math.round(cssW * dpr));
    const outH = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== outW || this.canvas.height !== outH) {
      this.canvas.width = outW;
      this.canvas.height = outH;
    }
    const row = Math.max(0, Math.min(HD_THEMES.length - 1, theme)) * LUT_ROWS;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.mapTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SCREEN_W, SCREEN_H, gl.RGBA, gl.UNSIGNED_BYTE, map);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);

    // Native passes.
    gl.viewport(0, 0, SCREEN_W, SCREEN_H);
    const native = (prog: WebGLProgram, out: Target) => {
      gl.useProgram(prog);
      gl.uniform1i(gl.getUniformLocation(prog, 'u_map'), 0);
      gl.uniform1i(gl.getUniformLocation(prog, 'u_lut'), 1);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_row'), row);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.fb);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    native(progs.mat, T.mat);
    native(progs.glow, T.glowSrc);
    native(progs.alb, T.albSrc);
    const blur = (src: Target, out: Target, dx: number, dy: number) => {
      gl.useProgram(progs.blur);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform1i(gl.getUniformLocation(progs.blur, 'u_src'), 2);
      gl.uniform2f(gl.getUniformLocation(progs.blur, 'u_dir'), dx / SCREEN_W, dy / SCREEN_H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.fb);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    // Wide blurs are chains of growing steps (each pass smooths enough for the next pass's tap
    // spacing), so the blocky source never shows through as a grid.
    const chain = (src: Target, out: Target, steps: readonly number[], sy = 1) => {
      steps.forEach((d, i) => { blur(i === 0 ? src : out, T.tmp, d, 0); blur(T.tmp, out, 0, d * sy); });
    };
    chain(T.mat, T.matS, [0.6]);
    chain(T.mat, T.matW, [1.0, 1.4]);
    chain(T.glowSrc, T.glow, [1.0, 1.5, 2.5, 4.0]);
    chain(T.albSrc, T.alb, [1.0, 1.2], 0.55);

    // Display pass.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, outW, outH);
    const p = progs.final;
    gl.useProgram(p);
    const u = (name: string) => gl.getUniformLocation(p, name);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, T.matS.tex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, T.matW.tex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, T.glow.tex);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, T.alb.tex);
    gl.uniform1i(u('u_alb'), 5);
    gl.uniform1i(u('u_map'), 0);
    gl.uniform1i(u('u_lut'), 1);
    gl.uniform1i(u('u_matS'), 2);
    gl.uniform1i(u('u_matW'), 3);
    gl.uniform1i(u('u_glow'), 4);
    gl.uniform1f(u('u_row'), row);
    gl.uniform2f(u('u_res'), outW, outH);
    const sx = outW / cssW, sy = outH / cssH;
    gl.uniform4f(u('u_rect'), view.x * sx, view.y * sy, view.width * sx, view.height * sy);
    gl.uniform4f(u('u_crop'), view.cropX, view.cropY, view.cropW, view.cropH);
    gl.uniform1f(u('u_px'), view.cropW / Math.max(1, view.width * sx));
    gl.uniform1f(u('u_time'), timeSec % 1000);
    const th = HD_THEMES[row / LUT_ROWS];
    gl.uniform3f(u('u_floorA'), ...hex3(th.floorA));
    gl.uniform3f(u('u_floorB'), ...hex3(th.floorB));
    gl.uniform3f(u('u_key'), ...hex3(th.key));
    gl.uniform3f(u('u_rim'), ...hex3(th.rim));
    gl.uniform3f(u('u_env'), ...hex3(th.env));
    gl.uniform4f(u('u_params'), (th.floor * 32) / 255, th.bevel / 10, th.shadow, th.bloom / 2);
    gl.uniform1f(u('u_ambient'), th.ambient);
    const ti = row / LUT_ROWS;
    const art = lineKeys ? this.artFor(ti) : null;
    gl.uniform1f(u('u_artOn'), art ? 1 : 0);
    // Sprites the painting replaces: the menu's logo animation and the starfields of the
    // highscores and the intro (gameplay sprites on the tables are never suppressed).
    gl.uniform1f(u('u_spriteMaxY'), HD_ART[ti].spriteMaxY);
    const rect = HD_ART[ti].rect;
    gl.uniform4f(u('u_artRect'), rect.x, rect.y, rect.width, rect.height);
    gl.uniform1i(u('u_art'), 6);
    gl.uniform1i(u('u_base'), 7);
    gl.uniform1i(u('u_remap'), 8);
    if (art && lineKeys) {
      buildLineRemap(HD_ART[ti], lineKeys, this.remap);
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D, this.remapTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SCREEN_H, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.remap);
      gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, art.art);
      gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, art.base);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  destroy(): void {
    const gl = this.gl;
    if (gl) {
      const lose = gl.getExtension('WEBGL_lose_context');
      lose?.loseContext();
    }
    this.canvas.remove();
    this.gl = null;
    this.progs = null;
    this.targets = null;
  }
}
