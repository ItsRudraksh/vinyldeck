// src/components/AmbientLayer/index.tsx
// Full-bleed shell lighting with GPU procedural living backgrounds
// (Kawarp fluid, Optical Caustics, Volumetric Shafts, Studio Beam) and
// graceful CSS fallback in Eco mode.

import { useEffect, useState } from "react";
import { selectIsPlaying, useVinylDeckStore } from "../../lib/playback/store";
import { applyAmbientMode } from "../../lib/themes/applier";
import type { AmbientModeId, ThemeId } from "../../lib/themes/applier";
import { AmbientShaderCanvas } from "./AmbientShaderCanvas";
import "./AmbientLayer.css";

interface AmbientLayerProps {
  filmGrain?: boolean;
  mode?: AmbientModeId;
  theme?: ThemeId;
  shaderEnabled?: boolean;
}

export function AmbientLayer({
  filmGrain = true,
  mode = "kawarp",
  theme = "noir",
  shaderEnabled = true,
}: AmbientLayerProps) {
  useEffect(() => {
    applyAmbientMode(mode);
  }, [mode]);

  const [isEco, setIsEco] = useState(
    () => typeof document !== "undefined" && document.documentElement.dataset.quality === "eco",
  );

  useEffect(() => {
    const update = () => {
      setIsEco(document.documentElement.dataset.quality === "eco");
    };
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-quality"],
    });
    update();
    return () => observer.disconnect();
  }, []);

  const artAmbient = mode !== "off";
  const playing = useVinylDeckStore(selectIsPlaying);
  const useGpuShader = artAmbient && shaderEnabled && !isEco;

  return (
    <div
      className={`ambient-layer ambient-layer--theme-${theme}${artAmbient ? " ambient-layer--art" : " ambient-layer--off"}${useGpuShader ? " ambient-layer--gpu" : ""}`}
      aria-hidden="true"
    >
      <div className="ambient-layer__base" />
      <div className="ambient-layer__velvet" />

      {useGpuShader ? (
        <AmbientShaderCanvas mode={mode} theme={theme} isPlaying={playing} />
      ) : (
        <div
          className="ambient-layer__orb ambient-layer__field"
          style={{ animationPlayState: playing ? "running" : "paused" }}
        />
      )}

      <div className="ambient-layer__readability" />
      <div className="ambient-layer__vignette" />
      {filmGrain && <div className="ambient-layer__grain" />}
    </div>
  );
}
