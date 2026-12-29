// src/components/AmbientLayer/index.tsx
// Full-bleed shell lighting with an optional album-derived field.

import { useEffect } from "react";
import { selectIsPlaying, useVinylDeckStore } from "../../lib/playback/store";
import { applyAmbientMode } from "../../lib/themes/applier";
import type { AmbientModeId, ThemeId } from "../../lib/themes/applier";
import "./AmbientLayer.css";

interface AmbientLayerProps {
  filmGrain?: boolean;
  mode?: AmbientModeId;
  theme?: ThemeId;
  /** Kept for backwards call-site compatibility; shaders are intentionally disabled here. */
  shaderEnabled?: boolean;
}

export function AmbientLayer({
  filmGrain = true,
  mode = "off",
  theme = "noir",
}: AmbientLayerProps) {
  useEffect(() => {
    applyAmbientMode(mode);
  }, [mode]);

  const artAmbient = mode !== "off";
  const playing = useVinylDeckStore(selectIsPlaying);

  return (
    <div
      className={`ambient-layer ambient-layer--theme-${theme}${artAmbient ? " ambient-layer--art" : " ambient-layer--off"}`}
      aria-hidden="true"
    >
      <div className="ambient-layer__base" />
      <div className="ambient-layer__velvet" />

      <div className="ambient-layer__orb ambient-layer__field" style={{ animationPlayState: playing ? "running" : "paused" }} />

      <div className="ambient-layer__readability" />
      <div className="ambient-layer__vignette" />
      {filmGrain && <div className="ambient-layer__grain" />}
    </div>
  );
}
