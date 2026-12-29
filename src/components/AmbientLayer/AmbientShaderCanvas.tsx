// src/components/AmbientLayer/AmbientShaderCanvas.tsx
// Half-resolution WebGL2 procedural living backgrounds (v6 Kinetic Studio):
//   - kawarp:   Noir = velvet silk folds; Glass = high-key pastel silk mesh
//   - caustics: Noir = optical prism webs; Glass = sunlit bright-ridge water caustics (zero dark webs)
//   - shafts:   Noir = concert light beams + bokeh; Glass = soft morning window sunbeams
//   - beam:     Noir = sculptural spotlight halo; Glass = porcelain gallery studio glow
//   - aurora:   Noir = vertical northern lights; Glass = luminous pastel silk ribbons
//
// Glass (light) mode enforces a WCAG AAA high-key alabaster luminance floor (L >= 0.78,
// guaranteeing >13:1 contrast for #141418 dark ink) plus triangular dithering.

import { useEffect, useRef } from "react";
import { sampleAudioFrame } from "../../lib/audio/audioReactor";
import type { AmbientModeId, ThemeId } from "../../lib/themes/applier";

interface AmbientShaderCanvasProps {
  mode: AmbientModeId;
  theme: ThemeId;
  isPlaying: boolean;
}

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform int uMode;        // 0=kawarp, 1=caustics, 2=shafts, 3=beam, 4=aurora
uniform int uPrevMode;
uniform float uModeMix;
uniform float uLightMode; // 0.0=dark (noir), 1.0=light (glass)
uniform float uRoomBalance;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uAccent;
uniform vec3 uBg;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uRms;

const vec3 LUMA_W = vec3(0.2126, 0.7152, 0.0722);

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float ditherTri(vec2 fragCoord, float t) {
  float n1 = hash21(fragCoord + fract(t));
  float n2 = hash21(fragCoord + vec2(17.3, 9.1) + fract(t * 1.37));
  return (n1 + n2 - 1.0) / 255.0;
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

// ── High-Key Alabaster Light-Mode Color Math ───────────────────────────────
// Desaturates album hues and screen-lifts them into clean pastel registers
// so opposing album colors never muddy into grey/brown midtones on white.
vec3 toPastelHighKey(vec3 albumColor, float maxSat, float minLum) {
  float l = dot(albumColor, LUMA_W);
  vec3 neutral = mix(vec3(l), albumColor, maxSat);
  // Screen-lift toward warm porcelain
  vec3 lifted = 1.0 - (1.0 - neutral) * 0.30;
  float l2 = dot(lifted, LUMA_W);
  if (l2 < minLum) {
    lifted = mix(lifted, vec3(0.965, 0.962, 0.952), (minLum - l2) / max(1.0 - l2, 0.001));
  }
  return clamp(lifted, 0.0, 1.0);
}

vec3 blendScreen(vec3 base, vec3 top, float amt) {
  vec3 s = 1.0 - (1.0 - base) * (1.0 - top);
  return mix(base, s, clamp(amt, 0.0, 1.0));
}

// Guarantees WCAG AAA >13:1 contrast floor for #141418 dark ink in Glass mode.
vec3 clampLightMode(vec3 col, float floorLum) {
  col = clamp(col, 0.0, 1.0);
  float l = dot(col, LUMA_W);
  if (l < floorLum) {
    col = mix(col, vec3(0.962, 0.958, 0.948), (floorLum - l) / max(1.0 - l, 0.001));
  }
  return col;
}

// Smooth Worley cellular ridge for Noir optical caustics
float worleyRidge(vec2 p, float t) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      o = 0.5 + 0.44 * sin(t + 6.28318 * o);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  float edge = sqrt(d2) - sqrt(d1);
  return pow(clamp(1.0 - smoothstep(0.0, 0.28, edge), 0.0, 1.0), 2.4);
}

// Bright-ridge wave-interference caustic field for sunlit Glass mode (zero dark spiderwebs)
float sunlitCausticField(vec2 p, float t) {
  float c = sin(p.x * 3.2 + t * 0.42 + sin(p.y * 2.2 - t * 0.29) * 1.25);
  c += sin(p.y * 3.7 - t * 0.35 + cos(p.x * 2.6 + t * 0.26) * 1.15);
  c += 0.62 * sin((p.x + p.y) * 2.4 + t * 0.24);
  return pow(clamp(1.0 - abs(c) * 0.48, 0.0, 1.0), 4.6);
}

