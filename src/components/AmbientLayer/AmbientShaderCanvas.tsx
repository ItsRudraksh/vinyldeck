// src/components/AmbientLayer/AmbientShaderCanvas.tsx
// Half-resolution WebGL2 procedural living backgrounds (v5 Optical & Kinetic):
//   - kawarp:   domain-warped velvet silk folds with luminous crests
//   - caustics: dual-layer Worley optical prism webs with RGB dispersion (zero singularities)
//   - shafts:   bold volumetric diagonal studio/concert light beams + bokeh dust motes
//   - beam:     sculptural gallery spotlight halo with warm/cool rim
//   - aurora:   sweeping vertical northern-lights curtains driven by live WASAPI audio
//
// Features dedicated Noir (emissive obsidian) and Glass (gallery pigment wash, zero
// white-clipping) compositing plus a perceptual luminance/chroma floor for dark art.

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

// Smooth Worley cellular ridge for artifact-free optical caustics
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

// ── 0: Kawarp Domain-Warped Velvet Silk ────────────────────────────────────
vec3 renderKawarp(vec2 uv, float t, bool light) {
  vec2 aspect = vec2(uRes.x / max(1.0, uRes.y), 1.0);
  vec2 p = (uv - 0.5) * aspect * (1.55 / (1.0 + uBass * 0.16));

  vec2 q = vec2(
    fbm(p + vec2(0.0, t * 0.15)),
    fbm(p + vec2(5.2, -t * 0.11))
  );
  vec2 r = vec2(
    fbm(p + 2.6 * q + vec2(1.7, 9.2) + t * 0.09),
    fbm(p + 2.6 * q + vec2(8.3, 2.8) - t * 0.08)
  );
  float f = fbm(p + 2.2 * r);

  // Silk fold contour crest
  float fold = smoothstep(0.42, 0.64, f) * (1.0 - smoothstep(0.64, 0.84, f));
  float sweep = smoothstep(0.28, 0.82, length(q));
  float accentBand = smoothstep(0.42, 0.88, r.x);

  if (light) {
    vec3 wash = uBg;
    wash = mix(wash, mix(uBg, uPrimary, 0.48), smoothstep(0.18, 0.78, f));
    wash = mix(wash, mix(uBg, uSecondary, 0.44), sweep * 0.68);
    wash = mix(wash, mix(uBg, uAccent, 0.46), accentBand * (0.45 + uMid * 0.25));
    // Luminous pearlescent silk ridge
    wash = mix(wash, vec3(1.0), fold * (0.28 + uRms * 0.18));
    return wash;
  }

  vec3 col = mix(uBg, uPrimary * 0.92, smoothstep(0.14, 0.74, f));
  col = mix(col, uSecondary * 0.95, sweep * 0.74);
  col = mix(col, uAccent, accentBand * (0.46 + uMid * 0.30));
  col += mix(uPrimary, vec3(1.0), 0.38) * fold * (0.34 + uRms * 0.28);
  return col;
}

// ── 1: Dual-Layer Optical Prism Caustics (Zero Blotches) ───────────────────
float causticPattern(vec2 p, float t) {
  float a = worleyRidge(p * 1.65 + vec2(t * 0.12, -t * 0.08), t * 0.75);
  float b = worleyRidge(p * 2.55 - vec2(t * 0.09, t * 0.11) + vec2(4.2, 1.9), t * 0.62 + 1.5);
  return clamp(a * 0.68 + b * 0.52 + a * b * 0.65, 0.0, 1.35);
}

vec3 renderCaustics(vec2 uv, float t, bool light) {
  vec2 aspect = vec2(uRes.x / max(1.0, uRes.y), 1.0);
  vec2 p = (uv - 0.5) * aspect * 2.25;
  float disp = 0.026 + uHigh * 0.028;

  float cR = causticPattern(p + vec2(disp, disp * 0.4), t * 0.75);
  float cG = causticPattern(p, t * 0.75);
  float cB = causticPattern(p - vec2(disp, -disp * 0.4), t * 0.75);
  vec3 prism = vec3(cR, cG, cB);

  float radial = 0.38 + 0.62 * exp(-dot(p * 0.34, p * 0.34));
  vec3 tint = mix(uPrimary, uAccent, clamp(uv.x * 0.65 + uv.y * 0.35, 0.0, 1.0));

  if (light) {
    vec3 base = mix(uBg, mix(uPrimary, uSecondary, uv.x), 0.22 * radial);
    vec3 webTint = mix(uSecondary, uPrimary, uv.y);
    // Crisp colorful refracted ribbons against alabaster
    vec3 col = mix(base, webTint * 0.78, clamp(cG * 0.46 * radial, 0.0, 0.62));
    // Chromatic prism edge glint
    col += (prism - vec3(cG)) * 0.55 * radial;
    col = mix(col, vec3(1.0), smoothstep(0.62, 1.15, cG) * 0.42 * radial);
    return col;
  }

  vec3 base = mix(uBg, mix(uPrimary, uSecondary, uv.x) * 0.45, 0.42 * radial);
  vec3 col = base + prism * mix(tint, vec3(1.0), 0.25) * radial * (0.72 + uMid * 0.42);
  col += uSecondary * cG * radial * 0.26;
  return col;
}

