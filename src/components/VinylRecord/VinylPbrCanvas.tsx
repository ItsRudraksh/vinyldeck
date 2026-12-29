// src/components/VinylRecord/VinylPbrCanvas.tsx
// Physically based WebGL2 disc renderer with ping-pong rotating shallow-water FBO
// for Liquid-Filled discs, 3-layer parallax Veined Marble, Brushed Dubplate,
// Matte Stoneware Ceramic, Frosted Optical Glass, and Holographic CD-R diffraction.

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import type { VinylPressing } from "../../lib/vinyl/pressingEngine";
import {
  createFallbackPalette,
  deriveVinylPressing,
} from "../../lib/vinyl/pressingEngine";
import { getAppliedVinylPressing } from "../../lib/themes/applier";
import { bakeVinylTexture } from "../../lib/vinyl/textureBake";
import { sampleAudioFrame } from "../../lib/audio/audioReactor";
import {
  FULLSCREEN_QUAD_VERT,
  LIQUID_SIM_FRAG,
  PBR_DISC_FRAG,
} from "../../lib/vinyl/shaders/pbrDisc.glsl";

export interface VinylPbrHandle {
  setRotation: (rotation: number, velocity: number, isPlaying: boolean) => void;
  setMouse: (x: number, y: number) => void;
  redraw: () => void;
}

interface VinylPbrCanvasProps {
  artworkDataUrl: string | null;
  size: number;
  isPlaying: boolean;
  onReadyChange?: (ready: boolean) => void;
}

interface LiquidPingPong {
  program: WebGLProgram;
  textures: [WebGLTexture, WebGLTexture];
  fbos: [WebGLFramebuffer, WebGLFramebuffer];
  readIndex: number;
  size: number;
}

interface PbrGlState {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject | null;
  waxTexture: WebGLTexture | null;
  artworkTexture: WebGLTexture | null;
  liquid: LiquidPingPong | null;
  pressing: VinylPressing;
  rotation: number;
  velocity: number;
  prevVelocity: number;
  isPlaying: boolean;
  mouse: [number, number];
  hasArtwork: boolean;
  disposed: boolean;
  uniforms: Map<string, WebGLUniformLocation | null>;
}

const WAX_TEXTURE_SIZE = 640;
const LIQUID_FBO_SIZE = 128;

