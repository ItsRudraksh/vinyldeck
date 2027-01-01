import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { HERO_PRESSINGS } from '../../data/release';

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

  // Soft vignette at extreme edge
  col *= (1.0 - smoothstep(0.88, 0.985, r) * 0.22);

  fragColor = vec4(col, edgeAA);
}
`;

export default function HeroTurntableInstrument() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [shell, setShell] = useState<'noir' | 'glass'>('noir');
  const [ready, setReady] = useState(false);
  const [interactive, setInteractive] = useState(false);
  const [visible, setVisible] = useState(false);
  const preset = HERO_PRESSINGS[activeIndex];
  const running = playing && visible;
  const state = useRef({ preset, running, shell, x: 0.62, y: 0.34 });
  const invalidate = useRef<() => void>(() => {});

  useEffect(() => {
    Object.assign(state.current, { preset, running, shell });
    invalidate.current();
  }, [preset, running, shell]);

  useEffect(() => {
    const sync = () => setShell(document.documentElement.dataset.shell === 'glass' ? 'glass' : 'noir');
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const stop = () => { if (calm.matches) setPlaying(false); };
    const canvas = canvasRef.current!;
    let inView = false;
    const check = () => setVisible(inView && !document.hidden && !document.querySelector('dialog[open]'));
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      check();
    });
    observer.observe(canvas);
    setInteractive(true);
    setPlaying(!calm.matches);
    sync();
    window.addEventListener('vinyldeck:shell', sync);
    document.addEventListener('visibilitychange', check);
    document.addEventListener('tourchange', check);
    calm.addEventListener('change', stop);
    return () => {
      observer.disconnect();
      window.removeEventListener('vinyldeck:shell', sync);
      document.removeEventListener('visibilitychange', check);
      document.removeEventListener('tourchange', check);
      calm.removeEventListener('change', stop);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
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

    let frameId = 0;
    let time = 0;
    let last = 0;
    const schedule = () => {
      if (!frameId && !gl.isContextLost()) frameId = requestAnimationFrame(draw);
    };
    const draw = (now: number) => {
      frameId = 0;
      const s = state.current;
      if (s.running) {
        schedule();
        if (now - last < 1000 / 32) return;
        time += Math.min(0.05, (now - last) / 1000);
      }
      last = now;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.uniform1f(locs.uTime, time);
      gl.uniform1f(locs.uAngle, time * 0.92);
      gl.uniform2f(locs.uMouse, s.x, s.y);
      gl.uniform1i(locs.uClass, s.preset.materialClass);
      gl.uniform1i(locs.uIsGlass, s.shell === 'glass' ? 1 : 0);
      gl.uniform3fv(locs.uPrimary, s.preset.primary);
      gl.uniform3fv(locs.uSecondary, s.preset.secondary);
      gl.uniform3fv(locs.uAccent, s.preset.accent);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    const resize = () => {
      const size = Math.max(1, Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 1.5)));
      canvas.width = canvas.height = size;
      gl.viewport(0, 0, size, size);
      schedule();
    };
    const lost = () => {
      cancelAnimationFrame(frameId);
      setReady(false);
    };
    canvas.addEventListener('webglcontextlost', lost);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    invalidate.current = schedule;
    setReady(true);
    return () => {
      invalidate.current = () => {};
      canvas.removeEventListener('webglcontextlost', lost);
      cancelAnimationFrame(frameId);
      observer.disconnect();
      gl.deleteBuffer(buf);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  const updateLight = (event: React.PointerEvent) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    state.current.x = (event.clientX - bounds.left) / bounds.width;
    state.current.y = (event.clientY - bounds.top) / bounds.height;
    invalidate.current();
  };

  return (
    <div className="deck" data-material={preset.id} data-running={running} data-webgl={ready}>
      <div className="deck-controls">
        <div role="group" aria-label="Select vinyl pressing" className="finishes">
          {HERO_PRESSINGS.map((item, i) => (
            <button key={item.id} disabled={!interactive} aria-pressed={activeIndex === i} type="button" onClick={() => setActiveIndex(i)}>
              <span style={{ backgroundColor: item.swatchHex }} />
              {item.name}
            </button>
          ))}
        </div>
        <p aria-live="polite">{preset.spec}</p>
      </div>
      <div className="turntable">
        <button className="platter" type="button" disabled={!interactive} aria-label={(playing ? 'Pause ' : 'Spin ') + preset.name + ' VinylDeck record'}
          onClick={() => setPlaying(value => !value)} onPointerMove={updateLight}>
          <span className="fallback-disc" aria-hidden="true" />
          <canvas ref={canvasRef} aria-hidden="true"/>
          <span className="record-label" aria-hidden="true">VinylDeck</span>
          <span className="arm" aria-hidden="true"><span /></span>
        </button>
      </div>
      <div className="deck-tools">
        <button type="button" disabled={!interactive} onClick={() => setPlaying(value => !value)}>
          {playing ? <Pause size={16} aria-hidden="true"/> : <Play size={16} aria-hidden="true"/>}
          {playing ? 'Pause record' : 'Spin record'}
        </button>
        <div role="group" aria-label="Page theme">
          {(['noir', 'glass'] as const).map(value => (
            <button key={value} disabled={!interactive} type="button" aria-pressed={shell === value}
              onClick={() => window.dispatchEvent(new CustomEvent('vinyldeck:set-shell', { detail: value }))}>
              {value === 'noir' ? 'Noir' : 'Glass'}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