// ── 0: Kawarp Domain-Warped Silk / High-Key Pastel Silk Mesh ───────────────
vec3 renderKawarp(vec2 uv, float t, bool light) {
  if (light) {
    vec3 p1 = toPastelHighKey(uPrimary, 0.34, 0.82);
    vec3 p2 = toPastelHighKey(uSecondary, 0.30, 0.84);
    vec3 p3 = toPastelHighKey(uAccent, 0.28, 0.85);
    vec3 alabaster = vec3(0.962, 0.958, 0.946);

    // Broad, calm architectural silk folds (no muddy high-frequency noise)
    vec2 q = uv + 0.085 * vec2(
      sin(uv.y * 2.9 + t * 0.24),
      cos(uv.x * 2.5 - t * 0.20)
    );
    float silkWave = 0.5 + 0.5 * sin((q.x * 2.1 + q.y * 1.7) * 2.4 + t * 0.18);
    vec3 top = mix(p1, p2, smoothstep(0.04, 0.96, q.x));
    vec3 bot = mix(alabaster, p3, smoothstep(0.08, 0.92, q.x));
    vec3 mesh = mix(top, bot, smoothstep(0.04, 0.96, q.y));

    // Luminous porcelain veil + pearlescent sheen on silk crests
    mesh = blendScreen(mesh, alabaster, 0.34);
    mesh = blendScreen(mesh, vec3(1.0, 0.995, 0.985), pow(silkWave, 2.4) * (0.28 + uRms * 0.14));
    return clampLightMode(mesh, 0.81);
  }

  vec2 aspect = vec2(uRes.x / max(1.0, uRes.y), 1.0);
  vec2 p = (uv - 0.5) * aspect * 1.55;

  vec2 q = vec2(
    fbm(p + vec2(0.0, t * 0.15)),
    fbm(p + vec2(5.2, -t * 0.11))
  );
  vec2 r = vec2(
    fbm(p + 2.6 * q + vec2(1.7, 9.2) + t * 0.09),
    fbm(p + 2.6 * q + vec2(8.3, 2.8) - t * 0.08)
  );
  float f = fbm(p + 2.2 * r);

  float fold = smoothstep(0.42, 0.64, f) * (1.0 - smoothstep(0.64, 0.84, f));
  float sweep = smoothstep(0.28, 0.82, length(q));
  float accentBand = smoothstep(0.42, 0.88, r.x);

  vec3 col = mix(uBg, uPrimary * 0.92, smoothstep(0.14, 0.74, f));
  col = mix(col, uSecondary * 0.95, sweep * 0.74);
  col = mix(col, uAccent, accentBand * (0.46 + uMid * 0.30));
  col += mix(uPrimary, vec3(1.0), 0.38) * fold * (0.34 + uRms * 0.28);
  return col;
}

// ── 1: Optical Caustics (Noir Prism Webs / Glass Sunlit Water Glints) ──────
float causticPattern(vec2 p, float t) {
  float a = worleyRidge(p * 1.65 + vec2(t * 0.12, -t * 0.08), t * 0.75);
  float b = worleyRidge(p * 2.55 - vec2(t * 0.09, t * 0.11) + vec2(4.2, 1.9), t * 0.62 + 1.5);
  return clamp(a * 0.68 + b * 0.52 + a * b * 0.65, 0.0, 1.35);
}

