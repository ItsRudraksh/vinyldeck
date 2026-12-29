// src/App.tsx
// Root component. Hydrates backend-approved settings, starts the real-time
// WASAPI audio reactor, attaches the runtime playback source, and routes the
// current window to MainView or MiniView.

import { Suspense, lazy, useEffect, useState } from "react";
import {
  setAudioReactiveEnabled,
  startAudioReactor,
  stopAudioReactor,
} from "./lib/audio/audioReactor";
import { createPlaybackSource } from "./lib/playback/sourceFactory";
import { useVinylDeckStore } from "./lib/playback/store";
import {
  loadSettings,
  sanitizeSettingsForTheme,
  subscribeToSettingsChanges,
} from "./lib/settings";
import { applyVisualMode, resetAmbientColors } from "./lib/themes/applier";
import {
  getCurrentRenderWindowMode,
  setNativeAlwaysOnTop,
  setNativeWindowMode,
} from "./lib/window";
import type { RenderWindowMode } from "./lib/window/types";
import { LiquidGlassFilters } from "./components/LiquidGlass";
import { useRenderQuality } from "./hooks/useRenderQuality";
const MainView = lazy(() =>
  import("./views/MainView").then((module) => ({ default: module.MainView })),
);
const MiniView = lazy(() =>
  import("./views/MiniView").then((module) => ({ default: module.MiniView })),
);

function App() {
  const setSource = useVinylDeckStore((s) => s.setSource);
  const clearSource = useVinylDeckStore((s) => s.clearSource);
  const [renderMode, setRenderMode] = useState<RenderWindowMode | null>(null);
  useRenderQuality();

  useEffect(() => {
    const source = createPlaybackSource();
    let unsubscribeSettings = () => {};
    let cancelled = false;

    function applySettings(settings: Awaited<ReturnType<typeof loadSettings>>) {
      const safeSettings = sanitizeSettingsForTheme(settings);
      useVinylDeckStore.getState().hydrateSettings(safeSettings);
      setAudioReactiveEnabled(safeSettings.audioReactive);
      applyVisualMode(safeSettings.theme, safeSettings.ambientMode);
      if (safeSettings.ambientMode === "off") resetAmbientColors();
      return safeSettings;
    }

    async function start() {
      const [currentRenderMode, loadedSettings] = await Promise.all([
        getCurrentRenderWindowMode(),
        loadSettings(),
      ]);
      if (cancelled) return;

      const settings = applySettings(loadedSettings);
      setRenderMode(currentRenderMode);
      void startAudioReactor();

      unsubscribeSettings = await subscribeToSettingsChanges((nextSettings) => {
        applySettings(nextSettings);
      });
      if (cancelled) {
        unsubscribeSettings();
        return;
      }

      // Only main window applies persisted native window state at startup.
      if (currentRenderMode === "main") {
        await setNativeWindowMode(
          settings.windowMode === "mini" ? "main" : settings.windowMode,
        );
        await setNativeAlwaysOnTop(settings.alwaysOnTop);
      }

      setSource(source);
    }

    void start();

    // Cleanup on unmount (hot reload safe)
    return () => {
      cancelled = true;
      unsubscribeSettings();
      void stopAudioReactor();
      clearSource(source);
    };
    // setSource/clearSource are stable (Zustand actions, never change)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (renderMode === null) return null;

  const view = renderMode === "mini" ? <MiniView /> : <MainView />;

  return (
    <>
      <LiquidGlassFilters />
      <Suspense fallback={null}>{view}</Suspense>
    </>
  );
}

export default App;
