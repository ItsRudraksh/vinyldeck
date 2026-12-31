import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent,
} from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";
import { AmbientLayer } from "../components/AmbientLayer";
import { AppContextMenu } from "../components/AppContextMenu";
import type { AppContextMenuAction } from "../components/AppContextMenu";
import { Controls } from "../components/Controls";
import { LyricsStage } from "../components/LyricsStage";
import { TrackInfo } from "../components/TrackInfo";
import { VinylRecord } from "../components/VinylRecord";
import { useColorExtraction } from "../hooks/useColorExtraction";
import { useKeyboardShortcuts } from "../hooks/useKeyboardShortcuts";
import { useLyrics } from "../hooks/useLyrics";
import type { LyricsStatus } from "../hooks/useLyrics";
import { commitSettings } from "../lib/settings";
import type { SettingsPatch } from "../lib/settings";
import {
  getMiniSurfaceCycleLabel,
  getMiniSurfacePatch,
  getNextMiniSurface,
  resolveMiniSurface,
} from "../lib/settings/miniSurface";
import { setNativeWindowMode } from "../lib/window";
import {
  EMPTY_PLAYBACK,
  selectArtwork,
  selectIsPlaying,
  selectPlayback,
  selectSettings,
  selectTheme,
  selectTrackChangeDirection,
  selectTrackChangeNonce,
  useVinylDeckStore,
} from "../lib/playback/store";
import "./MiniView.css";

const MINI_CONTROLS_HIDE_MS = 1400;
const MINI_MIN_AXIS = 160;
const MINI_MAX_AXIS = 600;
const CONTROLS_BASE_WIDTH = 190;
const CONTROLS_BASE_HEIGHT = 74;

const INTERACTIVE_DRAG_IGNORE_SELECTOR =
  "button:not(:disabled), a, input, textarea, select, [role='button'], [role='menuitem'], [role='menu'], .app-context-menu, .mini-view__controls, .mini-view__return, .lyrics-plain__scroll";

/**
 * Class toggled on <html> only inside the Mini window's own document, so it
 * never leaks into Main/Fullscreen (separate WebView, separate DOM). Lets
 * global.css drop body/#root to transparent for both Acrylic and Widget surfaces.
 */
const MINI_TRANSPARENT_HTML_CLASS = "mini-transparent-active";

type MiniLayoutMode = "compact" | "stacked" | "horizontal" | "widget";

interface MiniLayoutMetrics {
  width: number;
  height: number;
  mode: MiniLayoutMode;
  vinylSize: number;
  controlsScale: number;
  showTrack: boolean;
  showAlbum: boolean;
  showWidgetTitle: boolean;
  padX: number;
  padY: number;
  gap: number;
  titleSize: number;
  artistSize: number;
  albumSize: number;
  returnSize: number;
  returnOffset: number;
  controlsBottom: number;
  widgetTitleBottom: number;
}

