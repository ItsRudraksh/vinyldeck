// src/components/AmbientLayer/AmbientShaderCanvas.tsx
// Half-resolution WebGL2 procedural living backgrounds:
//   - kawarp:   domain-warped organic fluid mesh
//   - caustics: optical water/prism caustic webs with chromatic dispersion
//   - shafts:   volumetric studio light beams + drifting micro-dust
//   - beam:     sculptural feathered studio wash
// Deterministically seeded by album palette, modulated by real-time WASAPI
// audio energy, and balanced against the vinyl pressing's visual busyness.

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
uniform int uMode;       // 0=kawarp, 1=caustics, 2=shafts, 3=beam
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

// ── 0: Kawarp Domain-Warped Fluid Mesh ─────────────────────────────────────
vec3 renderKawarp(vec2 uv, float t) {
  vec2 p = (uv - 0.5) * vec2(uRes.x / max(1.0, uRes.y), 1.0);
  float breath = 1.0 + uBass * 0.16;
  p *= 1.35 / breath;

  vec2 q = vec2(
    fbm(p + vec2(0.0, t * 0.12)),
    fbm(p + vec2(5.2, -t * 0.09))
  );
  vec2 r = vec2(
    fbm(p + 2.4 * q + vec2(1.7, 9.2) + t * 0.07),
    fbm(p + 2.4 * q + vec2(8.3, 2.8) - t * 0.06)
  );
  float f = fbm(p + 2.0 * r);

  vec3 col = mix(uBg, uPrimary, smoothstep(0.18, 0.78, f));
  col = mix(col, uSecondary, smoothstep(0.28, 0.82, length(q)) * 0.72);
  col = mix(col, uAccent, smoothstep(0.45, 0.92, r.x) * (0.42 + uMid * 0.28));

  // Subtle ribbon luminance crest
  float crest = smoothstep(0.56, 0.74, f) * (1.0 - smoothstep(0.74, 0.9, f));
  col += (uPrimary * 0.5 + uAccent * 0.5) * crest * (0.18 + uRms * 0.24);
  return col;
}

// ── 1: Optical Caustics Web ────────────────────────────────────────────────
float causticLayer(vec2 p, float t) {
  vec2 i = p;
  float c = 1.0;
  float inten = 0.045;
  for (int n = 0; n < 4; n++) {
    float tn = t * (1.0 - (2.8 / float(n + 1)));
    i = p + vec2(
      cos(tn - i.x) + sin(tn + i.y),
      sin(tn - i.y) + cos(tn + i.x)
    );
    c += 1.0 / max(0.08, length(vec2(
      p.x / (sin(i.x + tn) / inten),
      p.y / (cos(i.y + tn) / inten)
    )));
  }
  c /= 4.0;
  c = 1.15 - pow(clamp(c, 0.0, 2.0), 1.35);
  return pow(abs(c), 5.0);
}

vec3 renderCaustics(vec2 uv, float t) {
  vec2 p = (uv - 0.5) * vec2(uRes.x / max(1.0, uRes.y), 1.0) * 2.6;
  float disp = 0.018 + uHigh * 0.022;
  float cR = causticLayer(p + vec2(disp, 0.0), t * 0.24);
  float cG = causticLayer(p, t * 0.24);
  float cB = causticLayer(p - vec2(disp, 0.0), t * 0.24);

  vec3 causticRgb = vec3(cR, cG, cB);
  vec3 tinted = causticRgb * mix(uPrimary, uAccent, uv.y) * 0.85
              + vec3(cG) * uSecondary * 0.35;

  float radial = exp(-dot(p * 0.42, p * 0.42));
  vec3 base = mix(uBg, mix(uPrimary, uSecondary, uv.x), 0.24 * radial);
  return base + tinted * radial * (0.45 + uMid * 0.4);
}

