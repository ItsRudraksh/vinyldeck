import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, Sparkles, Sun, Moon } from 'lucide-react';
import { HERO_PRESSINGS, type HeroPressingPreset } from '../../data/release';

const VERT_SRC = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform float uTime;
uniform float uAngle;
uniform vec2 uMouse;
uniform int uClass;
uniform int uIsGlass;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uAccent;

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
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);

  if (r > 0.985) {
    fragColor = vec4(0.0);
    return;
  }

  float edgeAA = 1.0 - smoothstep(0.968, 0.985, r);
  float c = cos(uAngle);
  float s = sin(uAngle);
  vec2 rp = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  float theta = atan(p.y, p.x);
  float rTheta = atan(rp.y, rp.x);

  // Subtle drop-bevel normal
  float rimBevel = smoothstep(0.90, 0.98, r);
  vec3 N = normalize(vec3(p * (0.14 + rimBevel * 0.42), 1.0));
  vec2 lightXY = (uMouse - 0.5) * 1.45;
  vec3 L = normalize(vec3(lightXY.x + 0.35, -lightXY.y + 0.45, 1.05));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);

  // Concentric micro-grooves + lead-out band
  float inGrooves = smoothstep(0.325, 0.345, r) * (1.0 - smoothstep(0.935, 0.965, r));
  float grooveWave = sin(r * 460.0 + sin(rTheta * 2.0) * 0.35) * 0.5 + 0.5;
  float trackBand = smoothstep(0.45, 0.52, sin(r * 34.0)) * 0.035;

  // Anisotropic studio reflection bow-tie (orthogonal to groove tangent)
  vec2 radialDir = normalize(p + vec2(1e-5));
  float anisoDot = abs(dot(radialDir, normalize(vec2(L.x, L.y) + vec2(0.001))));
  float bowTie = pow(clamp(1.0 - anisoDot, 0.0, 1.0), 7.5);
  float bowTieBroad = pow(clamp(1.0 - anisoDot, 0.0, 1.0), 2.4);
  float specTight = pow(max(dot(N, H), 0.0), 48.0);

  vec3 albedo = uPrimary;
  vec3 emission = vec3(0.0);
  float gloss = 0.85;

  if (uClass == 0) {
    // Classic 180g Obsidian
    albedo = mix(uPrimary, uSecondary, grooveWave * 0.42 * inGrooves) + vec3(trackBand * 0.3);
    gloss = 1.15;
  } else if (uClass == 1) {
    // Kintsugi Gold Lacquer
    float stone = fbm(rp * 5.2 + 2.4);
    vec2 warp = vec2(fbm(rp * 4.5 + 1.1), fbm(rp * 4.5 + 6.3));
    float seamField = abs(fbm(rp * 6.0 + warp * 1.65) - 0.5);
    float goldMask = 1.0 - smoothstep(0.011, 0.034, seamField);
    float fineCrack = (1.0 - smoothstep(0.004, 0.014, abs(fbm(rp * 11.5 - warp) - 0.5))) * 0.55;
    float gold = clamp(goldMask + fineCrack, 0.0, 1.0) * inGrooves;
    vec3 lacquer = mix(uPrimary, uSecondary, stone * 0.85 + grooveWave * 0.18);
    albedo = mix(lacquer, uAccent * (0.9 + 0.35 * specTight), gold);
    emission = uAccent * gold * (0.14 + bowTieBroad * 0.42);
    gloss = 1.25;
  } else if (uClass == 2) {
    // Frosted Studio Glass (Beer-Lambert warm frosted rim)
    float frost = fbm(rp * 18.0 + 3.0);
    float edgeThick = smoothstep(0.55, 0.96, r);
    float sparkle = pow(hash21(floor(rp * 145.0)), 14.0);
    vec3 glass = mix(uPrimary, uSecondary, frost * 0.55 + edgeThick * 0.32);
    float dispA = theta + uMouse.x * 2.6 + uTime * 0.18;
    vec3 chroma = 0.5 + 0.5 * cos(dispA * 2.0 + vec3(0.0, 2.09, 4.18));
    albedo = mix(glass, uAccent, edgeThick * 0.22);
    emission = chroma * (0.04 + edgeThick * 0.11) + vec3(sparkle * 0.32);
    gloss = 0.72;
  } else if (uClass == 3) {
    // Holographic CD-R (seamless sin/cos periodic brush — zero atan seam)
    float brush = vnoise(vec2(r * 140.0, sin(rTheta * 3.0) * 2.0 + cos(rTheta * 2.0) * 2.0));
    float diffPhase = theta * 2.0 + r * 6.5 + (uMouse.x - 0.5) * 4.5 + uTime * 0.22;
    vec3 rainbow = 0.5 + 0.5 * cos(diffPhase + vec3(0.0, 2.094, 4.188));
    albedo = mix(uPrimary, uSecondary, brush * 0.45);
    emission = rainbow * (0.24 + bowTieBroad * 0.58) * inGrooves;
    gloss = 1.35;
  } else {
    // Amber Splatter
    float splat = fbm(rp * 6.5 + vec2(sin(rTheta * 3.0), cos(rTheta * 3.0)) * 0.45);
    float streak = smoothstep(0.54, 0.72, fbm(vec2(r * 10.0, sin(rTheta * 4.0) * 1.8 + cos(rTheta * 3.0) * 1.8)));
    vec3 wax = mix(uPrimary, uSecondary, splat);
    albedo = mix(wax, uAccent, streak * 0.78 * inGrooves);
    emission = uPrimary * (0.08 + (1.0 - r) * 0.08);
    gloss = 1.05;
  }

  // Lighting composition
  float diff = max(dot(N, L), 0.18);
  vec3 col = albedo * (0.52 + 0.58 * diff);
  col += vec3(0.95, 0.96, 0.99) * bowTie * (0.34 * gloss) * inGrooves;
  col += vec3(0.90, 0.93, 0.98) * bowTieBroad * (0.10 * gloss) * inGrooves;
  col += vec3(1.0) * specTight * 0.18 * (1.0 - inGrooves * 0.4);
  col += emission;

  // Outer lip highlight & subtle inner groove bevel
  float outerRim = smoothstep(0.945, 0.972, r) * (1.0 - smoothstep(0.972, 0.985, r));
  col += vec3(0.65, 0.68, 0.72) * outerRim * (uIsGlass == 1 ? 0.35 : 0.42);

  // Center label (r < 0.325)
  if (r < 0.328) {
    float labelMask = 1.0 - smoothstep(0.318, 0.328, r);
    float labelRing = smoothstep(0.285, 0.292, r) * (1.0 - smoothstep(0.292, 0.300, r));
    vec3 labelBase = mix(uPrimary * 0.65 + vec3(0.06), uAccent * 0.35 + vec3(0.08), smoothstep(0.0, 0.32, r));
    labelBase += uAccent * labelRing * 0.65;
    // Fine typographic micro-ring
    float microRing = smoothstep(0.18, 0.186, r) * (1.0 - smoothstep(0.186, 0.192, r));
    labelBase += vec3(0.85) * microRing * 0.18;
    col = mix(col, labelBase, labelMask);
  }

  // Metallic spindle hole (r < 0.048)
  if (r < 0.055) {
    float spindleRim = smoothstep(0.038, 0.048, r) * (1.0 - smoothstep(0.048, 0.055, r));
    float hole = 1.0 - smoothstep(0.034, 0.040, r);
    vec3 bgHole = uIsGlass == 1 ? vec3(0.88, 0.87, 0.84) : vec3(0.04, 0.045, 0.055);
    col = mix(col, bgHole, hole);
    col += vec3(0.75, 0.77, 0.82) * spindleRim * 0.65;
  }

  // Soft vignette at extreme edge
  col *= (1.0 - smoothstep(0.88, 0.985, r) * 0.22);

  fragColor = vec4(col, edgeAA);
}
`;

export default function HeroTurntableInstrument() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [shell, setShell] = useState<'noir' | 'glass'>('noir');
  const [webglReady, setWebglReady] = useState(false);

  const stateRef = useRef({
    angle: 0,
    vel: 1.0,
    targetVel: 1.0,
    mouseX: 0.62,
    mouseY: 0.34,
    preset: HERO_PRESSINGS[0],
    isGlass: false,
    inView: true,
  });

  const activePreset: HeroPressingPreset = HERO_PRESSINGS[activeIndex];

  useEffect(() => {
    stateRef.current.preset = activePreset;
  }, [activePreset]);

  useEffect(() => {
    stateRef.current.targetVel = playing ? 1.0 : 0.0;
  }, [playing]);

  useEffect(() => {
    const syncFromDom = () => {
      const current =
        document.documentElement.getAttribute('data-shell') === 'glass' ? 'glass' : 'noir';
      setShell(current);
      stateRef.current.isGlass = current === 'glass';
    };
    syncFromDom();
    const onShell = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      const next = detail === 'glass' ? 'glass' : 'noir';
      setShell(next);
      stateRef.current.isGlass = next === 'glass';
    };
    window.addEventListener('vinyldeck:shell', onShell);
    return () => window.removeEventListener('vinyldeck:shell', onShell);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = stageRef.current;
    if (!canvas || !container) return;

    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    if (!gl) return;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const locs = {
      uTime: gl.getUniformLocation(program, 'uTime'),
      uAngle: gl.getUniformLocation(program, 'uAngle'),
      uMouse: gl.getUniformLocation(program, 'uMouse'),
      uClass: gl.getUniformLocation(program, 'uClass'),
      uIsGlass: gl.getUniformLocation(program, 'uIsGlass'),
      uPrimary: gl.getUniformLocation(program, 'uPrimary'),
      uSecondary: gl.getUniformLocation(program, 'uSecondary'),
      uAccent: gl.getUniformLocation(program, 'uAccent'),
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const isCompact = window.innerWidth < 768;
      const dpr = Math.min(window.devicePixelRatio || 1, isCompact ? 1.0 : 1.5);
      const size = Math.max(240, Math.round(Math.min(rect.width, rect.height) * dpr));
      if (canvas.width !== size || canvas.height !== size) {
        canvas.width = size;
        canvas.height = size;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const io = new IntersectionObserver(
      (entries) => {
        stateRef.current.inView = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    io.observe(container);

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setWebglReady(true);

    let rafId = 0;
    let last = performance.now();

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      if (!stateRef.current.inView) {
        last = now;
        return;
      }

      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;

      const s = stateRef.current;
      s.vel += (s.targetVel - s.vel) * Math.min(1, dt * 6.0);
      if (!reducedMotion) {
        // 33 1/3 RPM visually tuned for calm hardware cadence
        s.angle += dt * 0.92 * s.vel;
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);

      gl.uniform1f(locs.uTime, now * 0.001);
      gl.uniform1f(locs.uAngle, s.angle);
      gl.uniform2f(locs.uMouse, s.mouseX, s.mouseY);
      gl.uniform1i(locs.uClass, s.preset.materialClass);
      gl.uniform1i(locs.uIsGlass, s.isGlass ? 1 : 0);
      gl.uniform3fv(locs.uPrimary, s.preset.primary);
      gl.uniform3fv(locs.uSecondary, s.preset.secondary);
      gl.uniform3fv(locs.uAccent, s.preset.accent);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
      gl.deleteBuffer(buf);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    stateRef.current.mouseX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    stateRef.current.mouseY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
  };

  const toggleShell = (target: 'noir' | 'glass') => {
    window.dispatchEvent(new CustomEvent('vinyldeck:set-shell', { detail: target }));
  };

  return (
    <div
      ref={stageRef}
      onPointerMove={handlePointerMove}
      className="chassis-well relative flex flex-col justify-between overflow-hidden rounded-[3px] p-4 sm:p-5"
    >
      {/* Top Hardware Readout Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-0)] pb-3">
        <div className="flex items-center gap-2">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: playing ? 'var(--accent-ok)' : 'var(--ink-2)' }}
          />
          <span className="font-mono-spec text-[11px] uppercase tracking-wider text-[var(--ink-1)]">
            {activePreset.code} · {activePreset.name}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleShell('noir')}
            aria-pressed={shell === 'noir'}
            className={`font-mono-spec inline-flex h-7 items-center gap-1 rounded-[2px] border px-2 text-[10px] uppercase tracking-wider transition-colors ${
              shell === 'noir'
                ? 'border-[var(--ink-0)] bg-[var(--ink-0)] text-[var(--surface-0)]'
                : 'border-[var(--line-0)] text-[var(--ink-2)] hover:text-[var(--ink-0)]'
            }`}
          >
            <Moon className="h-3 w-3" />
            Noir
          </button>
          <button
            type="button"
            onClick={() => toggleShell('glass')}
            aria-pressed={shell === 'glass'}
            className={`font-mono-spec inline-flex h-7 items-center gap-1 rounded-[2px] border px-2 text-[10px] uppercase tracking-wider transition-colors ${
              shell === 'glass'
                ? 'border-[var(--ink-0)] bg-[var(--ink-0)] text-[var(--surface-0)]'
                : 'border-[var(--line-0)] text-[var(--ink-2)] hover:text-[var(--ink-0)]'
            }`}
          >
            <Sun className="h-3 w-3" />
            Glass
          </button>
        </div>
      </div>

      {/* Platter Stage */}
      <div className="relative mx-auto my-4 flex aspect-square w-full max-w-[390px] items-center justify-center sm:my-6">
        {/* Zero-CLS Static Poster Fallback behind WebGL2 Canvas */}
        <img
          src="/assets/flow/feature-vinyl-macro-4x3.webp"
          alt="VinylDeck WebGL2 PBR turntable platter"
          width="390"
          height="390"
          fetchPriority="high"
          className={`pointer-events-none absolute inset-4 h-[calc(100%-2rem)] w-[calc(100%-2rem)] rounded-full object-cover transition-opacity duration-300 ${
            webglReady ? 'opacity-0' : 'opacity-100'
          }`}
        />

        {/* Real WebGL2 PBR Platter Canvas */}
        <canvas
          ref={canvasRef}
          onClick={() => setPlaying((p) => !p)}
          title="Click platter to play or brake"
          className="relative z-10 h-full w-full cursor-pointer"
          aria-label={`Interactive ${activePreset.name} WebGL2 vinyl platter`}
        />

        {/* Precision Geometric Tonearm */}
        <svg
          viewBox="0 0 120 260"
          aria-hidden="true"
          className="pointer-events-none absolute right-[2%] top-[5%] z-20 h-[72%] w-auto origin-[76%_15%] transition-transform duration-500 ease-out"
          style={{
            transform: playing ? 'rotate(19deg)' : 'rotate(2deg)',
            filter: 'drop-shadow(0 10px 16px rgba(0,0,0,0.45))',
          }}
        >
          <circle cx="90" cy="38" r="21" fill="var(--surface-2)" stroke="var(--line-1)" strokeWidth="2" />
          <circle cx="90" cy="38" r="9" fill="var(--ink-2)" />
          <path
            d="M90 38 L78 178 L54 218"
            fill="none"
            stroke="var(--ink-1)"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="38"
            y="212"
            width="22"
            height="34"
            rx="2"
            transform="rotate(28 49 229)"
            fill="var(--ink-0)"
          />
          <circle cx="44" cy="242" r="2.2" fill="var(--accent-signal)" />
        </svg>

        {/* Tactile Play/Brake Corner Button */}
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? 'Pause platter rotation' : 'Spin platter'}
          className="font-mono-spec absolute bottom-2 left-2 z-20 inline-flex h-9 items-center gap-1.5 rounded-[2px] border border-[var(--line-1)] bg-[var(--surface-elevated)] px-2.5 text-[11px] text-[var(--ink-0)] backdrop-blur-md transition-colors hover:border-[var(--ink-0)]"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{playing ? activePreset.bpm : 'BRAKED'}</span>
        </button>

        <div className="font-mono-spec pointer-events-none absolute bottom-2 right-2 z-20 hidden items-center gap-1 rounded-[2px] border border-[var(--line-0)] bg-[var(--surface-elevated)] px-2 py-1 text-[10px] text-[var(--ink-2)] backdrop-blur-md sm:inline-flex">
          <Sparkles className="h-3 w-3 text-[var(--accent-signal)]" />
          <span>LIVE WEBGL2 PBR</span>
        </div>
      </div>

      {/* Swatch Rail & Material Spec */}
      <div className="border-t border-[var(--line-0)] pt-3">
        <div className="swatch-rail" role="tablist" aria-label="Select vinyl pressing craft">
          {HERO_PRESSINGS.map((preset, idx) => {
            const isSelected = idx === activeIndex;
            return (
              <button
                key={preset.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveIndex(idx)}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-[2px] border px-2.5 py-1.5 text-left transition-colors ${
                  isSelected
                    ? 'border-[var(--ink-0)] bg-[var(--surface-2)] text-[var(--ink-0)]'
                    : 'border-[var(--line-0)] bg-transparent text-[var(--ink-2)] hover:border-[var(--line-1)] hover:text-[var(--ink-0)]'
                }`}
              >
                <span
                  className="h-3.5 w-3.5 rounded-full border"
                  style={{
                    backgroundColor: preset.swatchHex,
                    borderColor: preset.ringHex,
                  }}
                />
                <span className="font-mono-spec text-[11px] whitespace-nowrap">{preset.name}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-2)]">
          <span className="font-mono-spec text-[var(--ink-1)]">{activePreset.track}</span> —{' '}
          {activePreset.spec}
        </p>
      </div>
    </div>
  );
}