export function MiniView() {
  const playback = useVinylDeckStore(selectPlayback);
  const rawIsPlaying = useVinylDeckStore(selectIsPlaying);
  const rawArtworkDataUrl = useVinylDeckStore(selectArtwork);
  const theme = useVinylDeckStore(selectTheme);
  const settings = useVinylDeckStore(selectSettings);
  const trackChangeDirection = useVinylDeckStore(selectTrackChangeDirection);
  const trackChangeNonce = useVinylDeckStore(selectTrackChangeNonce);
  const source = useVinylDeckStore((s) => s.source);
  const markTrackChangeIntent = useVinylDeckStore(
    (s) => s.markTrackChangeIntent,
  );
  const devForceEmpty = useVinylDeckStore((s) => s.devForceEmpty);

  const surface = resolveMiniSurface(settings);
  const isLyricsWidget = surface === "lyrics";
  const isVinylWidget = surface === "widget";
  const isWidget = isVinylWidget || isLyricsWidget;
  const isAcrylic = surface === "acrylic";
  const isTransparentSurface = isWidget || isAcrylic;

  useKeyboardShortcuts({ renderMode: "mini" });

  const effectivePlayback = devForceEmpty ? EMPTY_PLAYBACK : playback;
  const isPlaying = devForceEmpty ? false : rawIsPlaying;
  const artworkDataUrl = devForceEmpty ? null : rawArtworkDataUrl;
  const trackTitle = effectivePlayback.track.trim();
  const hasTrack = Boolean(trackTitle);

  const lyrics = useLyrics(
    {
      track: effectivePlayback.track,
      artist: effectivePlayback.artist,
      album: effectivePlayback.album,
      duration: effectivePlayback.duration,
      sourceName: effectivePlayback.sourceName,
    },
    {
      enabled: isLyricsWidget && hasTrack,
      romanized: settings.lyricsAutoRomanize || settings.lyricsRomanized,
      translated: settings.lyricsTranslated,
      targetLang: settings.lyricsTargetLang,
    },
  );

  // Guard against previous-track doc/status flash on track switches.
  const currentLyricsDoc =
    lyrics.document &&
    lyrics.trackKey &&
    lyrics.document.trackKey === lyrics.trackKey
      ? lyrics.document
      : null;
  const lyricsWidgetStatus: LyricsStatus = !hasTrack
    ? "idle"
    : currentLyricsDoc
      ? lyrics.status
      : lyrics.status === "error"
        ? "error"
        : "loading";

  const [controlsVisible, setControlsVisible] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);

  const layout = useMiniLayout(isWidget);
  const controlsShown = isWidget
    ? isHovered || controlsVisible
    : controlsVisible;

  const miniStyle = {
    "--mini-pad-x": `${layout.padX}px`,
    "--mini-pad-y": `${layout.padY}px`,
    "--mini-gap": `${layout.gap}px`,
    "--mini-controls-scale": layout.controlsScale,
    "--mini-controls-bottom": `${layout.controlsBottom}px`,
    "--mini-widget-title-bottom": `${layout.widgetTitleBottom}px`,
    "--mini-title-size": `${layout.titleSize}px`,
    "--mini-artist-size": `${layout.artistSize}px`,
    "--mini-album-size": `${layout.albumSize}px`,
    "--mini-return-size": `${layout.returnSize}px`,
    "--mini-return-icon-size": `${Math.round(layout.returnSize * 0.52)}px`,
    "--mini-return-offset": `${layout.returnOffset}px`,
  } as CSSProperties;

  const clearControlsTimer = useCallback(() => {
    if (controlsTimerRef.current) {
      clearTimeout(controlsTimerRef.current);
      controlsTimerRef.current = null;
    }
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    clearControlsTimer();
    controlsTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
      controlsTimerRef.current = null;
    }, MINI_CONTROLS_HIDE_MS);
  }, [clearControlsTimer]);

  function handleMouseEnter() {
    setIsHovered(true);
    revealControls();
  }

  function handleMouseLeave() {
    setIsHovered(false);
    if (isWidget) {
      clearControlsTimer();
      setControlsVisible(false);
    }
  }

  function handleMouseDown(event: MouseEvent<HTMLElement>) {
    revealControls();
    if (event.button !== 0 || settings.miniLocked || !isTauri()) return;

    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(INTERACTIVE_DRAG_IGNORE_SELECTOR)) return;

    void getCurrentWindow()
      .startDragging()
      .catch((error) => {
        console.warn("[Window] Mini drag failed:", error);
      });
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (
      event.key !== "ContextMenu" &&
      !(event.shiftKey && event.key === "F10")
    ) {
      return;
    }

    // Fallback when WebView2 does not emit a native contextmenu event on Shift+F10 / Menu.
    window.requestAnimationFrame(() => {
      if (rootRef.current?.querySelector(".app-context-menu")) return;
      window.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: Math.round(window.innerWidth / 2),
          clientY: Math.round(window.innerHeight / 2),
        }),
      );
    });
  }

  useEffect(() => clearControlsTimer, [clearControlsTimer]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle(MINI_TRANSPARENT_HTML_CLASS, isTransparentSurface);
    return () => {
      root.classList.remove(MINI_TRANSPARENT_HTML_CLASS);
    };
  }, [isTransparentSurface]);

  useColorExtraction(isLyricsWidget ? null : artworkDataUrl, {
    ambientEnabled: !isTransparentSurface && settings.ambientMode !== "off",
    seed: `${effectivePlayback.album || effectivePlayback.track || "Unknown Album"}|${effectivePlayback.artist || "Unknown Artist"}`,
  });

  const commitMiniPatch = useCallback((patch: SettingsPatch, actionLabel: string) => {
    void commitSettings(patch)
      .then((nextSettings) => {
        useVinylDeckStore.getState().hydrateSettings(nextSettings);
      })
      .catch((error) => {
        console.warn(`[MiniView] ${actionLabel} failed:`, error);
      });
  }, []);

  const nextSurface = getNextMiniSurface(surface);

  const handleCycleSurface = useCallback(() => {
    commitMiniPatch(getMiniSurfacePatch(nextSurface), "Cycle surface");
  }, [commitMiniPatch, nextSurface]);

  const handleToggleLock = useCallback(() => {
    commitMiniPatch({ miniLocked: !settings.miniLocked }, "Toggle lock");
  }, [commitMiniPatch, settings.miniLocked]);

  const handleToggleSnap = useCallback(() => {
    commitMiniPatch({ miniSnap: !settings.miniSnap }, "Toggle snap");
  }, [commitMiniPatch, settings.miniSnap]);

  const handleReturnToMain = useCallback(() => {
    void commitSettings({ windowMode: "main" })
      .then((nextSettings) => {
        useVinylDeckStore.getState().hydrateSettings(nextSettings);
        return setNativeWindowMode("main");
      })
      .catch((error) => {
        console.warn("[MiniView] Return to main failed:", error);
      });
  }, []);

  function handlePlay() {
    source?.play();
  }

  function handlePause() {
    source?.pause();
  }

  function handleNext() {
    markTrackChangeIntent("next");
    source?.next();
  }

  function handlePrevious() {
    markTrackChangeIntent("previous");
    source?.previous();
  }

  const contextMenuActions = useMemo<AppContextMenuAction[]>(
    () => [
      {
        id: "cycle-surface",
        label: getMiniSurfaceCycleLabel(nextSurface),
        kbd: "B",
        onSelect: handleCycleSurface,
      },
      {
        id: "toggle-lock",
        label: settings.miniLocked ? "Unlock Position" : "Lock Position",
        kbd: "L",
        onSelect: handleToggleLock,
      },
      {
        id: "toggle-snap",
        label: settings.miniSnap ? "Disable Snap" : "Enable Snap",
        kbd: "G",
        onSelect: handleToggleSnap,
      },
      {
        id: "return-main",
        label: "Main Window",
        kbd: "M",
        onSelect: handleReturnToMain,
      },
    ],
    [
      handleCycleSurface,
      handleReturnToMain,
      handleToggleLock,
      handleToggleSnap,
      nextSurface,
      settings.miniLocked,
      settings.miniSnap,
    ],
  );

  const rootClassName = [
    "mini-view",
    `mini-view--surface-${surface}`,
    `mini-view--layout-${layout.mode}`,
    isTransparentSurface ? "mini-view--transparent" : "",
    isAcrylic ? "mini-view--acrylic" : "",
    isWidget ? "mini-view--widget" : "",
    isLyricsWidget ? "mini-view--lyrics" : "",
    layout.width < 216 ? "mini-view--narrow" : "",
    settings.miniLocked ? "mini-view--locked" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const noop = useCallback(() => {}, []);

  return (
    <main
      ref={rootRef}
      className={rootClassName}
      style={miniStyle}
      tabIndex={-1}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onMouseMove={revealControls}
      onMouseDown={handleMouseDown}
      onTouchStart={revealControls}
      onKeyDown={handleKeyDown}
    >
      {surface === "standard" && (
        <AmbientLayer
          filmGrain={settings.filmGrain}
          mode={settings.ambientMode}
          theme={theme}
        />
      )}

      {isLyricsWidget ? (
        <div className="mini-view__lyrics-stage">
          <LyricsStage
            key={lyrics.trackKey || "standby"}
            presentation="widget"
            layout="strip"
            fontFamily={settings.lyricsFontFamily}
            fontSize={settings.lyricsFontSize}
            status={lyricsWidgetStatus}
            document={currentLyricsDoc}
            isPlaying={isPlaying}
            isIdle={false}
            canSeek={false}
            duration={effectivePlayback.duration}
            showRomanized={settings.lyricsAutoRomanize || settings.lyricsRomanized}
            showTranslated={settings.lyricsTranslated}
            targetLang={settings.lyricsTargetLang}
            hasNonLatin={currentLyricsDoc ? lyrics.hasNonLatin : false}
            isSameAsTargetLang={
              currentLyricsDoc ? lyrics.isSameAsTargetLang : false
            }
            isEnriching={currentLyricsDoc ? lyrics.isEnriching : false}
            enrichmentNonce={lyrics.enrichmentNonce}
            onSeek={noop}
            onLayoutChange={noop}
            onToggleRomanized={noop}
            onToggleTranslated={noop}
            onRetry={lyrics.retry}
          />
        </div>
      ) : (
        <>
          <div className="mini-view__stage">
            <section className="mini-view__centerpiece" aria-label="Mini player">
              <VinylRecord
                isPlaying={isPlaying}
                vinylWobble={settings.vinylWobble}
                artworkDataUrl={artworkDataUrl}
                trackTitle={effectivePlayback.track}
                size={layout.vinylSize}
                trackChangeDirection={trackChangeDirection}
                trackChangeNonce={trackChangeNonce}
              />
            </section>

            {!isVinylWidget &&
              (layout.showTrack || layout.mode === "horizontal") && (
                <div className="mini-view__details">
                  {layout.showTrack && (
                    <div className="mini-view__track">
                      <TrackInfo
                        track={effectivePlayback.track || "Nothing Playing"}
                        artist={effectivePlayback.artist}
                        album={
                          layout.showAlbum ? effectivePlayback.album : undefined
                        }
                        direction={trackChangeDirection}
                        showTooltip={false}
                      />
                    </div>
                  )}

                  {layout.mode === "horizontal" && (
                    <div className="mini-view__controls-slot">
                      <div
                        className={`mini-view__controls${controlsShown ? " mini-view__controls--visible" : ""}`}
                      >
                        <Controls
                          isPlaying={isPlaying}
                          canControl={effectivePlayback.canControl}
                          canSkip={effectivePlayback.canSkip}
                          onPlay={handlePlay}
                          onPause={handlePause}
                          onNext={handleNext}
                          onPrevious={handlePrevious}
                          showTooltips={false}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

            {!isVinylWidget && layout.mode === "stacked" && (
              <div className="mini-view__controls-slot">
                <div
                  className={`mini-view__controls${controlsShown ? " mini-view__controls--visible" : ""}`}
                >
                  <Controls
                    isPlaying={isPlaying}
                    canControl={effectivePlayback.canControl}
                    canSkip={effectivePlayback.canSkip}
                    onPlay={handlePlay}
                    onPause={handlePause}
                    onNext={handleNext}
                    onPrevious={handlePrevious}
                    showTooltips={false}
                  />
                </div>
              </div>
            )}
          </div>

          {isVinylWidget && layout.showWidgetTitle && trackTitle && (
            <div
              className={`mini-view__widget-title${controlsShown ? " mini-view__widget-title--visible" : ""}`}
              aria-hidden={!controlsShown}
            >
              <span className="mini-view__widget-title-text">
                {trackTitle}
              </span>
            </div>
          )}

          {(isVinylWidget || layout.mode === "compact") && (
            <div
              className={`mini-view__controls mini-view__controls--floating${controlsShown ? " mini-view__controls--visible" : ""}`}
            >
              <Controls
                isPlaying={isPlaying}
                canControl={effectivePlayback.canControl}
                canSkip={effectivePlayback.canSkip}
                onPlay={handlePlay}
                onPause={handlePause}
                onNext={handleNext}
                onPrevious={handlePrevious}
                showTooltips={false}
              />
            </div>
          )}
        </>
      )}

      <button
        className={`mini-view__return${controlsShown ? " mini-view__return--visible" : ""}`}
        type="button"
        aria-label="Return to main window"
        onClick={(event) => {
          event.stopPropagation();
          handleReturnToMain();
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M8 4H4v4M4 4l6.5 6.5M16 20h4v-4M20 20l-6.5-6.5M20 8V4h-4M20 4l-6.5 6.5M4 16v4h4M4 20l6.5-6.5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      <AppContextMenu actions={contextMenuActions} />
    </main>
  );
}

function useMiniLayout(isWidget: boolean): MiniLayoutMetrics {
  const [size, setSize] = useState(readViewportSize);

  useEffect(() => {
    let rafId: number | null = null;

    function updateSize() {
      rafId = null;
      const next = readViewportSize();
      setSize((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next,
      );
    }

    function handleResize() {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateSize);
    }

    updateSize();
    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
  }, []);

  return useMemo(
    () => computeMiniLayout(size.width, size.height, isWidget),
    [size.height, size.width, isWidget],
  );
}

function readViewportSize() {
  if (typeof window === "undefined") {
    return { width: 280, height: 280 };
  }
  return {
    width: clamp(window.innerWidth, MINI_MIN_AXIS, MINI_MAX_AXIS),
    height: clamp(window.innerHeight, MINI_MIN_AXIS, MINI_MAX_AXIS),
  };
}

function computeMiniLayout(
  width: number,
  height: number,
  isWidget: boolean,
): MiniLayoutMetrics {
  const minSide = Math.min(width, height);
  const returnSize = Math.round(clamp(minSide * 0.11, 24, 36));
  const returnOffset = Math.round(clamp(minSide * 0.036, 6, 16));
  const titleSize = Math.round(clamp(minSide * 0.064, 14, 24));
  const artistSize = Math.round(clamp(minSide * 0.04, 10, 13));
  const albumSize = Math.round(clamp(minSide * 0.032, 9, 11));

  if (isWidget) {
    const padX = Math.max(10, Math.round(minSide * 0.06));
    const padY = padX;
    const vinylSize = Math.round(Math.min(width - padX * 2, height - padY * 2));
    const controlsScale = clamp(
      Math.min(
        (width - 16) / CONTROLS_BASE_WIDTH,
        (height * 0.34) / CONTROLS_BASE_HEIGHT,
        minSide / 390,
      ),
      0.58,
      1.0,
    );
    const controlsH = Math.round(CONTROLS_BASE_HEIGHT * controlsScale);
    const controlsBottom = Math.round(clamp(height * 0.04, 6, 18));
    const controlsClearance = controlsH + controlsBottom;
    const spaceBelowLabel = height / 2 - vinylSize * 0.19;
    const showWidgetTitle =
      width >= 220 && spaceBelowLabel >= controlsClearance + 34;

    return {
      width,
      height,
      mode: "widget",
      vinylSize,
      controlsScale,
      showTrack: false,
      showAlbum: false,
      showWidgetTitle,
      padX,
      padY,
      gap: 0,
      titleSize,
      artistSize,
      albumSize,
      returnSize,
      returnOffset,
      controlsBottom,
      widgetTitleBottom: controlsClearance + 8,
    };
  }

  const isHorizontal = width >= 280 && width >= height * 1.25;
  if (isHorizontal) {
    const padX = Math.round(clamp(width * 0.04, 10, 24));
    const padY = Math.round(clamp(height * 0.06, 8, 22));
    const gap = Math.round(clamp(width * 0.035, 10, 24));
    const vinylSize = Math.round(
      Math.min(height - padY * 2, width * 0.42),
    );
    const rightColW = width - padX * 2 - vinylSize - gap;
    const rightColH = height - padY * 2;
    const controlsScale = clamp(
      Math.min(
        rightColW / CONTROLS_BASE_WIDTH,
        (rightColH * 0.56) / CONTROLS_BASE_HEIGHT,
        minSide / 340,
      ),
      0.56,
      0.96,
    );
    const controlsH = Math.round(CONTROLS_BASE_HEIGHT * controlsScale);
    const hTitleSize = Math.round(clamp(minSide * 0.085, 14, 22));
    const hArtistSize = Math.round(clamp(minSide * 0.052, 10, 13));
    const hAlbumSize = Math.round(clamp(minSide * 0.042, 9, 11));
    const showTrack = rightColW >= 110 && rightColH >= controlsH + 38;
    const showAlbum =
      showTrack && height >= 210 && rightColH >= controlsH + 68;

    return {
      width,
      height,
      mode: "horizontal",
      vinylSize,
      controlsScale,
      showTrack,
      showAlbum,
      showWidgetTitle: false,
      padX,
      padY,
      gap: Math.round(clamp(height * 0.05, 6, 14)),
      titleSize: hTitleSize,
      artistSize: hArtistSize,
      albumSize: hAlbumSize,
      returnSize,
      returnOffset,
      controlsBottom: 0,
      widgetTitleBottom: 0,
    };
  }

  const padX = Math.round(clamp(width * 0.05, 8, 24));
  const padY = Math.round(clamp(height * 0.045, 8, 22));
  const gap = Math.round(clamp(height * 0.025, 6, 14));
  const controlsScale = clamp(
    Math.min(
      (width - padX * 2) / CONTROLS_BASE_WIDTH,
      (height * 0.3) / CONTROLS_BASE_HEIGHT,
      minSide / 380,
    ),
    0.58,
    1.0,
  );
  const controlsH = Math.round(CONTROLS_BASE_HEIGHT * controlsScale);
  const trackNeededH = Math.round(titleSize * 1.25 + artistSize * 1.25 + 6);
  const albumNeededH = Math.round(albumSize * 1.25 + 3);
  const minDisc = Math.min(116, Math.round((width - padX * 2) * 0.72));
  const availableForDisc =
    height - padY * 2 - controlsH - trackNeededH - gap * 2;
  const showTrack = height >= 220 && availableForDisc >= minDisc;

  if (showTrack) {
    const showAlbum =
      height >= 330 && availableForDisc - albumNeededH >= 160;
    const vinylSize = Math.round(
      Math.min(
        width - padX * 2,
        availableForDisc - (showAlbum ? albumNeededH : 0),
      ),
    );

    return {
      width,
      height,
      mode: "stacked",
      vinylSize,
      controlsScale,
      showTrack: true,
      showAlbum,
      showWidgetTitle: false,
      padX,
      padY,
      gap,
      titleSize,
      artistSize,
      albumSize,
      returnSize,
      returnOffset,
      controlsBottom: 0,
      widgetTitleBottom: 0,
    };
  }

  const vinylSize = Math.round(
    Math.min(width - padX * 2, height - padY * 2) * 0.76,
  );
  const controlsBottom = Math.round(clamp(height * 0.04, 6, 14));

  return {
    width,
    height,
    mode: "compact",
    vinylSize,
    controlsScale,
    showTrack: false,
    showAlbum: false,
    showWidgetTitle: false,
    padX,
    padY,
    gap: 0,
    titleSize,
    artistSize,
    albumSize,
    returnSize,
    returnOffset,
    controlsBottom,
    widgetTitleBottom: 0,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