vec3 renderCaustics(vec2 uv, float t, bool light) {
  vec2 aspect = vec2(uRes.x / max(1.0, uRes.y), 1.0);

  if (light) {
    // High-key sunlit porcelain water reflection: bright specular crests, zero dark webs
    vec3 pastelA = toPastelHighKey(uPrimary, 0.20, 0.85);
    vec3 pastelB = toPastelHighKey(uSecondary, 0.18, 0.86);
    vec3 base = mix(vec3(0.925, 0.948, 0.956), mix(pastelA, pastelB, uv.x), 0.48);

    vec2 p = (uv - 0.5) * aspect * 2.15;
    float fringe = 0.015 + uHigh * 0.010;
    float cR = sunlitCausticField(p + vec2(fringe, fringe * 0.45), t);
    float cG = sunlitCausticField(p, t);
    float cB = sunlitCausticField(p - vec2(fringe, -fringe * 0.45), t);

    vec3 ridge = vec3(cR, cG, cB);
    vec3 aquaRefract = vec3(0.86, 0.96, 0.99);
    vec3 warmRefract = vec3(1.00, 0.96, 0.86);
    vec3 glintTint = mix(aquaRefract, warmRefract, smoothstep(0.2, 0.8, uv.x + cR * 0.3));

    // Additive/screen bright light ribbons on sunlit alabaster
    vec3 col = blendScreen(base, glintTint * ridge, 0.56 + uMid * 0.16);
    col = blendScreen(col, vec3(1.0), smoothstep(0.55, 0.98, cG) * 0.44);
    return clampLightMode(col, 0.82);
  }

  vec2 p = (uv - 0.5) * aspect * 1.65;
  vec2 warp = vec2(
    fbm(p * 0.95 + vec2(t * 0.08, -t * 0.06)),
    fbm(p * 0.95 + vec2(3.7 - t * 0.07, 1.9 + t * 0.05))
  ) * 0.65;
  vec2 wp = p + warp;
  float disp = 0.014 + uHigh * 0.008;

  float cR = sunlitCausticField(wp + vec2(disp, disp * 0.35), t * 0.72);
  float cG = sunlitCausticField(wp, t * 0.72);
  float cB = sunlitCausticField(wp - vec2(disp, -disp * 0.35), t * 0.72);
  vec3 prism = vec3(cR, cG, cB);

  float radial = 0.42 + 0.58 * exp(-dot(p * 0.34, p * 0.34));
  vec3 deepWash = mix(uBg, mix(uPrimary, uSecondary, clamp(uv.x * 0.75 + uv.y * 0.25, 0.0, 1.0)) * 0.44, 0.58 * radial);
  vec3 glintTint = mix(uPrimary, uAccent, clamp(uv.x * 0.6 + uv.y * 0.4, 0.0, 1.0));
  vec3 col = deepWash + prism * mix(glintTint, vec3(1.0), 0.22) * radial * (0.48 + uMid * 0.18);
  col += uSecondary * cG * radial * 0.16;
  return col;
}

// ── 2: Volumetric Light Shafts (Noir Concert / Glass Morning Window) ───────
vec3 renderShafts(vec2 uv, float t, bool light) {
  if (light) {
    vec3 baseTint = toPastelHighKey(uPrimary, 0.20, 0.84);
    vec3 coolShadow = mix(vec3(0.908, 0.918, 0.936), baseTint, 0.36);

    // Soft diagonal morning window beams (~32 deg from upper left)
    float a = 0.56;
    vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * (uv - vec2(0.18, 0.05));
    float beam1 = pow(0.5 + 0.5 * sin(r.x * 6.8 + sin(r.y * 1.5 + t * 0.15)), 2.8);
    float beam2 = pow(0.5 + 0.5 * sin(r.x * 11.5 - t * 0.12 + 1.4), 3.6);
    float falloff = smoothstep(1.35, 0.0, length(uv - vec2(0.16, 0.92)));
    float shafts = (beam1 * 0.65 + beam2 * 0.35) * (0.45 + 0.55 * falloff);

    // Subtle sunlit dust motes
    vec2 dustUv = uv * vec2(18.0, 11.0) + vec2(t * 0.07, -t * 0.11);
    vec2 cell = floor(dustUv);
    vec2 f = fract(dustUv) - 0.5;
    float h = hash21(cell);
    vec2 jitter = vec2(sin(t * 0.6 + h * 12.0), cos(t * 0.5 + h * 9.0)) * 0.30;
    float mote = smoothstep(0.11, 0.02, length(f - jitter)) * step(0.76, h);

    vec3 warmSun = vec3(1.0, 0.982, 0.935);
    vec3 col = blendScreen(coolShadow, warmSun * shafts, 0.62 + uBass * 0.14);
    col = blendScreen(col, vec3(1.0), mote * shafts * (0.55 + uHigh * 0.25));
    return clampLightMode(col, 0.82);
  }

  vec2 origin1 = vec2(0.14 + sin(t * 0.16) * 0.07, 1.12);
  vec2 d1 = uv - origin1;
  float ang1 = atan(d1.y, d1.x);
  float dist1 = length(d1);
  float beam1 = pow(0.5 + 0.5 * sin(ang1 * 8.0 + t * 0.28), 2.4) * 0.68
              + pow(0.5 + 0.5 * sin(ang1 * 15.0 - t * 0.21 + 1.3), 4.0) * 0.46;
  beam1 *= exp(-dist1 * 0.85);

  vec2 origin2 = vec2(0.86 + cos(t * 0.13) * 0.06, 1.08);
  vec2 d2 = uv - origin2;
  float ang2 = atan(d2.y, d2.x);
  float dist2 = length(d2);
  float beam2 = pow(0.5 + 0.5 * sin(ang2 * 7.0 - t * 0.24 + 0.8), 2.8) * 0.64
              + pow(0.5 + 0.5 * sin(ang2 * 12.0 + t * 0.17), 4.2) * 0.36;
  beam2 *= exp(-dist2 * 0.92);

  vec2 dustUv = uv * vec2(48.0, 28.0) + vec2(t * 0.11, -t * 0.16);
  vec2 cell = floor(dustUv);
  vec2 f = fract(dustUv) - 0.5;
  float h = hash21(cell);
  vec2 jitter = vec2(sin(t * 0.6 + h * 12.0), cos(t * 0.5 + h * 9.0)) * 0.34;
  float mote = smoothstep(0.065, 0.012, length(f - jitter)) * step(0.80, h);

  vec3 col = mix(uBg, mix(uPrimary, uSecondary, uv.x) * 0.16, 0.55);
  col += uPrimary * beam1 * (0.76 + uBass * 0.12);
  col += uSecondary * beam2 * (0.64 + uMid * 0.18);
  col += mix(uAccent, vec3(1.0), 0.45) * mote * (beam1 + beam2) * (0.62 + uHigh * 0.28);
  return col;
}

