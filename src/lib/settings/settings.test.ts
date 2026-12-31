import { describe, expect, it } from "vitest";
import { validateSettings } from "./index";
import type { SettingsPatch } from "./index";
import {
  getMiniSurfacePatch,
  getNextMiniSurface,
  resolveMiniSurface,
} from "./miniSurface";
import {
  DEFAULT_SETTINGS,
  MINI_WIDGET_CONTENTS,
  RENDER_QUALITIES,
  VINYL_PRESSINGS,
} from "./types";

describe("settings validation", () => {
  it("exposes expected v2 defaults for mini, vinyl, lyrics, and render preferences", () => {
    expect(DEFAULT_SETTINGS.version).toBe(2);
    expect(DEFAULT_SETTINGS.miniTransparentMode).toBe(false);
    expect(DEFAULT_SETTINGS.miniWidget).toBe(false);
    expect(DEFAULT_SETTINGS.miniWidgetContent).toBe("vinyl");
    expect(DEFAULT_SETTINGS.miniLocked).toBe(false);
    expect(DEFAULT_SETTINGS.miniSnap).toBe(true);
    expect(DEFAULT_SETTINGS.vinylPressing).toBe("auto");
    expect(DEFAULT_SETTINGS.lyricMotion).toBe(true);
    expect(DEFAULT_SETTINGS.renderQuality).toBe("auto");
  });

  it("falls back to safe defaults for invalid or wrong-typed values", () => {
    const validated = validateSettings({
      miniTransparentMode: "yes",
      miniWidget: 1,
      miniWidgetContent: "poster",
      miniLocked: "true",
      miniSnap: null,
      vinylPressing: "holographic",
      lyricMotion: "off",
      renderQuality: "ultra",
    });

    expect(validated.miniTransparentMode).toBe(false);
    expect(validated.miniWidget).toBe(false);
    expect(validated.miniWidgetContent).toBe("vinyl");
    expect(validated.miniLocked).toBe(false);
    expect(validated.miniSnap).toBe(true);
    expect(validated.vinylPressing).toBe("auto");
    expect(validated.lyricMotion).toBe(true);
    expect(validated.renderQuality).toBe("auto");
  });

  it("preserves miniTransparentMode when migrating payloads missing new v2 fields", () => {
    const validated = validateSettings({
      version: 2,
      miniTransparentMode: true,
    });

    expect(validated.miniTransparentMode).toBe(true);
    expect(validated.miniWidget).toBe(false);
    expect(validated.miniWidgetContent).toBe("vinyl");
    expect(validated.miniLocked).toBe(false);
    expect(validated.miniSnap).toBe(true);
    expect(validated.vinylPressing).toBe("auto");
    expect(validated.lyricMotion).toBe(true);
    expect(validated.renderQuality).toBe("auto");
  });

  it("accepts all valid vinylPressing and renderQuality values", () => {
    for (const vinylPressing of VINYL_PRESSINGS) {
      expect(validateSettings({ vinylPressing }).vinylPressing).toBe(
        vinylPressing,
      );
    }

    for (const renderQuality of RENDER_QUALITIES) {
      expect(validateSettings({ renderQuality }).renderQuality).toBe(
        renderQuality,
      );
    }

    for (const miniWidgetContent of MINI_WIDGET_CONTENTS) {
      expect(validateSettings({ miniWidgetContent }).miniWidgetContent).toBe(
        miniWidgetContent,
      );
    }
  });

  it("supports typed patch merging without dropping unrelated settings", () => {
    const patch: SettingsPatch = {
      miniWidget: true,
      miniWidgetContent: "lyrics",
      miniTransparentMode: true,
      miniLocked: true,
      miniSnap: false,
      vinylPressing: "galaxy",
      lyricMotion: false,
      renderQuality: "eco",
    };

    const merged = validateSettings({ ...DEFAULT_SETTINGS, ...patch });

    expect(merged.miniWidget).toBe(true);
    expect(merged.miniWidgetContent).toBe("lyrics");
    expect(merged.miniTransparentMode).toBe(true);
    expect(merged.miniLocked).toBe(true);
    expect(merged.miniSnap).toBe(false);
    expect(merged.vinylPressing).toBe("galaxy");
    expect(merged.lyricMotion).toBe(false);
    expect(merged.renderQuality).toBe("eco");
    expect(merged.theme).toBe(DEFAULT_SETTINGS.theme);
  });

  it("resolves, cycles, and patches Mini surfaces while preserving stored content", () => {
    expect(
      resolveMiniSurface({
        miniTransparentMode: false,
        miniWidget: false,
        miniWidgetContent: "lyrics",
      }),
    ).toBe("standard");
    expect(
      resolveMiniSurface({
        miniTransparentMode: true,
        miniWidget: false,
        miniWidgetContent: "vinyl",
      }),
    ).toBe("acrylic");
    expect(
      resolveMiniSurface({
        miniTransparentMode: true,
        miniWidget: true,
        miniWidgetContent: "vinyl",
      }),
    ).toBe("widget");
    expect(
      resolveMiniSurface({
        miniTransparentMode: false,
        miniWidget: true,
        miniWidgetContent: "lyrics",
      }),
    ).toBe("lyrics");

    expect(getNextMiniSurface("standard")).toBe("acrylic");
    expect(getNextMiniSurface("acrylic")).toBe("widget");
    expect(getNextMiniSurface("widget")).toBe("lyrics");
    expect(getNextMiniSurface("lyrics")).toBe("standard");

    expect(getMiniSurfacePatch("standard")).toEqual({
      miniTransparentMode: false,
      miniWidget: false,
    });
    expect(getMiniSurfacePatch("acrylic")).toEqual({
      miniTransparentMode: true,
      miniWidget: false,
    });
    expect(getMiniSurfacePatch("widget")).toEqual({
      miniTransparentMode: false,
      miniWidget: true,
      miniWidgetContent: "vinyl",
    });
    expect(getMiniSurfacePatch("lyrics")).toEqual({
      miniTransparentMode: false,
      miniWidget: true,
      miniWidgetContent: "lyrics",
    });
  });
});