export const VinylPbrCanvas = forwardRef<VinylPbrHandle, VinylPbrCanvasProps>(
  function VinylPbrCanvas({ artworkDataUrl, size, isPlaying, onReadyChange }, ref) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const stateRef = useRef<PbrGlState | null>(null);
    const onReadyRef = useRef(onReadyChange);
    onReadyRef.current = onReadyChange;

    const fallbackPressing = useMemo(
      () =>
        getAppliedVinylPressing() ??
        deriveVinylPressing(createFallbackPalette(), "vinyldeck:pbr-fallback"),
      [],
    );

    useImperativeHandle(
      ref,
      () => ({
        setRotation(rotation: number, velocity: number, playing: boolean) {
          const state = stateRef.current;
          if (!state) return;
          state.prevVelocity = state.velocity;
          state.rotation = rotation;
          state.velocity = velocity;
          state.isPlaying = playing;
          drawFrame(state);
        },
        setMouse(x: number, y: number) {
          const state = stateRef.current;
          if (!state) return;
          state.mouse = [x, y];
          drawFrame(state);
        },
        redraw() {
          const state = stateRef.current;
          if (state) drawFrame(state);
        },
      }),
      [],
    );

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const gl = canvas.getContext("webgl2", {
        alpha: true,
        antialias: true,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
        powerPreference: "high-performance",
      });

      if (!gl) {
        onReadyRef.current?.(false);
        return;
      }

      let state: PbrGlState | null = null;

      try {
        const program = createProgram(gl, FULLSCREEN_QUAD_VERT, PBR_DISC_FRAG);
        const vao = createFullscreenQuad(gl, program);
        const liquid = createLiquidPingPong(gl, LIQUID_FBO_SIZE);

        state = {
          gl,
          program,
          vao,
          waxTexture: null,
          artworkTexture: null,
          liquid,
          pressing: getAppliedVinylPressing() ?? fallbackPressing,
          rotation: 0,
          velocity: 0,
          prevVelocity: 0,
          isPlaying,
          mouse: [0.42, 0.24],
          hasArtwork: false,
          disposed: false,
          uniforms: new Map(),
        };
        stateRef.current = state;

        resizeCanvas(canvas, gl, size);
        uploadWaxTexture(state, state.pressing);
        uploadArtworkTexture(state, artworkDataUrl);
        onReadyRef.current?.(true);
        drawFrame(state);
      } catch (error) {
        console.warn("[VinylDeck PBR] WebGL2 init failed; using CSS fallback:", error);
        cleanupState(state);
        stateRef.current = null;
        onReadyRef.current?.(false);
      }

      function handleContextLost(event: Event) {
        event.preventDefault();
        onReadyRef.current?.(false);
      }

      canvas.addEventListener("webglcontextlost", handleContextLost, false);

      return () => {
        canvas.removeEventListener("webglcontextlost", handleContextLost, false);
        cleanupState(stateRef.current);
        stateRef.current = null;
        onReadyRef.current?.(false);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fallbackPressing]);

    useEffect(() => {
      const state = stateRef.current;
      const canvas = canvasRef.current;
      if (!state || !canvas) return;
      resizeCanvas(canvas, state.gl, size);
      drawFrame(state);
    }, [size]);

    useEffect(() => {
      const state = stateRef.current;
      if (!state) return;
      state.isPlaying = isPlaying;
      drawFrame(state);
    }, [isPlaying]);

    useEffect(() => {
      const state = stateRef.current;
      if (!state) return;
      uploadArtworkTexture(state, artworkDataUrl);
      drawFrame(state);
    }, [artworkDataUrl]);

    useEffect(() => {
      function handlePressingEvent(event: Event) {
        const detail = (event as CustomEvent<VinylPressing | null>).detail;
        const state = stateRef.current;
        if (!state) return;
        const nextPressing = detail ?? fallbackPressing;
        state.pressing = nextPressing;
        uploadWaxTexture(state, nextPressing);
        drawFrame(state);
      }

      window.addEventListener("vinyldeck:vinyl-pressing", handlePressingEvent);
      return () =>
        window.removeEventListener("vinyldeck:vinyl-pressing", handlePressingEvent);
    }, [fallbackPressing]);

    return (
      <canvas
        ref={canvasRef}
        className="vinyl-shader-canvas"
        width={size}
        height={size}
        aria-hidden="true"
      />
    );
  },
);

function createProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const program = gl.createProgram();
  if (!program) throw new Error("Could not create WebGL2 program");
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? "Link error";
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error(log);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return program;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  src: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Could not create shader");
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "Compile error";
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function createFullscreenQuad(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): WebGLVertexArrayObject | null {
  const vao = gl.createVertexArray();
  const buf = gl.createBuffer();
  const loc = gl.getAttribLocation(program, "aPosition");
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  gl.bindVertexArray(null);
  return vao;
}

function createLiquidPingPong(
  gl: WebGL2RenderingContext,
  size: number,
): LiquidPingPong | null {
  try {
    const program = createProgram(gl, FULLSCREEN_QUAD_VERT, LIQUID_SIM_FRAG);
    const textures: WebGLTexture[] = [];
    const fbos: WebGLFramebuffer[] = [];
    const initPixels = new Uint8Array(size * size * 4);
    for (let i = 0; i < initPixels.length; i += 4) {
      initPixels[i] = 128;
      initPixels[i + 1] = 128;
      initPixels[i + 2] = 0;
      initPixels[i + 3] = 255;
    }

    for (let i = 0; i < 2; i++) {
      const tex = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!tex || !fbo) return null;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        size,
        size,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        initPixels,
      );

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tex,
        0,
      );
      textures.push(tex);
      fbos.push(fbo);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);

    return {
      program,
      textures: [textures[0], textures[1]],
      fbos: [fbos[0], fbos[1]],
      readIndex: 0,
      size,
    };
  } catch {
    return null;
  }
}

function resizeCanvas(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  cssSize: number,
): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const physical = Math.max(128, Math.round(cssSize * dpr));
  if (canvas.width !== physical || canvas.height !== physical) {
    canvas.width = physical;
    canvas.height = physical;
  }
  gl.viewport(0, 0, canvas.width, canvas.height);
}