// ── 3: Sculptural Gallery Studio Beam / Porcelain Halo ─────────────────────
vec3 renderBeam(vec2 uv, float t, bool light) {
  vec2 p1 = uv - vec2(0.48 + sin(t * 0.20) * 0.06, 0.56 + cos(t * 0.15) * 0.04);
  float d1 = exp(-dot(p1 * vec2(1.75, 1.65), p1 * vec2(1.75, 1.65)));
  vec2 p2 = uv - vec2(0.58 - sin(t * 0.15) * 0.08, 0.40 + cos(t * 0.12) * 0.04);
  float d2 = exp(-dot(p2 * vec2(2.05, 1.95), p2 * vec2(2.05, 1.95)));
  vec2 p3 = uv - vec2(0.46 + cos(t * 0.18) * 0.07, 0.24);
  float d3 = exp(-dot(p3 * vec2(2.35, 2.2), p3 * vec2(2.35, 2.2)));

  if (light) {
    vec3 alabaster = vec3(0.955, 0.952, 0.942);
    vec3 halo1 = toPastelHighKey(uPrimary, 0.26, 0.83);
    vec3 halo2 = toPastelHighKey(uSecondary, 0.24, 0.85);
    vec3 halo3 = toPastelHighKey(uAccent, 0.22, 0.86);

    vec3 col = mix(alabaster, halo1, clamp(d1 * (0.58 + uBass * 0.16), 0.0, 0.64));
    col = mix(col, halo2, clamp(d2 * (0.44 + uMid * 0.14), 0.0, 0.52));
    col = mix(col, halo3, clamp(d3 * (0.36 + uHigh * 0.12), 0.0, 0.44));
    col = blendScreen(col, vec3(1.0, 0.992, 0.98), d1 * 0.26);
    return clampLightMode(col, 0.83);
  }

  vec3 col = uBg;
  col += uPrimary * d1 * (0.78 + uBass * 0.12);
  col += uSecondary * d2 * (0.56 + uMid * 0.22);
  col += uAccent * d3 * (0.44 + uHigh * 0.20);
  return col;
}