// ── 2: Volumetric Concert / Studio Light Shafts + Bokeh Dust ───────────────
vec3 renderShafts(vec2 uv, float t, bool light) {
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

  // Drifting sunlit micro-dust motes
  vec2 dustUv = uv * vec2(20.0, 12.0) + vec2(t * 0.09, -t * 0.14);
  vec2 cell = floor(dustUv);
  vec2 f = fract(dustUv) - 0.5;
  float h = hash21(cell);
  vec2 jitter = vec2(sin(t * 0.7 + h * 12.0), cos(t * 0.6 + h * 9.0)) * 0.32;
  float mote = smoothstep(0.12, 0.015, length(f - jitter)) * step(0.72, h);

  if (light) {
    vec3 col = mix(uBg, mix(uPrimary, uSecondary, uv.x), 0.14);
    col = mix(col, mix(uBg, uPrimary, 0.58), clamp(beam1 * (0.72 + uBass * 0.25), 0.0, 0.72));
    col = mix(col, mix(uBg, uSecondary, 0.55), clamp(beam2 * (0.64 + uMid * 0.22), 0.0, 0.66));
    col = mix(col, vec3(1.0), clamp((beam1 + beam2) * 0.18 + mote * (beam1 + beam2) * 0.85, 0.0, 0.65));
    return col;
  }

  vec3 col = uBg;
  col += uPrimary * beam1 * (0.86 + uBass * 0.36);
  col += uSecondary * beam2 * (0.72 + uMid * 0.30);
  col += mix(uAccent, vec3(1.0), 0.48) * mote * (beam1 + beam2) * (1.15 + uHigh * 0.75);
  return col;
}

// ── 3: Sculptural Gallery Studio Beam ──────────────────────────────────────
vec3 renderBeam(vec2 uv, float t, bool light) {
  vec2 p1 = uv - vec2(0.48 + sin(t * 0.20) * 0.06, 0.56 + cos(t * 0.15) * 0.04);
  float d1 = exp(-dot(p1 * vec2(1.75, 1.65), p1 * vec2(1.75, 1.65)));
  vec2 p2 = uv - vec2(0.58 - sin(t * 0.15) * 0.08, 0.40 + cos(t * 0.12) * 0.04);
  float d2 = exp(-dot(p2 * vec2(2.05, 1.95), p2 * vec2(2.05, 1.95)));
  vec2 p3 = uv - vec2(0.46 + cos(t * 0.18) * 0.07, 0.24);
  float d3 = exp(-dot(p3 * vec2(2.35, 2.2), p3 * vec2(2.35, 2.2)));

  if (light) {
    vec3 col = uBg;
    col = mix(col, mix(uBg, uPrimary, 0.54), clamp(d1 * (0.76 + uBass * 0.22), 0.0, 0.76));
    col = mix(col, mix(uBg, uSecondary, 0.50), clamp(d2 * (0.62 + uMid * 0.20), 0.0, 0.65));
    col = mix(col, mix(uBg, uAccent, 0.52), clamp(d3 * (0.52 + uHigh * 0.18), 0.0, 0.58));
    return col;
  }

  vec3 col = uBg;
  col += uPrimary * d1 * (0.78 + uBass * 0.28);
  col += uSecondary * d2 * (0.56 + uMid * 0.22);
  col += uAccent * d3 * (0.44 + uHigh * 0.20);
  return col;
}