// ── 2: Volumetric Studio Shafts + Micro-Dust ───────────────────────────────
vec3 renderShafts(vec2 uv, float t) {
  vec2 origin = vec2(0.16 + sin(t * 0.14) * 0.06, 1.08);
  vec2 delta = uv - origin;
  float angle = atan(delta.y, delta.x);
  float dist = length(delta);

  float rayA = pow(0.5 + 0.5 * sin(angle * 7.0 + t * 0.25), 3.0);
  float rayB = pow(0.5 + 0.5 * sin(angle * 13.0 - t * 0.18 + 1.4), 5.0);
  float rays = (rayA * 0.65 + rayB * 0.5) * exp(-dist * 1.15);

  // Subtle counter-shaft from opposite corner
  vec2 origin2 = vec2(0.88, 0.96);
  vec2 delta2 = uv - origin2;
  float angle2 = atan(delta2.y, delta2.x);
  float rays2 = pow(0.5 + 0.5 * sin(angle2 * 6.0 - t * 0.2), 4.0) * exp(-length(delta2) * 1.45);

  // Micro-dust motes drifting slowly through the beams
  vec2 dustUv = uv * vec2(18.0, 11.0) + vec2(t * 0.08, -t * 0.12);
  vec2 cell = floor(dustUv);
  vec2 f = fract(dustUv) - 0.5;
  float h = hash21(cell);
  vec2 jitter = vec2(sin(t * 0.6 + h * 12.0), cos(t * 0.5 + h * 9.0)) * 0.3;
  float mote = smoothstep(0.11, 0.015, length(f - jitter)) * step(0.76, h);

  vec3 col = uBg;
  col += uPrimary * rays * (0.58 + uBass * 0.32);
  col += uSecondary * rays2 * (0.42 + uMid * 0.24);
  col += mix(uAccent, vec3(1.0), 0.35) * mote * (rays + rays2) * (0.85 + uHigh * 0.6);
  return col;
}

// ── 3: Sculptural Studio Beam ──────────────────────────────────────────────
vec3 renderBeam(vec2 uv, float t) {
  vec2 p = uv - vec2(0.48 + sin(t * 0.18) * 0.04, 0.58 + cos(t * 0.13) * 0.03);
  float d1 = exp(-dot(p * vec2(2.1, 1.9), p * vec2(2.1, 1.9)));
  vec2 p2 = uv - vec2(0.56 - sin(t * 0.14) * 0.05, 0.42);
  float d2 = exp(-dot(p2 * vec2(2.4, 2.2), p2 * vec2(2.4, 2.2)));
  vec2 p3 = uv - vec2(0.50, 0.24);
  float d3 = exp(-dot(p3 * vec2(2.8, 2.6), p3 * vec2(2.8, 2.6)));

  vec3 col = uBg;
  col += uPrimary * d1 * (0.52 + uBass * 0.22);
  col += uSecondary * d2 * (0.34 + uMid * 0.18);
  col += uAccent * d3 * (0.24 + uHigh * 0.16);
  return col;
}

void main() {
  vec3 field;
  if (uMode == 0) {
    field = renderKawarp(vUv, uTime);
  } else if (uMode == 1) {
    field = renderCaustics(vUv, uTime);
  } else if (uMode == 2) {
    field = renderShafts(vUv, uTime);
  } else {
    field = renderBeam(vUv, uTime);
  }

  // Hero-vs-Stage contrast balance: keep the background atmospheric, never competing with the disc
  float strength = clamp(uRoomBalance, 0.35, 1.25);
  vec3 outCol;
  if (uLightMode > 0.5) {
    // Glass light theme: airy pastel wash tinted gently into warm alabaster
    outCol = mix(uBg, mix(uBg, field, 0.48 * strength), 0.72);
  } else {
    // Noir dark theme: deep obsidian velvet with luminous color bloom
    outCol = mix(uBg, field, 0.62 * strength);
  }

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

function modeToInt(mode: AmbientModeId): number {
  switch (mode) {
    case "kawarp":
      return 0;
    case "caustics":
      return 1;
    case "shafts":
      return 2;
    case "beam":
    default:
      return 3;
  }
}

function readPalette(theme: ThemeId) {
  const styles = getComputedStyle(document.documentElement);
  const bgFallback: [number, number, number] =
    theme === "glass" ? [0.95, 0.94, 0.91] : [0.015, 0.015, 0.018];
  const primary = parseCssColor(styles.getPropertyValue("--ambient-primary"), [0.22, 0.44, 0.85]);
  const secondary = parseCssColor(styles.getPropertyValue("--ambient-secondary"), [0.55, 0.24, 0.65]);
  const accent = parseCssColor(styles.getPropertyValue("--ambient-accent"), [0.88, 0.48, 0.24]);
  const bg = parseCssColor(styles.getPropertyValue("--bg"), bgFallback);

  const recipe = document.documentElement.dataset.vinylRecipe ?? "";
  let roomBalance = 0.88;
  if (["pinwheel", "splatter", "galaxy", "marble-blend", "liquid-filled"].includes(recipe)) {
    roomBalance = 0.66;
  } else if (["audiophile-black", "opaque-solid", "brushed-dubplate"].includes(recipe)) {
    roomBalance = 1.08;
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
      simTime += dt * (playingRef.current ? 1.0 : 0.22);

      // Smoothly lerp palette transitions over ~0.6s
      const lerpFactor = Math.min(1, dt * 3.8);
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
