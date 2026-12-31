import type { PersistedSettings } from "./types";

export const MINI_SURFACES = ["standard", "acrylic", "widget", "lyrics"] as const;
export type MiniSurface = (typeof MINI_SURFACES)[number];

export const MINI_SURFACE_OPTIONS: Array<{ value: MiniSurface; label: string }> = [
  { value: "standard", label: "Standard" },
  { value: "acrylic", label: "Acrylic" },
  { value: "widget", label: "Vinyl Widget" },
  { value: "lyrics", label: "Lyrics Widget" },
];

const MINI_SURFACE_CYCLE_LABELS: Record<MiniSurface, string> = {
  standard: "Use Standard",
  acrylic: "Use Acrylic",
  widget: "Use Vinyl Widget",
  lyrics: "Use Lyrics Widget",
};

type MiniSurfaceFlags = Pick<
  PersistedSettings,
  "miniTransparentMode" | "miniWidget" | "miniWidgetContent"
>;

export type MiniSurfacePatch = Pick<
  Partial<PersistedSettings>,
  "miniTransparentMode" | "miniWidget" | "miniWidgetContent"
>;

export function resolveMiniSurface(settings: MiniSurfaceFlags): MiniSurface {
  if (settings.miniWidget) {
    return settings.miniWidgetContent === "lyrics" ? "lyrics" : "widget";
  }
  return settings.miniTransparentMode ? "acrylic" : "standard";
}

export function getNextMiniSurface(surface: MiniSurface): MiniSurface {
  const index = MINI_SURFACES.indexOf(surface);
  return MINI_SURFACES[(index + 1) % MINI_SURFACES.length];
}

export function getMiniSurfacePatch(surface: MiniSurface): MiniSurfacePatch {
  switch (surface) {
    case "acrylic":
      return { miniTransparentMode: true, miniWidget: false };
    case "widget":
      return {
        miniTransparentMode: false,
        miniWidget: true,
        miniWidgetContent: "vinyl",
      };
    case "lyrics":
      return {
        miniTransparentMode: false,
        miniWidget: true,
        miniWidgetContent: "lyrics",
      };
    case "standard":
    default:
      return { miniTransparentMode: false, miniWidget: false };
  }
}

export function getMiniSurfaceCycleLabel(nextSurface: MiniSurface): string {
  return MINI_SURFACE_CYCLE_LABELS[nextSurface];
}