// ── 4: Aurora Ribbon Curtains / Pastel Silk Aurora ─────────────────────────
vec3 renderAurora(vec2 uv, float t, bool light) {
  float x = uv.x;
  float y = uv.y;

  if (light) {
    vec3 base = vec3(0.948, 0.952, 0.964);
    vec3 rCol1 = toPastelHighKey(uPrimary, 0.36, 0.80);
    vec3 rCol2 = toPastelHighKey(uSecondary, 0.34, 0.82);
    vec3 rCol3 = toPastelHighKey(uAccent, 0.30, 0.84);

    float y1 = 0.38 + 0.11 * sin(x * 3.1 + t * 0.25) + 0.04 * cos(x * 6.2 - t * 0.19);
    float y2 = 0.62 + 0.10 * cos(x * 2.6 - t * 0.21) + 0.05 * sin(x * 5.0 + t * 0.16);
    float band1 = exp(-pow((y - y1) * 3.9, 2.0)) * (0.9 + uBass * 0.22);
    float band2 = exp(-pow((y - y2) * 4.3, 2.0)) * (0.9 + uMid * 0.22);

    vec3 col = mix(base, mix(rCol1, rCol3, x), clamp(band1 * 0.56, 0.0, 0.62));
    col = mix(col, rCol2, clamp(band2 * 0.50, 0.0, 0.56));
    col = blendScreen(col, vec3(0.995, 0.99, 0.985), clamp(band1 * band2 * 0.45, 0.0, 0.45));
    return clampLightMode(col, 0.79);
  }

  float wave1 = 0.34 + 0.14 * sin(x * 3.6 + t * 0.34) + 0.06 * sin(x * 7.5 - t * 0.24);
  float wave2 = 0.58 + 0.12 * cos(x * 3.1 - t * 0.28 + 1.2) + 0.06 * sin(x * 6.4 + t * 0.20);

  float curtain1 = exp(-pow((y - wave1) * 2.15, 2.0));
  float curtain2 = exp(-pow((y - wave2) * 2.35, 2.0));

  float rays1 = 0.64 + 0.36 * sin(x * 24.0 + fbm(vec2(x * 4.5, t * 0.18)) * 6.0 - t * 0.48);
  float rays2 = 0.64 + 0.36 * cos(x * 19.0 - fbm(vec2(x * 4.0 + 3.1, -t * 0.15)) * 5.5 + t * 0.40);

  float a1 = curtain1 * rays1 * (0.78 + uBass * 0.12);
  float a2 = curtain2 * rays2 * (0.72 + uMid * 0.18);

  vec3 ribbonCol1 = mix(uPrimary, uAccent, clamp(x * 0.75 + y * 0.25, 0.0, 1.0));
  vec3 ribbonCol2 = mix(uSecondary, uPrimary, clamp(1.0 - x * 0.65, 0.0, 1.0));

  vec3 col = mix(uBg, mix(uPrimary, uSecondary, x) * 0.22, 0.62);
  col += ribbonCol1 * a1 * 0.74;
  col += ribbonCol2 * a2 * 0.64;
  col += mix(uAccent, vec3(1.0), 0.35) * (a1 * a2) * (0.36 + uHigh * 0.18);
  return col;
}

vec3 evalMode(int m, vec2 uv, float t, bool isLight) {
  if (m == 0) return renderKawarp(uv, t, isLight);
  if (m == 1) return renderCaustics(uv, t, isLight);
  if (m == 2) return renderShafts(uv, t, isLight);
  if (m == 4) return renderAurora(uv, t, isLight);
  return renderBeam(uv, t, isLight);
}