// ── 4: Aurora Ribbon Curtains ──────────────────────────────────────────────
vec3 renderAurora(vec2 uv, float t, bool light) {
  float x = uv.x;
  float y = uv.y;

  float wave1 = 0.56 + 0.14 * sin(x * 4.2 + t * 0.42) + 0.07 * sin(x * 9.5 - t * 0.31);
  float wave2 = 0.44 + 0.12 * cos(x * 3.6 - t * 0.35 + 1.2) + 0.06 * sin(x * 8.0 + t * 0.24);

  // Vertical curtain falloff rising upward from each wave spine
  float curtain1 = exp(-pow(max(0.0, y - wave1) * 3.1, 1.6)) * smoothstep(wave1 - 0.14, wave1 + 0.03, y);
  float curtain2 = exp(-pow(max(0.0, y - wave2) * 3.6, 1.7)) * smoothstep(wave2 - 0.12, wave2 + 0.03, y);

  // Fine vertical shimmering striations
  float rays1 = 0.55 + 0.45 * sin(x * 38.0 + fbm(vec2(x * 6.0, t * 0.22)) * 8.0 - t * 0.65);
  float rays2 = 0.55 + 0.45 * cos(x * 28.0 - fbm(vec2(x * 5.0 + 3.1, -t * 0.18)) * 7.0 + t * 0.52);

  float a1 = curtain1 * rays1 * (0.85 + uBass * 0.32);
  float a2 = curtain2 * rays2 * (0.78 + uMid * 0.34);

  vec3 ribbonCol1 = mix(uPrimary, uAccent, clamp(x * 0.8 + y * 0.3, 0.0, 1.0));
  vec3 ribbonCol2 = mix(uSecondary, uPrimary, clamp(1.0 - x * 0.7 + uHigh * 0.25, 0.0, 1.0));

  if (light) {
    vec3 col = uBg;
    col = mix(col, mix(uBg, ribbonCol1, 0.58), clamp(a1 * 0.76, 0.0, 0.74));
    col = mix(col, mix(uBg, ribbonCol2, 0.54), clamp(a2 * 0.68, 0.0, 0.68));
    col = mix(col, vec3(1.0), clamp((a1 * a2) * 0.35, 0.0, 0.4));
    return col;
  }

  vec3 col = uBg;
  col += ribbonCol1 * a1 * 0.92;
  col += ribbonCol2 * a2 * 0.78;
  col += mix(uAccent, vec3(1.0), 0.45) * (a1 * a2) * (0.45 + uHigh * 0.4);
  return col;
}

void main() {
  bool isLight = uLightMode > 0.5;
  vec3 field;
  if (uMode == 0) {
    field = renderKawarp(vUv, uTime, isLight);
  } else if (uMode == 1) {
    field = renderCaustics(vUv, uTime, isLight);
  } else if (uMode == 2) {
    field = renderShafts(vUv, uTime, isLight);
  } else if (uMode == 4) {
    field = renderAurora(vUv, uTime, isLight);
  } else {
    field = renderBeam(vUv, uTime, isLight);
  }

  float strength = clamp(uRoomBalance, 0.55, 1.35);
  vec3 outCol = isLight
    ? mix(uBg, field, clamp(0.82 * strength, 0.55, 0.96))
    : mix(uBg, field, clamp(0.84 * strength, 0.58, 0.98));

  // Subtle dither to eliminate 8-bit gradient banding
  float dither = (hash21(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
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

/**
 * Guarantees perceptual visibility even on near-black or monochrome album art:
 * lifts dark RGB triplets above a clean luminance floor and boosts flat greyscale
 * slightly toward a tasteful architectural tint so living backgrounds never disappear.
 */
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

  // Lift near-black colors cleanly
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

  // If pure monochrome/greyscale, blend a whisper of architectural hue so shafts/caustics read crisply
  if (chroma < 0.07) {
    const mixAmt = 0.28;
    r = r * (1 - mixAmt) + tintFallback[0] * mixAmt;
    g = g * (1 - mixAmt) + tintFallback[1] * mixAmt;
    b = b * (1 - mixAmt) + tintFallback[2] * mixAmt;
  } else {
    // Gently enrich saturation so shaders pop like Apple Music / vinyl sleeves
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
    theme === "glass" ? [0.95, 0.94, 0.91] : [0.015, 0.015, 0.02];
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
      // Half-resolution internal buffer upscaled smoothly by GPU bilinear filtering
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

      // Smoothly lerp palette transitions over ~0.55s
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
      gl.uniform1i(loc.uMode, modeToInt(modeRef.current));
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
