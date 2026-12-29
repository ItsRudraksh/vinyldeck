// src/components/AmbientLayer/index.tsx
// Full-bleed shell lighting with GPU procedural living backgrounds
// (Auto Paired, Kawarp fluid, Optical Caustics, Volumetric Shafts, Studio Beam, Aurora)
// and graceful CSS fallback in Eco mode.

import { useEffect, useState } from "react";
import { selectIsPlaying, useVinylDeckStore } from "../../lib/playback/store";
import {
  applyAmbientMode,
  getAppliedVinylPressing,
  type AmbientModeId,
  type ThemeId,
  type VinylPressingEvent,
} from "../../lib/themes/applier";
import { getPairedAmbientMode, type VinylPressingRecipe } from "../../lib/vinyl/pressingEngine";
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
  mode = "auto",
  theme = "noir",
  shaderEnabled = true,
}: AmbientLayerProps) {
  useEffect(() => {
    applyAmbientMode(mode);
  }, [mode]);

  const [isEco, setIsEco] = useState(
    () => typeof document !== "undefined" && document.documentElement.dataset.quality === "eco",
  );
  const [activeRecipe, setActiveRecipe] = useState<VinylPressingRecipe | null>(
    () => getAppliedVinylPressing()?.recipe ?? null,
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

  useEffect(() => {
    const onPressing = (event: Event) => {
      const custom = event as VinylPressingEvent;
      setActiveRecipe(custom.detail?.recipe ?? null);
    };
    window.addEventListener("vinyldeck:vinyl-pressing", onPressing);
    setActiveRecipe(getAppliedVinylPressing()?.recipe ?? null);
    return () => {
      window.removeEventListener("vinyldeck:vinyl-pressing", onPressing);
    };
  }, []);

  const resolvedMode: AmbientModeId =
    mode === "auto" ? getPairedAmbientMode(activeRecipe) : mode;

  useEffect(() => {
    document.documentElement.setAttribute("data-ambient-resolved", resolvedMode);
  }, [resolvedMode]);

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
        <AmbientShaderCanvas mode={resolvedMode} theme={theme} isPlaying={playing} />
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
