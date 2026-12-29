import { describe, expect, it } from "vitest";
import { validateSettings } from "./index";
import type { SettingsPatch } from "./index";
import {
  DEFAULT_SETTINGS,
  RENDER_QUALITIES,
  VINYL_PRESSINGS,
} from "./types";

describe("settings validation", () => {
  it("exposes expected v2 defaults for mini, vinyl, lyrics, and render preferences", () => {
    expect(DEFAULT_SETTINGS.version).toBe(2);
    expect(DEFAULT_SETTINGS.miniTransparentMode).toBe(false);
    expect(DEFAULT_SETTINGS.miniWidget).toBe(false);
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
      miniLocked: "true",
      miniSnap: null,
      vinylPressing: "holographic",
      lyricMotion: "off",
      renderQuality: "ultra",
    });

    expect(validated.miniTransparentMode).toBe(false);
    expect(validated.miniWidget).toBe(false);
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
  });

  it("supports typed patch merging without dropping unrelated settings", () => {
    const patch: SettingsPatch = {
      miniWidget: true,
      miniTransparentMode: true,
      miniLocked: true,
      miniSnap: false,
      vinylPressing: "galaxy",
      lyricMotion: false,
      renderQuality: "eco",
    };

    const merged = validateSettings({ ...DEFAULT_SETTINGS, ...patch });

    expect(merged.miniWidget).toBe(true);
    expect(merged.miniTransparentMode).toBe(true);
    expect(merged.miniLocked).toBe(true);
    expect(merged.miniSnap).toBe(false);
    expect(merged.vinylPressing).toBe("galaxy");
    expect(merged.lyricMotion).toBe(false);
    expect(merged.renderQuality).toBe("eco");
    expect(merged.theme).toBe(DEFAULT_SETTINGS.theme);
  });
});