function uploadWaxTexture(state: PbrGlState, pressing: VinylPressing): void {
  const { gl } = state;
  const baked = bakeVinylTexture(pressing, WAX_TEXTURE_SIZE);
  const tex = state.waxTexture ?? gl.createTexture();
  if (!tex) return;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, baked.canvas);
  gl.bindTexture(gl.TEXTURE_2D, null);
  state.waxTexture = tex;
}

function uploadArtworkTexture(state: PbrGlState, dataUrl: string | null): void {
  const { gl } = state;
  if (!dataUrl) {
    state.artworkTexture = uploadSolidTexture(gl, state.artworkTexture, [24, 24, 28, 255]);
    state.hasArtwork = false;
    return;
  }

  const img = new Image();
  img.decoding = "async";
  img.onload = () => {
    if (state.disposed) return;
    const tex = state.artworkTexture ?? gl.createTexture();
    if (!tex) return;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.bindTexture(gl.TEXTURE_2D, null);
    state.artworkTexture = tex;
    state.hasArtwork = true;
    drawFrame(state);
  };
  img.onerror = () => {
    state.artworkTexture = uploadSolidTexture(gl, state.artworkTexture, [24, 24, 28, 255]);
    state.hasArtwork = false;
    drawFrame(state);
  };
  img.src = dataUrl;
}

function uploadSolidTexture(
  gl: WebGL2RenderingContext,
  existing: WebGLTexture | null,
  rgba: [number, number, number, number],
): WebGLTexture | null {
  const tex = existing ?? gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array(rgba),
  );
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

function getUniform(state: PbrGlState, name: string): WebGLUniformLocation | null {
  let loc = state.uniforms.get(name);
  if (loc === undefined) {
    loc = state.gl.getUniformLocation(state.program, name);
    state.uniforms.set(name, loc);
  }
  return loc;
}

