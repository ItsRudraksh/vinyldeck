import type { AmbientModeId, ThemeId } from "../themes/applier";
import {
  LYRICS_FONT_FAMILIES,
  LYRICS_FONT_SIZES,
  LYRICS_LAYOUTS,
  LYRICS_SIDES,
  LYRICS_TARGET_LANGS,
} from "../lyrics/types";
import type {
  LyricsFontFamily,
  LyricsFontSize,
  LyricsLayout,
  LyricsSide,
  LyricsTargetLang,
} from "../lyrics/types";
import { WINDOW_MODES } from "../window/types";
import type { WindowMode } from "../window/types";

export {
  LYRICS_FONT_FAMILIES,
  LYRICS_FONT_SIZES,
  LYRICS_LAYOUTS,
  LYRICS_SIDES,
  LYRICS_TARGET_LANGS,
  WINDOW_MODES,
};
export type {
  LyricsFontFamily,
  LyricsFontSize,
  LyricsLayout,
  LyricsSide,
  LyricsTargetLang,
  WindowMode,
};

export const MINI_WIDGET_CONTENTS = ["vinyl", "lyrics"] as const;
export type MiniWidgetContent = (typeof MINI_WIDGET_CONTENTS)[number];

export const VINYL_PRESSINGS = [
  "auto",
  "black",
  "marble",
  "liquid",
  "dubplate",
  "ceramic",
  "frosted",
  "cdr",
  "kintsugi",
  "dichroic",
  "clear",
  "smoke",
  "splatter",
  "split",
  "core",
  "galaxy",
  "pinwheel",
] as const;
export type VinylPressing = (typeof VINYL_PRESSINGS)[number];

export const RENDER_QUALITIES = ["auto", "eco", "full"] as const;
export type RenderQuality = (typeof RENDER_QUALITIES)[number];

export const GPU_PREFERENCES = ["auto", "dgpu", "igpu"] as const;
export type GpuPreference = (typeof GPU_PREFERENCES)[number];

export interface PersistedSettings {
  version: 2;
  theme: ThemeId;
  /** Procedural GPU atmospheric background mode: auto | off | kawarp | caustics | shafts | beam | aurora. */
  ambientMode: AmbientModeId;
  /** Legacy compatibility flag. Derived from ambientMode and kept for old callers/tests. */
  artAmbient: boolean;
  vinylWobble: boolean;
  filmGrain: boolean;
  leanBackMode: boolean;
  cursorHide: boolean;
  idleTimeoutSeconds: number;
  alwaysOnTop: boolean;
  keyboardShortcutsEnabled: boolean;
  quitToTray: boolean;
  startWithWindows: boolean;
  windowMode: WindowMode;
  miniTransparentMode: boolean;
  miniWidget: boolean;
  miniWidgetContent: MiniWidgetContent;
  miniLocked: boolean;
  miniSnap: boolean;
  vinylPressing: VinylPressing;
  lyricMotion: boolean;
  renderQuality: RenderQuality;
  /** GPU adapter policy for hybrid laptops (takes effect on next restart). */
  gpuPreference: GpuPreference;
  /** Real-time WASAPI loopback FFT reactivity across disc, room, and lyrics. */
  audioReactive: boolean;
  lyricsEnabled: boolean;
  lyricsLayout: LyricsLayout;
  lyricsRomanized: boolean;
  lyricsAutoRomanize: boolean;
  lyricsTranslated: boolean;
  lyricsTargetLang: LyricsTargetLang;
  lyricsFontFamily: LyricsFontFamily;
  lyricsFontSize: LyricsFontSize;
  lyricsSide: LyricsSide;
}

export const DEFAULT_SETTINGS: PersistedSettings = {
  version: 2,
  theme: "noir",
  ambientMode: "auto",
  artAmbient: true,
  vinylWobble: true,
  filmGrain: true,
  leanBackMode: true,
  cursorHide: true,
  idleTimeoutSeconds: 3,
  alwaysOnTop: false,
  keyboardShortcutsEnabled: true,
  quitToTray: true,
  startWithWindows: false,
  windowMode: "main",
  miniTransparentMode: false,
  miniWidget: false,
  miniWidgetContent: "vinyl",
  miniLocked: false,
  miniSnap: true,
  vinylPressing: "auto",
  lyricMotion: true,
  renderQuality: "auto",
  gpuPreference: "auto",
  audioReactive: true,
  lyricsEnabled: true,
  lyricsLayout: "split",
  lyricsRomanized: false,
  lyricsAutoRomanize: true,
  lyricsTranslated: false,
  lyricsTargetLang: "en",
  lyricsFontFamily: "display",
  lyricsFontSize: "md",
  lyricsSide: "right",
};
