// src/components/VinylRecord/index.tsx
// Physically based WebGL2 disc centerpiece with automatic Eco/CSS fallback,
// material-coupled inertia & wobble, and world-space mouse-tracking studio light.

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useVinylRotation } from "../../hooks/useVinylRotation";
import type { TrackChangeDirection } from "../../lib/trackTransition/types";
import type { VinylPressing } from "../../lib/vinyl/pressingEngine";
import { getAppliedVinylPressing } from "../../lib/themes/applier";
import { VinylPbrCanvas } from "./VinylPbrCanvas";
import type { VinylPbrHandle } from "./VinylPbrCanvas";
import "./VinylRecord.css";
import "./pressings.css";

interface VinylRecordProps {
  isPlaying: boolean;
  vinylWobble?: boolean;
  artworkDataUrl: string | null;
  trackTitle: string;
  size?: number;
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
  const shaderRef = useRef<VinylPbrHandle>(null);
  const mouseFrameRef = useRef<number | null>(null);
  const latestMouseRef = useRef<{ x: number; y: number } | null>(null);
  const [shaderReady, setShaderReady] = useState(false);
  const [isEco, setIsEco] = useState(
    () =>
      typeof document !== "undefined" &&
      document.documentElement.dataset.quality === "eco",
  );
  const [wobbleStyle, setWobbleStyle] = useState<{ scale: number; durationSec: number }>(() => {
    const initial = getAppliedVinylPressing();
    return {
      scale: initial?.physics.wobbleScale ?? 1,
      durationSec: initial ? 1 / Math.max(0.2, initial.physics.wobbleHz) : 1.8,
    };
  });

  useEffect(() => {
    const updateEco = () =>
      setIsEco(document.documentElement.dataset.quality === "eco");
    const observer = new MutationObserver(updateEco);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-quality"],
    });
    updateEco();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const handlePressing = (event: Event) => {
      const detail = (event as CustomEvent<VinylPressing | null>).detail;
      if (!detail) return;
      setWobbleStyle({
        scale: detail.physics.wobbleScale,
        durationSec: 1 / Math.max(0.2, detail.physics.wobbleHz),
      });
    };
    window.addEventListener("vinyldeck:vinyl-pressing", handlePressing);
    return () =>
      window.removeEventListener("vinyldeck:vinyl-pressing", handlePressing);
  }, []);

  const webglActive = !isEco;

  useVinylRotation({
    isPlaying,
    skipDirection: trackChangeDirection,
    skipNonce: trackChangeNonce,
    onFrame:
      webglActive && shaderReady
        ? ({ rotation, velocity }) => {
            shaderRef.current?.setRotation(rotation, velocity, isPlaying);
          }
        : undefined,
  });

  const flushMouseSheen = useCallback(() => {
    mouseFrameRef.current = null;
    const latestMouse = latestMouseRef.current;
    if (!latestMouse) return;

    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const rect = wrapper.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const angle =
      Math.atan2(latestMouse.y - centerY, latestMouse.x - centerX) *
      (180 / Math.PI);

    if (sheenRef.current) {
      sheenRef.current.style.transform = `rotate(${angle + 90}deg)`;
    }

    if (webglActive && shaderReady) {
      const x = (latestMouse.x - rect.left) / Math.max(rect.width, 1);
      const y = (latestMouse.y - rect.top) / Math.max(rect.height, 1);
      shaderRef.current?.setMouse(x, y);
    }
  }, [webglActive, shaderReady]);

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (document.documentElement.dataset.quality === "eco") return;
      latestMouseRef.current = { x: e.clientX, y: e.clientY };
      if (mouseFrameRef.current === null) {
        mouseFrameRef.current = window.requestAnimationFrame(flushMouseSheen);
      }
    },
    [flushMouseSheen],
  );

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

  const fallbackLabel = trackTitle
    ? trackTitle.charAt(0).toUpperCase()
    : "VINYLDECK";
  const isEmptyLabel = !trackTitle;
  const usingPbr = webglActive && shaderReady;

  return (
    <div
      ref={wrapperRef}
      className={`vinyl-wrapper${isPlaying && vinylWobble ? " vinyl-wrapper--playing" : ""}${usingPbr ? " vinyl-wrapper--shader-ready" : " vinyl-wrapper--css-renderer"}`}
      style={
        {
          "--vinyl-size": `${size}px`,
          "--vinyl-wobble-scale": wobbleStyle.scale.toFixed(2),
          "--vinyl-wobble-duration": `${wobbleStyle.durationSec.toFixed(2)}s`,
        } as CSSProperties
      }
      data-renderer={usingPbr ? "webgl" : "css"}
    >
      <div className={`vinyl-glow${isPlaying ? " playing" : ""}`} />
      <div className="vinyl-counter-a" />
      <div className="vinyl-counter-b" />

      <div
        className="vinyl-disc"
        id="vinyl-disc"
        aria-label={`Vinyl record${isPlaying ? " spinning" : " paused"}`}
      >
        {webglActive && (
          <VinylPbrCanvas
            ref={shaderRef}
            artworkDataUrl={artworkDataUrl}
            size={size}
            isPlaying={isPlaying}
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
