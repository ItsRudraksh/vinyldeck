import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AMBIENT_MODE_IDS,
  AMBIENT_MODE_LABELS,
  THEME_IDS,
  THEME_LABELS,
  applyVisualMode,
  resetAmbientColors,
} from "../../lib/themes/applier";
import type { AmbientModeId, ThemeId } from "../../lib/themes/applier";
import { fetchGpuProfile, type GpuProfile } from "../../lib/gpu";
import { clearAllLyricsCaches } from "../../lib/lyrics/provider";
import {
  LYRICS_FONT_FAMILIES,
  LYRICS_FONT_FAMILY_META,
  LYRICS_FONT_SIZES,
  LYRICS_FONT_SIZE_LABELS,
  LYRICS_SIDES,
  LYRICS_TARGET_LANG_LABELS,
  LYRICS_TARGET_LANGS,
  type LyricsTargetLang,
} from "../../lib/lyrics/types";
import { selectSettings, useVinylDeckStore } from "../../lib/playback/store";
import { commitSettings } from "../../lib/settings";
import {
  MINI_SURFACE_OPTIONS,
  getMiniSurfacePatch,
  resolveMiniSurface,
} from "../../lib/settings/miniSurface";
import type { MiniSurface } from "../../lib/settings/miniSurface";
import { GPU_PREFERENCES, RENDER_QUALITIES, VINYL_PRESSINGS } from "../../lib/settings/types";
import type { GpuPreference, RenderQuality, VinylPressing } from "../../lib/settings/types";
import {
  GITHUB_RELEASES_URL,
  UNAVAILABLE_UPDATE_STATUS,
  checkForUpdates,
  connectUpdateStatus,
  getUpdateStatusText,
  installUpdate,
  isUpdateBusy,
} from "../../lib/updater";
import type { UpdateStatus } from "../../lib/updater";
import { setNativeAlwaysOnTop, setNativeWindowMode } from "../../lib/window";
import type { WindowMode } from "../../lib/window/types";
import "./Settings.css";

interface SettingsProps {
  open: boolean;
  onClose: () => void;
}

const SETTINGS_TABS = ["LOOK", "VINYL", "LYRICS", "APP"] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number];

const ADVANCED_STORAGE_KEY = "vinyldeck:settings-advanced";
const AI_KEY_STORAGE = "vinyldeck:ai-translate-key";
const AI_PROVIDER_STORAGE = "vinyldeck:ai-translate-provider";

const SHELL_CARD_META: Record<
  ThemeId,
  { bg: string; accent: string; note: string; material: string }
> = {
  noir: {
    bg: "#000000",
    accent: "#f1efea",
    note: "OLED velvet room",
    material: "Matte black silk",
  },
  glass: {
    bg: "#f5f2ea",
    accent: "#0070d9",
    note: "Liquid display case",
    material: "Refractive glass",
  },
};

const VINYL_PRESSING_LABELS: Record<VinylPressing, string> = {
  auto: "Auto",
  black: "Classic Black",
  clear: "Clear",
  smoke: "Smoke",
  marble: "Veined Marble",
  splatter: "Splatter",
  split: "Split",
  core: "Core",
  galaxy: "Galaxy",
  pinwheel: "Pinwheel",
  liquid: "Liquid-Filled",
  dubplate: "Brushed Dubplate",
  ceramic: "Stoneware Ceramic",
  frosted: "Frosted Glass",
  cdr: "Holographic CD-R",
  kintsugi: "Kintsugi Gold",
  dichroic: "Dichroic Crystal",
};

const VINYL_PRESSING_SWATCH_LABELS: Record<VinylPressing, string> = {
  auto: "Auto",
  black: "Black",
  clear: "Clear",
  smoke: "Smoke",
  marble: "Marble",
  splatter: "Splatter",
  split: "Split",
  core: "Core",
  galaxy: "Galaxy",
  pinwheel: "Pinwheel",
  liquid: "Liquid",
  dubplate: "Dubplate",
  ceramic: "Ceramic",
  frosted: "Frosted",
  cdr: "CD-R",
  kintsugi: "Kintsugi",
  dichroic: "Dichroic",
};

const AMBIENT_MODE_NOTES: Record<AmbientModeId, string> = {
  auto: "Matches each vinyl craft",
  off: "Pure matte room",
  kawarp: "Domain-warped fluid",
  caustics: "Sunlit prism webs",
  shafts: "Volumetric studio rays",
  beam: "Feathered light wash",
  aurora: "Iridescent aurora curtains",
};

const GPU_PREFERENCE_LABELS: Record<GpuPreference, string> = {
  auto: "Auto (Prefer dGPU)",
  dgpu: "Force Discrete GPU",
  igpu: "Power Saver (iGPU)",
};