function drawFrame(state: PbrGlState): void {
  const { gl, program, pressing, liquid } = state;
  if (state.disposed || gl.isContextLost()) return;

  const nowSec = performance.now() / 1000;
  const audio = sampleAudioFrame(state.isPlaying);
  const { physics } = pressing;

  // Pass 1: Step rotating shallow-water fluid simulation for Liquid-Filled discs
  if (physics.materialClass === "liquid" && liquid) {
    const writeIndex = 1 - liquid.readIndex;
    gl.bindFramebuffer(gl.FRAMEBUFFER, liquid.fbos[writeIndex]);
    gl.viewport(0, 0, liquid.size, liquid.size);
    gl.useProgram(liquid.program);
    gl.bindVertexArray(state.vao);
    gl.disable(gl.BLEND);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, liquid.textures[liquid.readIndex]);
    gl.uniform1i(gl.getUniformLocation(liquid.program, "uPrevState"), 2);
    gl.uniform2f(
      gl.getUniformLocation(liquid.program, "uTexelSize"),
      1 / liquid.size,
      1 / liquid.size,
    );
    gl.uniform1f(gl.getUniformLocation(liquid.program, "uTime"), nowSec);
    gl.uniform1f(gl.getUniformLocation(liquid.program, "uAngularVel"), state.velocity);
    gl.uniform1f(
      gl.getUniformLocation(liquid.program, "uAngularAccel"),
      state.velocity - state.prevVelocity,
    );
    gl.uniform1f(gl.getUniformLocation(liquid.program, "uSubBass"), audio.subBass);
    gl.uniform1f(gl.getUniformLocation(liquid.program, "uBeatOnset"), audio.beatOnset);
    gl.uniform1f(
      gl.getUniformLocation(liquid.program, "uSeed"),
      (pressing.seedHash % 100000) / 100000,
    );

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    liquid.readIndex = writeIndex;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
  }

  // Pass 2: Cook-Torrance PBR Disc Render
  gl.useProgram(program);
  gl.bindVertexArray(state.vao);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, state.waxTexture);
  gl.uniform1i(getUniform(state, "uWaxMap"), 0);

  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, state.artworkTexture);
  gl.uniform1i(getUniform(state, "uArtwork"), 1);

  if (liquid) {
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, liquid.textures[liquid.readIndex]);
    gl.uniform1i(getUniform(state, "uLiquidMap"), 2);
  }

  const isDarkTheme =
    typeof document === "undefined" ||
    document.documentElement.getAttribute("data-theme") !== "glass";

  gl.uniform1f(getUniform(state, "uTime"), nowSec);
  gl.uniform1f(getUniform(state, "uRotation"), state.rotation);
  gl.uniform1f(getUniform(state, "uVelocity"), state.velocity);
  gl.uniform2f(getUniform(state, "uMouse"), state.mouse[0], state.mouse[1]);
  gl.uniform1f(getUniform(state, "uSeed"), (pressing.seedHash % 100000) / 100000);
  gl.uniform1i(getUniform(state, "uMaterialClass"), physics.shaderMaterialId);
  gl.uniform1i(getUniform(state, "uHasArtwork"), state.hasArtwork ? 1 : 0);
  gl.uniform1i(getUniform(state, "uIsDarkTheme"), isDarkTheme ? 1 : 0);

  gl.uniform3f(
    getUniform(state, "uPrimary"),
    pressing.colors.primary.r / 255,
    pressing.colors.primary.g / 255,
    pressing.colors.primary.b / 255,
  );
  gl.uniform3f(
    getUniform(state, "uSecondary"),
    pressing.colors.secondary.r / 255,
    pressing.colors.secondary.g / 255,
    pressing.colors.secondary.b / 255,
  );
  gl.uniform3f(
    getUniform(state, "uAccent"),
    pressing.colors.accent.r / 255,
    pressing.colors.accent.g / 255,
    pressing.colors.accent.b / 255,
  );
  gl.uniform3f(
    getUniform(state, "uDeep"),
    pressing.colors.deep.r / 255,
    pressing.colors.deep.g / 255,
    pressing.colors.deep.b / 255,
  );
  gl.uniform3f(
    getUniform(state, "uHighlight"),
    pressing.colors.highlight.r / 255,
    pressing.colors.highlight.g / 255,
    pressing.colors.highlight.b / 255,
  );

  const { pbr } = physics;
  gl.uniform1f(getUniform(state, "uMetalness"), pbr.metalness);
  gl.uniform1f(getUniform(state, "uRoughness"), pbr.roughness);
  gl.uniform1f(getUniform(state, "uClearcoat"), pbr.clearcoat);
  gl.uniform1f(getUniform(state, "uClearcoatRoughness"), pbr.clearcoatRoughness);
  gl.uniform1f(getUniform(state, "uIor"), pbr.ior);
  gl.uniform1f(getUniform(state, "uAnisotropy"), pbr.anisotropy);
  gl.uniform1f(getUniform(state, "uIridescence"), pbr.iridescence);
  gl.uniform1f(getUniform(state, "uDispersion"), pbr.dispersion);
  gl.uniform1f(getUniform(state, "uTranslucency"), pbr.translucency);
  gl.uniform1f(getUniform(state, "uSubsurfaceDepth"), pbr.subsurfaceDepth);
  gl.uniform1f(getUniform(state, "uGrooveDepth"), pbr.grooveDepth);

  gl.uniform1f(getUniform(state, "uSubBass"), audio.subBass);
  gl.uniform1f(getUniform(state, "uVocals"), audio.vocals);
  gl.uniform1f(getUniform(state, "uAir"), audio.air);
  gl.uniform1f(getUniform(state, "uBeatOnset"), audio.beatOnset);

  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindVertexArray(null);
}

function cleanupState(state: PbrGlState | null): void {
  if (!state) return;
  state.disposed = true;
  const { gl } = state;
  if (state.waxTexture) gl.deleteTexture(state.waxTexture);
  if (state.artworkTexture) gl.deleteTexture(state.artworkTexture);
  if (state.liquid) {
    gl.deleteTexture(state.liquid.textures[0]);
    gl.deleteTexture(state.liquid.textures[1]);
    gl.deleteFramebuffer(state.liquid.fbos[0]);
    gl.deleteFramebuffer(state.liquid.fbos[1]);
    gl.deleteProgram(state.liquid.program);
  }
  if (state.vao) gl.deleteVertexArray(state.vao);
  gl.deleteProgram(state.program);
}
