// src/lib/themes/applier.ts
// Runtime shell switching, procedural GPU ambient modes, and vinyl material tokens.

import type { VinylPressing } from "../vinyl/pressingEngine";

export type ThemeId = "noir" | "glass";
export type LegacyThemeId = ThemeId | "aurora" | "vapor" | "paper";

/**
 * Procedural atmospheric room modes.
 * - "auto": Automatically pairs the best ambient shader to the active vinyl craft
 * - "off": Quiet matte/architectural room
 * - "kawarp": Domain-warped velvet fluid (Apple Music / Kawarp aesthetic)
 * - "caustics": Optical refracted light webs across studio lacquer / sunlit water
 * - "shafts": Volumetric diagonal listening-room light shafts + micro-dust
 * - "beam": Classic album-art spot/wash glow
 * - "aurora": Iridescent sweeping northern-light curtains
 */
export type AmbientModeId = "auto" | "off" | "kawarp" | "caustics" | "shafts" | "beam" | "aurora";

export const ART_AMBIENT_MODE: AmbientModeId = "auto";
export const THEME_IDS: ThemeId[] = ["noir", "glass"];

export const THEME_LABELS: Record<ThemeId, string> = {
  noir: "Noir",
  glass: "Glass",
};

export const AMBIENT_MODE_IDS: AmbientModeId[] = [
  "auto",
  "off",
  "kawarp",
  "caustics",
  "shafts",
  "beam",
  "aurora",
];

export const AMBIENT_MODE_LABELS: Record<AmbientModeId, string> = {
  auto: "Auto Paired",
  off: "Noir Minimal",
  kawarp: "Kawarp Fluid",
  caustics: "Optical Caustics",
  shafts: "Light Shafts",
  beam: "Studio Beam",
  aurora: "Aurora Ribbon",
};

export const AMBIENT_MODE_NOTES: Record<AmbientModeId, string> = {
  auto: "Matches each vinyl craft",
  off: "Pure quiet shell",
  kawarp: "Domain-warped velvet fluid",
  caustics: "Refracted water-light webs",
  shafts: "Volumetric studio beams",
  beam: "Soft album-art spot glow",
  aurora: "Sweeping northern-light curtains",
};

const LEGACY_THEME_IDS: LegacyThemeId[] = [
  "noir",
  "glass",
  "aurora",
  "vapor",
  "paper",
];

let appliedPressing: VinylPressing | null = null;

const AMBIENT_CSS_VARS = [
  "--ambient-primary",
  "--ambient-secondary",
  "--ambient-accent",
  "--ambient-field-x",
  "--ambient-field-strength",
] as const;

export type VinylPressingEvent = CustomEvent<VinylPressing | null>;
export type AmbientPaletteEvent = CustomEvent<AmbientArtDirection | null>;

export interface AmbientArtDirection {
  layout: "spot" | "split" | "wash";
  primary: string;
  secondary: string;
  accent: string;
  x: string;
  strength: string;
}

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && THEME_IDS.includes(value as ThemeId);
}

export function isLegacyThemeId(value: unknown): value is LegacyThemeId {
  return (
    typeof value === "string" && LEGACY_THEME_IDS.includes(value as LegacyThemeId)
  );
}

export function isAmbientModeId(value: unknown): value is AmbientModeId {
  return typeof value === "string" && AMBIENT_MODE_IDS.includes(value as AmbientModeId);
}

export function normalizeAmbientMode(value: unknown): AmbientModeId {
  if (value === "auto") return "auto";
  if (value === "off") return "off";
  if (value === "kawarp") return "kawarp";
  if (value === "aurora") return "aurora";
  if (value === "caustics" || value === "caustic") return "caustics";
  if (value === "shafts") return "shafts";
  if (value === "beam") return "beam";
  return "off";
}

export function legacyThemeToShell(theme: LegacyThemeId): ThemeId {
  if (theme === "glass" || theme === "paper") return "glass";
  return "noir";
}

export function legacyThemeToAmbientMode(
  theme: LegacyThemeId,
  artAmbient = false,
): AmbientModeId {
  if (artAmbient) return ART_AMBIENT_MODE;
  if (theme === "aurora" || theme === "vapor") return ART_AMBIENT_MODE;
  return "off";
}

export function applyTheme(themeId: ThemeId): void {
  document.documentElement.setAttribute("data-theme", themeId);
}

export function applyAmbientMode(mode: AmbientModeId): void {
  document.documentElement.setAttribute("data-ambient-mode", mode);
  if (mode === "off") resetAmbientColors();
}

export function applyVisualMode(themeId: ThemeId, ambientMode: AmbientModeId): void {
  applyTheme(themeId);
  applyAmbientMode(ambientMode);
}

export function applyAmbientColors(art: AmbientArtDirection): void {
  const root = document.documentElement;
  root.setAttribute("data-ambient-art", art.layout);
  root.style.setProperty("--ambient-primary", art.primary);
  root.style.setProperty("--ambient-secondary", art.secondary);
  root.style.setProperty("--ambient-accent", art.accent);
  root.style.setProperty("--ambient-field-x", art.x);
  root.style.setProperty("--ambient-field-strength", art.strength);
  window.dispatchEvent(
    new CustomEvent<AmbientArtDirection>("vinyldeck:ambient-palette", {
      detail: art,
    }),
  );
}

export function resetAmbientColors(): void {
  const root = document.documentElement;
  root.removeAttribute("data-ambient-art");
  for (const property of AMBIENT_CSS_VARS) root.style.removeProperty(property);
  window.dispatchEvent(
    new CustomEvent<AmbientArtDirection | null>("vinyldeck:ambient-palette", {
      detail: null,
    }),
  );
}

export function getAppliedVinylPressing(): VinylPressing | null {
  return appliedPressing;
}

export function applyVinylPressing(pressing: VinylPressing): void {
  const root = document.documentElement;
  for (const name of Object.keys(appliedPressing?.cssVars ?? {})) {
    if (!(name in pressing.cssVars)) root.style.removeProperty(name);
  }

  for (const [name, value] of Object.entries(pressing.cssVars)) {
    if (value !== appliedPressing?.cssVars[name]) root.style.setProperty(name, value);
  }

  root.setAttribute("data-vinyl-pressing", pressing.type);
  root.setAttribute("data-vinyl-recipe", pressing.recipe);
  root.setAttribute("data-vinyl-pressing-name", pressing.pressingName);
  appliedPressing = pressing;
  window.dispatchEvent(
    new CustomEvent<VinylPressing>("vinyldeck:vinyl-pressing", {
      detail: pressing,
    }),
  );
}

export function resetVinylPressing(): void {
  if (!appliedPressing) return;
  const root = document.documentElement;
  root.removeAttribute("data-vinyl-pressing");
  root.removeAttribute("data-vinyl-recipe");
  root.removeAttribute("data-vinyl-pressing-name");

  for (const property of Object.keys(appliedPressing.cssVars)) {
    root.style.removeProperty(property);
  }

  appliedPressing = null;
  window.dispatchEvent(
    new CustomEvent<VinylPressing | null>("vinyldeck:vinyl-pressing", {
      detail: null,
    }),
  );
}