const RENDER_QUALITY_LABELS: Record<RenderQuality, string> = {
  auto: "Auto",
  eco: "Eco",
  full: "Full",
};

const AI_PROVIDER_OPTIONS = [
  { value: "gemini", label: "Gemini 2.5 Flash" },
  { value: "openai", label: "OpenAI GPT-4o Mini" },
];

function readInitialAdvanced(): boolean {
  try {
    return window.localStorage.getItem(ADVANCED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function Settings({ open, onClose }: SettingsProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("LOOK");
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(readInitialAdvanced);
  const [gpuProfile, setGpuProfile] = useState<GpuProfile | null>(null);
  const [aiProvider, setAiProvider] = useState<string>(() => {
    try {
      return window.localStorage.getItem(AI_PROVIDER_STORAGE) || "gemini";
    } catch {
      return "gemini";
    }
  });
  const [aiKey, setAiKey] = useState<string>(() => {
    try {
      return window.localStorage.getItem(AI_KEY_STORAGE) || "";
    } catch {
      return "";
    }
  });
  const [cacheStatus, setCacheStatus] = useState<"idle" | "clearing" | "cleared">("idle");
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>(UNAVAILABLE_UPDATE_STATUS);
  const updateEventSeqRef = useRef(0);
  const settingsOpenRef = useRef(open);
  const contentRef = useRef<HTMLDivElement | null>(null);

  settingsOpenRef.current = open;

  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchGpuProfile().then((profile) => {
      if (active) setGpuProfile(profile);
    });
    const disconnectUpdater = connectUpdateStatus(
      (nextStatus) => {
        if (active) setUpdateStatus(nextStatus);
      },
      () => {
        updateEventSeqRef.current += 1;
      },
    );
    return () => {
      active = false;
      disconnectUpdater();
    };
  }, [open]);

  const settings = useVinylDeckStore(selectSettings);
  const currentTheme = useVinylDeckStore((s) => s.theme);
  const ambientMode = useVinylDeckStore((s) => s.ambientMode);
  const hydrateSettings = useVinylDeckStore((s) => s.hydrateSettings);
  const devForceEmpty = useVinylDeckStore((s) => s.devForceEmpty);
  const setDevForceEmpty = useVinylDeckStore((s) => s.setDevForceEmpty);

  useEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
  }, [activeTab, open]);

  function toggleAdvanced() {
    setAdvancedOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ADVANCED_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

  function handleAiProviderChange(nextProvider: string) {
    setAiProvider(nextProvider);
    try {
      window.localStorage.setItem(AI_PROVIDER_STORAGE, nextProvider);
    } catch {
      // Ignore storage errors
    }
  }

  function handleAiKeyChange(nextKey: string) {
    setAiKey(nextKey);
    try {
      const trimmed = nextKey.trim();
      if (trimmed) {
        window.localStorage.setItem(AI_KEY_STORAGE, trimmed);
      } else {
        window.localStorage.removeItem(AI_KEY_STORAGE);
      }
    } catch {
      // Ignore storage errors
    }
  }

  async function handleClearLyricsCache() {
    setCacheStatus("clearing");
    await clearAllLyricsCaches();
    setCacheStatus("cleared");
    window.setTimeout(() => setCacheStatus("idle"), 2000);
  }

  async function handleCheckForUpdates() {
    if (isUpdateBusy(updateStatus) || updateStatus.phase === "unavailable" || updateStatus.phase === "ready") {
      return;
    }
    const seqBefore = updateEventSeqRef.current;
    setUpdateStatus({ phase: "checking", version: updateStatus.version, message: null });
    const nextStatus = await checkForUpdates();
    if (settingsOpenRef.current && updateEventSeqRef.current === seqBefore) {
      setUpdateStatus(nextStatus);
    }
  }

  async function handleInstallUpdate() {
    if (updateStatus.phase !== "ready") return;
    const seqBefore = updateEventSeqRef.current;
    setUpdateStatus({
      phase: "installing",
      version: updateStatus.version,
      message: null,
    });
    const nextStatus = await installUpdate();
    if (settingsOpenRef.current && updateEventSeqRef.current === seqBefore) {
      setUpdateStatus(nextStatus);
    }
  }

  function applyCommittedSettings(nextSettings: typeof settings) {
    hydrateSettings(nextSettings);
    applyVisualMode(nextSettings.theme, nextSettings.ambientMode);
    if (nextSettings.ambientMode === "off") resetAmbientColors();
  }

  function updateBackendSettings(patch: Parameters<typeof commitSettings>[0]) {
    void commitSettings(patch)
      .then(applyCommittedSettings)
      .catch((error) => {
        console.warn("[Settings] Update failed:", error);
      });
  }

  function handleThemeSelect(theme: ThemeId) {
    updateBackendSettings({ theme });
  }

  function handleAmbientModeSelect(nextMode: AmbientModeId) {
    if (nextMode === "off") resetAmbientColors();
    updateBackendSettings({
      ambientMode: nextMode,
      artAmbient: nextMode !== "off",
    });
  }

  function handleWindowModeSelect(mode: WindowMode) {
    void commitSettings({ windowMode: mode })
      .then((nextSettings) => {
        applyCommittedSettings(nextSettings);
        return setNativeWindowMode(mode);
      })
      .catch((error) => {
        console.warn("[Window] Mode change failed:", error);
      });
  }

  function handleAlwaysOnTopToggle() {
    const next = !settings.alwaysOnTop;
    void commitSettings({ alwaysOnTop: next })
      .then((nextSettings) => {
        applyCommittedSettings(nextSettings);
        return setNativeAlwaysOnTop(next);
      })
      .catch((error) => {
        console.warn("[Window] Always-on-top change failed:", error);
      });
  }

  const miniSurfaceMode = resolveMiniSurface(settings);

  function handleMiniSurfaceChange(value: string) {
    const mode = value as MiniSurface;
    updateBackendSettings(getMiniSurfacePatch(mode));
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="settings-overlay"
          aria-modal="true"
          role="dialog"
          aria-label="VinylDeck settings"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        >
          <button
            className="settings-overlay__scrim"
            type="button"
            aria-label="Close settings"
            onClick={onClose}
          />
          <SettingsParticles />

          <motion.section
            className={`settings-panel settings-panel--${activeTab.toLowerCase()}${advancedOpen ? " settings-panel--advanced" : ""}`}
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="settings-panel__edge-light" aria-hidden="true" />
            <div className="settings-panel__sidebar">
              <div className="settings-panel__sidebar-top">
                <p className="settings-panel__eyebrow">Preferences</p>
                <nav className="settings-nav" aria-label="Settings sections">
                  {SETTINGS_TABS.map((tab) => {
                    const active = tab === activeTab;

                    return (
                      <button
                        key={tab}
                        type="button"
                        className={`settings-nav__item${active ? " settings-nav__item--active" : ""}`}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setActiveTab(tab)}
                      >
                        <span className="settings-nav__rail" aria-hidden="true" />
                        <span>{tab}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="settings-sidebar__footer">
                <button
                  type="button"
                  className={`settings-advanced-pill${advancedOpen ? " settings-advanced-pill--active" : ""}`}
                  aria-pressed={advancedOpen}
                  onClick={toggleAdvanced}
                >
                  <span className="settings-advanced-pill__dot" aria-hidden="true" />
                  <span>{advancedOpen ? "Advanced On" : "Advanced"}</span>
                </button>
              </div>
            </div>

            <div className="settings-panel__content" ref={contentRef}>
              <p className="settings-panel__section-label">
                {activeTab}
                {advancedOpen ? " · ADVANCED" : ""}
              </p>

              {activeTab === "LOOK" ? (
                <div className="settings-look">
                  <div className="settings-look__section">
                    <div className="settings-look__header">
                      <h3>Shell</h3>
                      <p>Choose dark velvet or sunlit frosted glass.</p>
                    </div>
                    <div
                      className="settings-theme-grid settings-shell-grid"
                      role="radiogroup"
                      aria-label="Visual shell"
                    >
                      {THEME_IDS.map((theme) => {
                        const active = theme === currentTheme;
                        const meta = SHELL_CARD_META[theme];

                        return (
                          <button
                            key={theme}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            aria-label={`${THEME_LABELS[theme]} shell`}
                            className={`settings-theme-card settings-shell-card settings-shell-card--${theme}${active ? " settings-theme-card--active" : ""}`}
                            onClick={() => handleThemeSelect(theme)}
                          >
                            <span
                              className="settings-theme-card__disc settings-shell-card__disc"
                              style={
                                {
                                  "--settings-card-bg": meta.bg,
                                  "--settings-card-accent": meta.accent,
                                } as CSSProperties
                              }
                              aria-hidden="true"
                            />
                            <span className="settings-theme-card__copy">
                              <span className="settings-theme-card__name">
                                {THEME_LABELS[theme]}
                              </span>
                              <span className="settings-theme-card__note">
                                {meta.note}
                              </span>
                              <span className="settings-card__material">
                                {meta.material}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="settings-look__section">
                    <div className="settings-look__header">
                      <h3>Living Background</h3>
                      <p>
                        Auto pairs each vinyl craft with its best lighting. Shortcuts: A / Shift+A.
                      </p>
                    </div>
                    <div
                      className="settings-ambient-grid"
                      role="radiogroup"
                      aria-label="Procedural background mode"
                    >
                      {AMBIENT_MODE_IDS.map((modeId) => {
                        const active = ambientMode === modeId;
                        return (
                          <button
                            key={modeId}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`settings-theme-card settings-window-mode-card${active ? " settings-theme-card--active" : ""}`}
                            onClick={() => handleAmbientModeSelect(modeId)}
                          >
                            <span className="settings-theme-card__copy">
                              <span className="settings-theme-card__name">
                                {AMBIENT_MODE_LABELS[modeId]}
                              </span>
                              <span className="settings-theme-card__note">
                                {AMBIENT_MODE_NOTES[modeId]}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {advancedOpen && (
                    <div className="settings-advanced-block">
                      <p className="settings-advanced-block__label">Advanced</p>
                      <div className="settings-toggle-list settings-toggle-list--compact">
                        <SettingsToggle
                          label="Audio-Reactive Engine"
                          description="Real-time WASAPI loopback FFT drives lighting, backgrounds, and kinetic motion."
                          checked={settings.audioReactive}
                          onToggle={() =>
                            updateBackendSettings({
                              audioReactive: !settings.audioReactive,
                            })
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : activeTab === "VINYL" ? (
                <div className="settings-toggle-list settings-vinyl">
                  <div className="settings-pressing-section">
                    <div className="settings-pressing-section__header">
                      <span className="settings-toggle-row__copy">
                        <span className="settings-toggle-row__label">
                          Pressing
                        </span>
                        <span className="settings-toggle-row__description">
                          Auto matches artwork, or pick a craft. V cycles · Shift+V toggles Auto ↔ Manual.
                        </span>
                      </span>
                      <span className="settings-slider-row__value settings-pressing-section__value">
                        {VINYL_PRESSING_LABELS[settings.vinylPressing]}
                      </span>
                    </div>
                    <div
                      className="settings-pressing-grid"
                      role="group"
                      aria-label="Vinyl pressing"
                    >
                      {VINYL_PRESSINGS.map((pressing) => {
                        const active = settings.vinylPressing === pressing;
                        const label = VINYL_PRESSING_LABELS[pressing];

                        return (
                          <button
                            key={pressing}
                            type="button"
                            className={`settings-pressing-card${active ? " settings-pressing-card--active" : ""}`}
                            aria-pressed={active}
                            aria-label={`${label} pressing${pressing === "auto" ? " (follow artwork)" : ""}`}
                            onClick={() =>
                              updateBackendSettings({
                                vinylPressing: pressing,
                              })
                            }
                          >
                            <span
                              className={`settings-pressing-swatch settings-pressing-swatch--${pressing}`}
                              aria-hidden="true"
                            />
                            <span className="settings-pressing-card__label">
                              {VINYL_PRESSING_SWATCH_LABELS[pressing]}
                            </span>
                            {active && (
                              <span
                                className="settings-pressing-card__check"
                                aria-hidden="true"
                              >
                                <svg viewBox="0 0 16 16" fill="none">
                                  <path
                                    d="M3.5 8.5l3 3 6-6.5"
                                    stroke="currentColor"
                                    strokeWidth="2.1"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {advancedOpen && (
                    <div className="settings-advanced-block">
                      <p className="settings-advanced-block__label">Advanced</p>
                      <div className="settings-select-row">
                        <span className="settings-toggle-row__copy">
                          <span className="settings-toggle-row__label">
                            Render Quality
                          </span>
                          <span className="settings-toggle-row__description">
                            Balance shader detail against battery and GPU load.
                          </span>
                        </span>
                        <SettingsSelect
                          ariaLabel="Render quality"
                          value={settings.renderQuality}
                          options={RENDER_QUALITIES.map((quality) => ({
                            value: quality,
                            label: RENDER_QUALITY_LABELS[quality],
                          }))}
                          onChange={(nextQuality) =>
                            updateBackendSettings({
                              renderQuality: nextQuality as RenderQuality,
                            })
                          }
                        />
                      </div>
                      <SettingsToggle
                        label="Vinyl Wobble"
                        description="Subtle platter imperfection while playback is active."
                        checked={settings.vinylWobble}
                        onToggle={() =>
                          updateBackendSettings({
                            vinylWobble: !settings.vinylWobble,
                          })
                        }
                      />
                      <SettingsToggle
                        label="Film Grain"
                        description="Analog texture over the visual engine."
                        checked={settings.filmGrain}
                        onToggle={() =>
                          updateBackendSettings({ filmGrain: !settings.filmGrain })
                        }
                      />
                    </div>
                  )}
                </div>
              ) : activeTab === "LYRICS" ? (
                <div className="settings-toggle-list settings-lyrics">
                  <div className="settings-toggle-list settings-toggle-list--compact">
                    <SettingsToggle
                      label="Show Lyrics"
                      description="Synced word-by-word lyrics with auto-hide on instrumentals. Shortcut: L."
                      checked={settings.lyricsEnabled}
                      onToggle={() =>
                        updateBackendSettings({
                          lyricsEnabled: !settings.lyricsEnabled,
                        })
                      }
                    />
                  </div>

                  <div className="settings-slider-row">
                    <div className="settings-slider-row__header">
                      <span className="settings-toggle-row__copy">
                        <span className="settings-toggle-row__label">
                          Stage Layout
                        </span>
                        <span className="settings-toggle-row__description">
                          Switch between Split View, Compact Strip, or Kinetic Poster (Shift+L).
                        </span>
                      </span>
                    </div>
                    <div
                      className="settings-lyrics-layout-grid settings-lyrics-layout-grid--three"
                      role="group"
                      aria-label="Lyrics layout"
                    >
                      {(["split", "strip", "kinetic"] as const).map((layoutMode) => {
                        const active = settings.lyricsLayout === layoutMode;
                        return (
                          <button
                            key={layoutMode}
                            type="button"
                            className={`settings-theme-card settings-window-mode-card${active ? " settings-theme-card--active" : ""}`}
                            onClick={() =>
                              updateBackendSettings({
                                lyricsEnabled: true,
                                lyricsLayout: layoutMode,
                              })
                            }
                          >
                            <span className="settings-theme-card__copy">
                              <span className="settings-theme-card__name">
                                {layoutMode === "split"
                                  ? "Split View"
                                  : layoutMode === "strip"
                                    ? "Compact Strip"
                                    : "Kinetic Poster"}
                              </span>
                              <span className="settings-theme-card__note">
                                {layoutMode === "split"
                                  ? "Vinyl beside lyrics"
                                  : layoutMode === "strip"
                                    ? "3-line focus below"
                                    : "Editorial word sweep"}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="settings-select-row">
                    <span className="settings-toggle-row__copy">
                      <span className="settings-toggle-row__label">
                        Translation Language
                      </span>
                      <span className="settings-toggle-row__description">
                        Target language for translated subtitles (Shift+T).
                      </span>
                    </span>
                    <SettingsSelect
                      ariaLabel="Translation language"
                      value={settings.lyricsTargetLang}
                      options={LYRICS_TARGET_LANGS.map((code) => ({
                        value: code,
                        label: LYRICS_TARGET_LANG_LABELS[code],
                      }))}
                      onChange={(nextLang) =>
                        updateBackendSettings({
                          lyricsTargetLang: nextLang as LyricsTargetLang,
                        })
                      }
                    />
                  </div>

                  {advancedOpen && (
                    <div className="settings-advanced-block">
                      <p className="settings-advanced-block__label">Advanced</p>

                      <div className="settings-toggle-list settings-toggle-list--compact">
                        <SettingsToggle
                          label="Kinetic Motion"
                          description="Subtle spring flow and emphasis as lines arrive."
                          checked={settings.lyricMotion}
                          onToggle={() =>
                            updateBackendSettings({
                              lyricMotion: !settings.lyricMotion,
                            })
                          }
                        />
                        <SettingsToggle
                          label="Auto-Romanize Foreign Scripts"
                          description="Automatically show phonetic romanization for Punjabi, Hindi, Japanese, Korean, Chinese, and Cyrillic."
                          checked={settings.lyricsAutoRomanize}
                          onToggle={() =>
                            updateBackendSettings({
                              lyricsAutoRomanize: !settings.lyricsAutoRomanize,
                            })
                          }
                        />
                        <SettingsToggle
                          label="Romanized Default"
                          description="Keep romanization on even when Auto-Romanize is off (Shortcut: R)."
                          checked={settings.lyricsRomanized}
                          onToggle={() =>
                            updateBackendSettings({
                              lyricsRomanized: !settings.lyricsRomanized,
                            })
                          }
                        />
                        <SettingsToggle
                          label="Translated Default"
                          description="Show translated subtitles automatically beneath each line (Shortcut: Shift+T)."
                          checked={settings.lyricsTranslated}
                          onToggle={() =>
                            updateBackendSettings({
                              lyricsTranslated: !settings.lyricsTranslated,
                            })
                          }
                        />
                      </div>

                      <div className="settings-slider-row">
                        <div className="settings-slider-row__header">
                          <span className="settings-toggle-row__copy">
                            <span className="settings-toggle-row__label">
                              Split Side & Typography
                            </span>
                            <span className="settings-toggle-row__description">
                              Fine-tune Split View placement, typeface, and scale.
                            </span>
                          </span>
                        </div>
                        <div
                          className="settings-lyrics-layout-grid"
                          role="group"
                          aria-label="Split View lyrics side"
                        >
                          {LYRICS_SIDES.map((side) => {
                            const active = settings.lyricsSide === side;
                            return (
                              <button
                                key={side}
                                type="button"
                                className={`settings-size-chip${active ? " settings-size-chip--active" : ""}`}
                                onClick={() =>
                                  updateBackendSettings({ lyricsSide: side })
                                }
                              >
                                {side === "right" ? "Lyrics Right" : "Lyrics Left"}
                              </button>
                            );
                          })}
                        </div>
                        <div
                          className="settings-lyrics-font-grid"
                          role="group"
                          aria-label="Lyrics font family"
                          style={{ marginTop: "10px" }}
                        >
                          {LYRICS_FONT_FAMILIES.map((family) => {
                            const active = settings.lyricsFontFamily === family;
                            const meta = LYRICS_FONT_FAMILY_META[family];
                            return (
                              <button
                                key={family}
                                type="button"
                                className={`settings-theme-card settings-window-mode-card${active ? " settings-theme-card--active" : ""}`}
                                onClick={() =>
                                  updateBackendSettings({ lyricsFontFamily: family })
                                }
                              >
                                <span className="settings-theme-card__copy">
                                  <span
                                    className="settings-theme-card__name"
                                    style={{ fontFamily: meta.stack }}
                                  >
                                    {meta.label}
                                  </span>
                                  <span className="settings-theme-card__note">
                                    {meta.note}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                        <div
                          className="settings-lyrics-size-row"
                          role="group"
                          aria-label="Lyrics text size"
                          style={{ marginTop: "10px" }}
                        >
                          {LYRICS_FONT_SIZES.map((size) => {
                            const active = settings.lyricsFontSize === size;
                            return (
                              <button
                                key={size}
                                type="button"
                                className={`settings-size-chip${active ? " settings-size-chip--active" : ""}`}
                                onClick={() =>
                                  updateBackendSettings({ lyricsFontSize: size })
                                }
                              >
                                {LYRICS_FONT_SIZE_LABELS[size]}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="settings-ai-card">
                        <div className="settings-select-row settings-select-row--borderless">
                          <span className="settings-toggle-row__copy">
                            <span className="settings-toggle-row__label">
                              AI Poetic Translation (Optional)
                            </span>
                            <span className="settings-toggle-row__description">
                              Bring your own Gemini or OpenAI API key for idiomatic, literary song translations. Stored locally only.
                            </span>
                          </span>
                          <SettingsSelect
                            ariaLabel="AI translation provider"
                            value={aiProvider}
                            options={AI_PROVIDER_OPTIONS}
                            onChange={handleAiProviderChange}
                          />
                        </div>
                        <div className="settings-ai-key-row">
                          <input
                            type="password"
                            className="settings-ai-key-input"
                            value={aiKey}
                            placeholder={
                              aiProvider === "openai"
                                ? "sk-... (leave blank for free stanza translate)"
                                : "AIza... (leave blank for free stanza translate)"
                            }
                            aria-label="AI translation API key"
                            autoComplete="off"
                            spellCheck={false}
                            onChange={(e) => handleAiKeyChange(e.currentTarget.value)}
                          />
                          {aiKey.trim().length > 0 && (
                            <button
                              type="button"
                              className="settings-inline-btn"
                              onClick={() => handleAiKeyChange("")}
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="settings-select-row">
                        <span className="settings-toggle-row__copy">
                          <span className="settings-toggle-row__label">
                            Lyrics & Translation Cache
                          </span>
                          <span className="settings-toggle-row__description">
                            Clear cached lyrics and translations to re-fetch fresh word timings.
                          </span>
                        </span>
                        <button
                          type="button"
                          className="settings-inline-btn"
                          disabled={cacheStatus === "clearing"}
                          onClick={() => void handleClearLyricsCache()}
                        >
                          {cacheStatus === "clearing"
                            ? "Clearing..."
                            : cacheStatus === "cleared"
                              ? "Cleared ✓"
                              : "Clear Cache"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : activeTab === "APP" ? (
                <div className="settings-toggle-list settings-display">
                  <div className="settings-slider-row">
                    <div className="settings-slider-row__header">
                      <span className="settings-toggle-row__copy">
                        <span className="settings-toggle-row__label">
                          Window Mode
                        </span>
                        <span className="settings-toggle-row__description">
                          Switch between main, fullscreen, and mini player.
                        </span>
                      </span>
                    </div>
                    <div
                      className="settings-window-mode-grid"
                      role="group"
                      aria-label="Window mode"
                    >
                      {(["main", "fullscreen", "mini"] as const).map((mode) => {
                        const active =
                          mode !== "mini" && settings.windowMode === mode;

                        return (
                          <button
                            key={mode}
                            type="button"
                            className={`settings-theme-card settings-window-mode-card${active ? " settings-theme-card--active" : ""}`}
                            onClick={() => handleWindowModeSelect(mode)}
                          >
                            <span className="settings-theme-card__copy">
                              <span className="settings-theme-card__name">
                                {mode === "main"
                                  ? "Main"
                                  : mode === "fullscreen"
                                    ? "Fullscreen"
                                    : "Mini"}
                              </span>
                              <span className="settings-theme-card__note">
                                {mode === "main"
                                  ? "Native shell"
                                  : mode === "fullscreen"
                                    ? "Lean-back view"
                                    : "Resizable widget"}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="settings-toggle-list settings-toggle-list--compact">
                    <SettingsToggle
                      label="Always On Top"
                      description="Keep VinylDeck above other windows."
                      checked={settings.alwaysOnTop}
                      onToggle={handleAlwaysOnTopToggle}
                    />
                    <SettingsToggle
                      label="Start With Windows"
                      description="Launch VinylDeck automatically when you sign in."
                      checked={settings.startWithWindows}
                      onToggle={() =>
                        updateBackendSettings({
                          startWithWindows: !settings.startWithWindows,
                        })
                      }
                    />
                  </div>

                  {advancedOpen && (
                    <div className="settings-advanced-block">
                      <p className="settings-advanced-block__label">Advanced</p>

                      <div className="settings-display__switch-grid">
                        <SettingsToggle
                          label="Lean-Back Mode"
                          description="Fade controls while the record takes over."
                          checked={settings.leanBackMode}
                          onToggle={() =>
                            updateBackendSettings({
                              leanBackMode: !settings.leanBackMode,
                            })
                          }
                        />
                        <SettingsToggle
                          label="Cursor Hide"
                          description="Hide pointer when playback settles into idle."
                          checked={settings.cursorHide}
                          onToggle={() =>
                            updateBackendSettings({
                              cursorHide: !settings.cursorHide,
                            })
                          }
                        />
                        <SettingsToggle
                          label="Quit To Tray"
                          description="Keep VinylDeck running in the system tray."
                          checked={settings.quitToTray}
                          onToggle={() =>
                            updateBackendSettings({
                              quitToTray: !settings.quitToTray,
                            })
                          }
                        />
                      </div>

                      <div className="settings-slider-row">
                        <div className="settings-slider-row__header">
                          <span className="settings-toggle-row__copy">
                            <span className="settings-toggle-row__label">
                              Idle Timeout
                            </span>
                            <span className="settings-toggle-row__description">
                              Delay before controls fade from view.
                            </span>
                          </span>
                          <span className="settings-slider-row__value">
                            {settings.idleTimeoutSeconds}s
                          </span>
                        </div>
                        <input
                          className="settings-slider"
                          type="range"
                          min="1"
                          max="5"
                          step="1"
                          value={settings.idleTimeoutSeconds}
                          aria-label="Idle timeout"
                          onChange={(event) =>
                            updateBackendSettings({
                              idleTimeoutSeconds: Number(event.currentTarget.value),
                            })
                          }
                        />
                        <div
                          className="settings-slider-row__ticks"
                          aria-hidden="true"
                        >
                          <span>1s</span>
                          <span>3s</span>
                          <span>5s</span>
                        </div>
                      </div>

                      <div className="settings-select-row">
                        <span className="settings-toggle-row__copy">
                          <span className="settings-toggle-row__label">
                            Mini Surface
                          </span>
                          <span className="settings-toggle-row__description">
                            Solid shell, blurred acrylic, vinyl widget, or floating lyrics widget.
                          </span>
                        </span>
                        <SettingsSelect
                          ariaLabel="Mini surface"
                          value={miniSurfaceMode}
                          options={MINI_SURFACE_OPTIONS}
                          onChange={handleMiniSurfaceChange}
                        />
                      </div>

                      <div className="settings-display__switch-grid">
                        <SettingsToggle
                          label="Lock Mini"
                          description="Prevent dragging or resizing mini player."
                          checked={settings.miniLocked}
                          onToggle={() =>
                            updateBackendSettings({
                              miniLocked: !settings.miniLocked,
                            })
                          }
                        />
                        <SettingsToggle
                          label="Snap to Edges"
                          description="Dock mini player near screen corners."
                          checked={settings.miniSnap}
                          onToggle={() =>
                            updateBackendSettings({
                              miniSnap: !settings.miniSnap,
                            })
                          }
                        />
                        <SettingsToggle
                          label="Shortcuts"
                          description="Enable Space, arrows, V, Shift+V, L, A."
                          checked={settings.keyboardShortcutsEnabled}
                          onToggle={() =>
                            updateBackendSettings({
                              keyboardShortcutsEnabled:
                                !settings.keyboardShortcutsEnabled,
                            })
                          }
                        />
                      </div>

                      <div className="settings-select-row">
                        <span className="settings-toggle-row__copy">
                          <span className="settings-toggle-row__label">
                            GPU Acceleration
                          </span>
                          <span className="settings-toggle-row__description">
                            {gpuProfile
                              ? `${gpuProfile.discreteGpuName ?? gpuProfile.integratedGpuName ?? "System GPU"}${gpuProfile.hasDiscreteGpu ? " · Switchable dGPU" : ""}${gpuProfile.webviewDgpuForced ? " (dGPU forced)" : ""}. Applies on restart.`
                              : "Choose discrete GPU or integrated power-saver mode (applies on restart)."}
                          </span>
                        </span>
                        <SettingsSelect
                          ariaLabel="GPU acceleration"
                          value={settings.gpuPreference}
                          options={GPU_PREFERENCES.map((pref) => ({
                            value: pref,
                            label: GPU_PREFERENCE_LABELS[pref],
                          }))}
                          onChange={(nextPref) =>
                            updateBackendSettings({
                              gpuPreference: nextPref as GpuPreference,
                            })
                          }
                        />
                      </div>

                      <SettingsToggle
                        label="Test Empty State"
                        description="Force the no-media visual state for inspection."
                        checked={devForceEmpty}
                        onToggle={() => setDevForceEmpty(!devForceEmpty)}
                      />
                    </div>
                  )}

                  <div className="settings-update-card" aria-label="App updates">
                    <div className="settings-update-card__header">
                      <span className="settings-toggle-row__copy">
                        <span className="settings-toggle-row__label">
                          Updates
                        </span>
                        <span className="settings-toggle-row__description">
                          Checks after launch and every 24h. Downloads in the background and applies on full quit.
                        </span>
                      </span>
                      <span
                        className="settings-update-card__status"
                        aria-live="polite"
                      >
                        {getUpdateStatusText(updateStatus)}
                      </span>
                    </div>
                    <div className="settings-update-card__actions">
                      <button
                        type="button"
                        className="settings-inline-btn"
                        disabled={
                          isUpdateBusy(updateStatus) ||
                          updateStatus.phase === "unavailable" ||
                          updateStatus.phase === "ready"
                        }
                        onClick={() => void handleCheckForUpdates()}
                      >
                        {updateStatus.phase === "checking"
                          ? "Checking..."
                          : updateStatus.phase === "downloading"
                            ? "Downloading..."
                            : updateStatus.phase === "installing"
                              ? "Installing..."
                              : "Check for updates"}
                      </button>
                      {updateStatus.phase === "ready" && (
                        <button
                          type="button"
                          className="settings-inline-btn settings-inline-btn--primary"
                          onClick={() => void handleInstallUpdate()}
                        >
                          Apply and restart
                        </button>
                      )}
                      {updateStatus.phase === "unavailable" && (
                        <a
                          href={GITHUB_RELEASES_URL}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="settings-inline-btn settings-update-link"
                        >
                          GitHub Releases
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="settings-about-compact" aria-label="About VinylDeck">
                    <span>VinylDeck 2.6.0</span>
                    <span>WebGL2 PBR · Kinetic Lyrics · Persistent Acrylic</span>
                  </div>
                </div>
              ) : null}
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface SettingsSelectOption {
  value: string;
  label: string;
}

interface SettingsSelectProps {
  ariaLabel: string;
  value: string;
  options: SettingsSelectOption[];
  onChange: (value: string) => void;
}

function SettingsSelect({
  ariaLabel,
  value,
  options,
  onChange,
}: SettingsSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const activeOption = options.find((opt) => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    }
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  return (
    <div className="settings-custom-select" ref={rootRef}>
      <button
        type="button"
        className="settings-custom-select__trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{activeOption?.label ?? value}</span>
        <svg
          className="settings-custom-select__chevron"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M6 9l6 6 6-6"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="settings-custom-select__menu"
            role="listbox"
            aria-label={ariaLabel}
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {options.map((option) => {
              const selected = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`settings-custom-select__option${selected ? " settings-custom-select__option--active" : ""}`}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                >
                  <span>{option.label}</span>
                  {selected && (
                    <svg
                      className="settings-custom-select__check"
                      viewBox="0 0 24 24"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M5 12.5l4.5 4.5L19 7.5"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface SettingsToggleProps {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}

function SettingsToggle({
  label,
  description,
  checked,
  onToggle,
}: SettingsToggleProps) {
  return (
    <button
      type="button"
      className="settings-toggle-row"
      aria-pressed={checked}
      onClick={onToggle}
    >
      <span className="settings-toggle-row__copy">
        <span className="settings-toggle-row__label">{label}</span>
        <span className="settings-toggle-row__description">{description}</span>
      </span>
      <span
        className={`settings-switch${checked ? " settings-switch--on" : ""}`}
        aria-hidden="true"
      >
        <span className="settings-switch__glow" />
        <span className="settings-switch__thumb" />
      </span>
    </button>
  );
}

function SettingsParticles() {
  return <div className="settings-particles" aria-hidden="true" />;
}