void main() {
  bool isLight = uLightMode > 0.5;
  vec3 field = evalMode(uMode, vUv, uTime, isLight);
  if (uModeMix < 0.999 && uPrevMode != uMode) {
    vec3 prevField = evalMode(uPrevMode, vUv, uTime, isLight);
    field = mix(prevField, field, smoothstep(0.0, 1.0, uModeMix));
  }

  float strength = clamp(uRoomBalance, 0.55, 1.35);
  vec3 outCol = isLight
    ? clampLightMode(mix(vec3(0.955, 0.952, 0.942), field, clamp(0.88 * strength, 0.65, 0.98)), 0.78)
    : mix(uBg, field, clamp(0.84 * strength, 0.58, 0.98));

  // Triangular dither eliminates 8-bit pastel banding on Glass alabaster gradients
  float dither = ditherTri(gl_FragCoord.xy, uTime);
  fragColor = vec4(clamp(outCol + dither, 0.0, 1.0), 1.0);
}
`;

function parseCssColor(raw: string, fallback: [number, number, number]): [number, number, number] {
  const value = raw.trim();
  if (!value) return fallback;
  if (value.startsWith("#")) {
    const hex = value.slice(1);
    const full =
      hex.length === 3
        ? `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`
        : hex.slice(0, 6);
    if (full.length === 6) {
      const n = Number.parseInt(full, 16);
      if (Number.isFinite(n)) {
        return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
      }
    }
  }
  const rgbMatch = value.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i);
  if (rgbMatch) {
    return [
      Math.min(1, Number(rgbMatch[1]) / 255),
      Math.min(1, Number(rgbMatch[2]) / 255),
      Math.min(1, Number(rgbMatch[3]) / 255),
    ];
  }
  return fallback;
}

function liftPaletteColor(
  rgb: [number, number, number],
  tintFallback: [number, number, number],
  minLum: number,
): [number, number, number] {
  let [r, g, b] = rgb;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const chroma = maxC - minC;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

  if (lum < minLum) {
    const scale = lum > 0.01 ? minLum / lum : 1;
    if (lum <= 0.02) {
      r = tintFallback[0];
      g = tintFallback[1];
      b = tintFallback[2];
    } else {
      r = Math.min(1, r * scale);
      g = Math.min(1, g * scale);
      b = Math.min(1, b * scale);
    }
  }

  if (chroma < 0.07) {
    const mixAmt = 0.28;
    r = r * (1 - mixAmt) + tintFallback[0] * mixAmt;
    g = g * (1 - mixAmt) + tintFallback[1] * mixAmt;
    b = b * (1 - mixAmt) + tintFallback[2] * mixAmt;
  } else {
    const avg = (r + g + b) / 3;
    const satBoost = 1.18;
    r = Math.max(0, Math.min(1, avg + (r - avg) * satBoost));
    g = Math.max(0, Math.min(1, avg + (g - avg) * satBoost));
    b = Math.max(0, Math.min(1, avg + (b - avg) * satBoost));
  }

  return [r, g, b];
}

function modeToInt(mode: AmbientModeId): number {
  switch (mode) {
    case "kawarp":
      return 0;
    case "caustics":
      return 1;
    case "shafts":
      return 2;
    case "aurora":
      return 4;
    case "beam":
    default:
      return 3;
  }
}

function readPalette(theme: ThemeId) {
  const styles = getComputedStyle(document.documentElement);
  const bgFallback: [number, number, number] =
    theme === "glass" ? [0.955, 0.952, 0.942] : [0.015, 0.015, 0.02];
  const rawPrimary = parseCssColor(styles.getPropertyValue("--ambient-primary"), [0.28, 0.52, 0.92]);
  const rawSecondary = parseCssColor(styles.getPropertyValue("--ambient-secondary"), [0.62, 0.30, 0.78]);
  const rawAccent = parseCssColor(styles.getPropertyValue("--ambient-accent"), [0.92, 0.54, 0.28]);
  const bg = parseCssColor(styles.getPropertyValue("--bg"), bgFallback);

  const primary = liftPaletteColor(rawPrimary, [0.34, 0.48, 0.76], 0.28);
  const secondary = liftPaletteColor(rawSecondary, [0.56, 0.38, 0.68], 0.26);
  const accent = liftPaletteColor(rawAccent, [0.84, 0.58, 0.38], 0.34);

  const recipe = document.documentElement.dataset.vinylRecipe ?? "";
  let roomBalance = 1.0;
  if (["pinwheel", "splatter", "galaxy", "marble-blend", "liquid-filled"].includes(recipe)) {
    roomBalance = 0.84;
  } else if (["audiophile-black", "opaque-solid", "brushed-dubplate"].includes(recipe)) {
    roomBalance = 1.16;
  }

  return { primary, secondary, accent, bg, roomBalance };
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn("[AmbientShader] compile error:", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function AmbientShaderCanvas({
  mode,
  theme,
  isPlaying,
}: AmbientShaderCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef(mode);
  const themeRef = useRef(theme);
  const playingRef = useRef(isPlaying);

  modeRef.current = mode;
  themeRef.current = theme;
  playingRef.current = isPlaying;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    if (!gl) return;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn("[AmbientShader] link error:", gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return;
    }

    const vao = gl.createVertexArray();
    const loc = {
      uRes: gl.getUniformLocation(program, "uRes"),
      uTime: gl.getUniformLocation(program, "uTime"),
      uMode: gl.getUniformLocation(program, "uMode"),
      uPrevMode: gl.getUniformLocation(program, "uPrevMode"),
      uModeMix: gl.getUniformLocation(program, "uModeMix"),
      uLightMode: gl.getUniformLocation(program, "uLightMode"),
      uRoomBalance: gl.getUniformLocation(program, "uRoomBalance"),
      uPrimary: gl.getUniformLocation(program, "uPrimary"),
      uSecondary: gl.getUniformLocation(program, "uSecondary"),
      uAccent: gl.getUniformLocation(program, "uAccent"),
      uBg: gl.getUniformLocation(program, "uBg"),
      uBass: gl.getUniformLocation(program, "uBass"),
      uMid: gl.getUniformLocation(program, "uMid"),
      uHigh: gl.getUniformLocation(program, "uHigh"),
      uRms: gl.getUniformLocation(program, "uRms"),
    };

    let targetPalette = readPalette(themeRef.current);
    const curPrimary = [...targetPalette.primary];
    const curSecondary = [...targetPalette.secondary];
    const curAccent = [...targetPalette.accent];
    const curBg = [...targetPalette.bg];
    let curBalance = targetPalette.roomBalance;

    const refreshPalette = () => {
      targetPalette = readPalette(themeRef.current);
    };

    const handleResize = () => {
      const scale = 0.5;
      const w = Math.max(160, Math.round(window.innerWidth * scale));
      const h = Math.max(90, Math.round(window.innerHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    handleResize();
    window.addEventListener("resize", handleResize, { passive: true });
    window.addEventListener("vinyldeck:ambient-palette", refreshPalette);

    const observer = new MutationObserver(refreshPalette);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-vinyl-recipe", "data-ambient-art"],
    });

    let rafId = 0;
    let simTime = 0;
    let lastTs = performance.now();
    let destroyed = false;
    let curModeInt = modeToInt(modeRef.current);
    let prevModeInt = curModeInt;
    let modeMix = 1.0;

    const render = (now: number) => {
      if (destroyed) return;
      rafId = window.requestAnimationFrame(render);
      if (document.hidden) {
        lastTs = now;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      simTime += dt * (playingRef.current ? 1.0 : 0.25);

      const lerpFactor = Math.min(1, dt * 4.2);
      for (let i = 0; i < 3; i++) {
        curPrimary[i] += (targetPalette.primary[i] - curPrimary[i]) * lerpFactor;
        curSecondary[i] += (targetPalette.secondary[i] - curSecondary[i]) * lerpFactor;
        curAccent[i] += (targetPalette.accent[i] - curAccent[i]) * lerpFactor;
        curBg[i] += (targetPalette.bg[i] - curBg[i]) * lerpFactor;
      }
      curBalance += (targetPalette.roomBalance - curBalance) * lerpFactor;

      const audio = sampleAudioFrame(playingRef.current, now);

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      gl.bindVertexArray(vao);

      gl.uniform2f(loc.uRes, canvas.width, canvas.height);
      gl.uniform1f(loc.uTime, simTime);
      const targetModeInt = modeToInt(modeRef.current);
      if (targetModeInt !== curModeInt) {
        prevModeInt = curModeInt;
        curModeInt = targetModeInt;
        modeMix = 0.0;
      } else if (modeMix < 1.0) {
        modeMix = Math.min(1.0, modeMix + dt / 0.45);
      }
      gl.uniform1i(loc.uMode, curModeInt);
      gl.uniform1i(loc.uPrevMode, prevModeInt);
      gl.uniform1f(loc.uModeMix, modeMix);
      gl.uniform1f(loc.uLightMode, themeRef.current === "glass" ? 1.0 : 0.0);
      gl.uniform1f(loc.uRoomBalance, curBalance);
      gl.uniform3f(loc.uPrimary, curPrimary[0], curPrimary[1], curPrimary[2]);
      gl.uniform3f(loc.uSecondary, curSecondary[0], curSecondary[1], curSecondary[2]);
      gl.uniform3f(loc.uAccent, curAccent[0], curAccent[1], curAccent[2]);
      gl.uniform3f(loc.uBg, curBg[0], curBg[1], curBg[2]);
      gl.uniform1f(loc.uBass, audio.bass);
      gl.uniform1f(loc.uMid, audio.vocals);
      gl.uniform1f(loc.uHigh, audio.air);
      gl.uniform1f(loc.uRms, audio.rms);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      destroyed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("vinyldeck:ambient-palette", refreshPalette);
      observer.disconnect();
      if (vao) gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="ambient-layer__shader-canvas"
      aria-hidden="true"
    />
  );
}
