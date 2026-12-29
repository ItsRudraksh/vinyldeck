// src/components/VinylRecord/index.tsx
// Pigments, grooves and printed label rotate together. Room light and cursor
// reflections sit on the wrapper in screen space.

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useVinylRotation } from "../../hooks/useVinylRotation";
import type { TrackChangeDirection } from "../../lib/trackTransition/types";
import { VinylShaderCanvas } from "./VinylShaderCanvas";
import type { VinylShaderHandle } from "./VinylShaderCanvas";
import "./VinylRecord.css";
import "./pressings.css";

// DORMANT EXPERIMENT: WebGL vinyl renderer.
// Keep hardcoded OFF for now. User-visible gain was not clear, lag was visible.
// Future pass may re-enable after stronger material/lighting work + perf proof.
const ENABLE_WEBGL_VINYL = false;

interface VinylRecordProps {
  isPlaying: boolean;
  vinylWobble?: boolean;
  artworkDataUrl: string | null;
  trackTitle: string;
  size?: number; // px, default 420
  trackChangeDirection?: TrackChangeDirection;
  trackChangeNonce?: number;
}

export function VinylRecord({
  isPlaying,
  vinylWobble = true,
  artworkDataUrl,
  trackTitle,
  size = 420,
  trackChangeDirection = "unknown",
  trackChangeNonce = 0,
}: VinylRecordProps) {
  const sheenRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const shaderRef = useRef<VinylShaderHandle>(null);
  const mouseFrameRef = useRef<number | null>(null);
  const latestMouseRef = useRef<{ x: number; y: number } | null>(null);
  const [shaderReady, setShaderReady] = useState(false);

  // Single RAF loop drives CSS rotation and feeds WebGL uniforms.
  useVinylRotation({
    isPlaying,
    skipDirection: trackChangeDirection,
    skipNonce: trackChangeNonce,
    onFrame:
      ENABLE_WEBGL_VINYL && shaderReady
        ? ({ rotation, velocity }) => {
            shaderRef.current?.setRotation(rotation, velocity);
          }
        : undefined,
  });

  // Mouse-tracking specular highlight.
  // Direct DOM mutation — zero React re-renders on mousemove.
  const flushMouseSheen = useCallback(() => {
    mouseFrameRef.current = null;
    const latestMouse = latestMouseRef.current;
    if (!latestMouse || !sheenRef.current) return;

    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const rect = wrapper.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const angle =
      Math.atan2(latestMouse.y - centerY, latestMouse.x - centerX) *
      (180 / Math.PI);

    sheenRef.current.style.transform = `rotate(${angle + 90}deg)`;

    if (ENABLE_WEBGL_VINYL) {
      const x = (latestMouse.x - rect.left) / Math.max(rect.width, 1);
      const y = (latestMouse.y - rect.top) / Math.max(rect.height, 1);
      shaderRef.current?.setMouse(x, y);
    }
  }, []);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!sheenRef.current || document.documentElement.dataset.quality === "eco") return;
    latestMouseRef.current = { x: e.clientX, y: e.clientY };
    if (mouseFrameRef.current === null) {
      mouseFrameRef.current = window.requestAnimationFrame(flushMouseSheen);
    }
  }, [flushMouseSheen]);

  useEffect(() => {
    window.addEventListener("mousemove", handleMouseMove, { passive: true });
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      if (mouseFrameRef.current !== null) {
        window.cancelAnimationFrame(mouseFrameRef.current);
        mouseFrameRef.current = null;
      }
    };
  }, [handleMouseMove]);

  // Empty app state uses a brand wordmark; artwork-missing tracks use first letter.
  const fallbackLabel = trackTitle
    ? trackTitle.charAt(0).toUpperCase()
    : "VINYLDECK";
  const isEmptyLabel = !trackTitle;

  return (
    <div
      ref={wrapperRef}
      className={`vinyl-wrapper${isPlaying && vinylWobble ? " vinyl-wrapper--playing" : ""}${ENABLE_WEBGL_VINYL && shaderReady ? " vinyl-wrapper--shader-ready" : " vinyl-wrapper--css-renderer"}`}
      style={{ "--vinyl-size": `${size}px` } as CSSProperties}
      data-renderer={ENABLE_WEBGL_VINYL && shaderReady ? "webgl" : "css"}
    >
      {/* Layer 0: Glow bloom — behind everything */}
      <div className={`vinyl-glow${isPlaying ? " playing" : ""}`} />

      {/* Layers 1–2: Fixed light-source reflection overlays outside the rotating disc. */}
      <div className="vinyl-counter-a" />
      <div className="vinyl-counter-b" />

      {/* Layer 3: The disc — rotation applied via RAF on id="vinyl-disc" */}
      <div
        className="vinyl-disc"
        id="vinyl-disc"
        aria-label={`Vinyl record${isPlaying ? " spinning" : " paused"}`}
      >
        {/* DORMANT EXPERIMENT: WebGL vinyl renderer mount, gated hard-OFF above. */}
        {ENABLE_WEBGL_VINYL && (
          <VinylShaderCanvas
            ref={shaderRef}
            artworkDataUrl={artworkDataUrl}
            size={size}
            onReadyChange={setShaderReady}
          />
        )}
        <div className="vinyl-pressing-base" />
        <div className="vinyl-pressing-texture" />
        <div className="vinyl-pressing-depth" />
        <div className="vinyl-grooves" />
        <div className="vinyl-reflection" />
        <div className="vinyl-label-ring" />

        <div className="vinyl-label">
          {artworkDataUrl ? (
            <img src={artworkDataUrl} alt={trackTitle} draggable={false} />
          ) : (
            <div
              className={`vinyl-label-fallback${isEmptyLabel ? " vinyl-label-fallback--empty" : ""}`}
            >
              <span>{fallbackLabel}</span>
            </div>
          )}
        </div>
      </div>
      <div className="vinyl-sheen" ref={sheenRef} />
    </div>
  );
}
