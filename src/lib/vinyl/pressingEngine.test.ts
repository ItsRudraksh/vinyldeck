import { describe, expect, it } from "vitest";
import { extractPaletteFromPixels } from "./artworkPalette";
import {
  buildPalette,
  colorFromRgb,
  createFallbackPalette,
  deriveVinylPressing,
  getPairedAmbientMode,
} from "./pressingEngine";
import type {
  ArtworkPalette,
  VinylPressingMode,
  VinylPressingRecipe,
  VinylPressingType,
} from "./pressingEngine";

type Rgba = readonly [number, number, number, number];

function makePixels(entries: readonly (readonly [Rgba, number])[]): Uint8ClampedArray {
  const totalPixels = entries.reduce((sum, [, count]) => sum + count, 0);
  const pixels = new Uint8ClampedArray(totalPixels * 4);
  let offset = 0;

  for (const [[r, g, b, a], count] of entries) {
    for (let index = 0; index < count; index += 1) {
      pixels[offset] = r;
      pixels[offset + 1] = g;
      pixels[offset + 2] = b;
      pixels[offset + 3] = a;
      offset += 4;
    }
  }

  return pixels;
}

const FIXED_SEEDS = Array.from({ length: 24 }, (_, index) => `fixed-seed-${index + 1}`);

describe("artworkPalette pixel extraction", () => {
  it("ignores low-alpha pixels and returns null when no opaque pixels remain", () => {
    expect(extractPaletteFromPixels(new Uint8ClampedArray(0))).toBeNull();
    expect(extractPaletteFromPixels(makePixels([[[220, 40, 40, 30], 16]]))).toBeNull();

    const mixed = extractPaletteFromPixels(
      makePixels([
        [[240, 30, 30, 0], 16],
        [[40, 90, 200, 255], 8],
      ]),
    );

    expect(mixed).not.toBeNull();
    expect(mixed?.primary).toEqual(colorFromRgb(40, 90, 200));
    expect(mixed?.characteristics.hueFamilies).toBe(1);
  });

  it("classifies pure black and pure white covers as neutral dark and light", () => {
    const black = extractPaletteFromPixels(makePixels([[[0, 0, 0, 255], 32]]));
    const white = extractPaletteFromPixels(makePixels([[[255, 255, 255, 255], 32]]));

    expect(black).not.toBeNull();
    expect(black?.characteristics.lightness).toBeLessThan(0.05);
    expect(black?.characteristics.chromaCoverage).toBe(0);
    expect(black?.characteristics.hueFamilies).toBe(0);

    expect(white).not.toBeNull();
    expect(white?.characteristics.lightness).toBeGreaterThan(0.95);
    expect(white?.characteristics.chromaCoverage).toBe(0);
    expect(white?.characteristics.hueFamilies).toBe(0);
  });

  it("prevents tiny vivid color coverage from displacing a neutral cover", () => {
    const palette = extractPaletteFromPixels(
      makePixels([
        [[36, 36, 36, 255], 98],
        [[240, 30, 30, 255], 2],
      ]),
    );

    expect(palette).not.toBeNull();
    expect(palette?.characteristics.chromaCoverage).toBeCloseTo(0.02, 4);
    expect(palette?.characteristics.hueFamilies).toBe(0);
    const { r, g, b } = palette!.primary;
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(2);

    const pressing = deriveVinylPressing(palette, "neutral-with-tiny-text");
    expect(["audiophile-black", "smoke-clear", "galaxy", "brushed-dubplate", "kintsugi-marble", "stoneware-ceramic"]).toContain(pressing.recipe);
  });
});

describe("deriveVinylPressing classification and fallbacks", () => {
  it("maps lightness, chroma, contrast, and hue-family regimes to expected recipe pools", () => {
    const neutralDark = buildPalette(
      colorFromRgb(30, 30, 30),
      colorFromRgb(45, 45, 45),
      colorFromRgb(60, 60, 60),
      colorFromRgb(35, 35, 35),
    );
    const neutralGray = buildPalette(
      colorFromRgb(120, 120, 120),
      colorFromRgb(130, 130, 130),
      colorFromRgb(140, 140, 140),
      colorFromRgb(125, 125, 125),
    );
    const neutralLight = buildPalette(
      colorFromRgb(220, 220, 220),
      colorFromRgb(235, 235, 235),
      colorFromRgb(245, 245, 245),
      colorFromRgb(230, 230, 230),
    );
    const darkHueColor = colorFromRgb(40, 70, 140);
    const darkHue = buildPalette(darkHueColor, darkHueColor, darkHueColor, darkHueColor);
    const lightHueColor = colorFromRgb(100, 160, 230);
    const singleHue = buildPalette(lightHueColor, lightHueColor, lightHueColor, lightHueColor);
    const highContrast = buildPalette(
      colorFromRgb(20, 20, 20),
      colorFromRgb(130, 190, 255),
      colorFromRgb(130, 190, 255),
      colorFromRgb(100, 120, 140),
    );
    const twoHue = buildPalette(
      colorFromRgb(220, 50, 50),
      colorFromRgb(40, 90, 220),
      colorFromRgb(40, 90, 220),
      colorFromRgb(130, 70, 135),
    );
    const manyHue = buildPalette(
      colorFromRgb(220, 50, 50),
      colorFromRgb(40, 190, 80),
      colorFromRgb(40, 90, 220),
      colorFromRgb(110, 110, 110),
    );

    const cases: Array<[ArtworkPalette, readonly VinylPressingRecipe[]]> = [
      [neutralDark, ["audiophile-black", "smoke-clear", "galaxy", "brushed-dubplate", "stoneware-ceramic", "kintsugi-marble"]],
      [neutralGray, ["smoke-clear", "marble-blend", "merge", "splatter", "brushed-dubplate", "stoneware-ceramic", "holographic-cdr", "kintsugi-marble"]],
      [neutralLight, ["clear-tint", "opaque-solid", "marble-blend", "frosted-glass", "stoneware-ceramic", "dichroic-crystal"]],
      [darkHue, ["smoke-clear", "galaxy", "opaque-solid", "color-in-color", "brushed-dubplate", "liquid-filled", "kintsugi-marble", "marble-blend"]],
      [singleHue, ["opaque-solid", "clear-tint", "marble-blend", "color-in-color", "frosted-glass", "liquid-filled", "stoneware-ceramic", "dichroic-crystal"]],
      [highContrast, ["splatter", "color-in-color", "marble-blend", "merge", "holographic-cdr", "liquid-filled", "kintsugi-marble"]],
      [twoHue, ["merge", "marble-blend", "color-in-color", "splatter", "pinwheel", "liquid-filled", "holographic-cdr", "frosted-glass", "dichroic-crystal"]],
      [manyHue, ["pinwheel", "galaxy", "splatter", "merge", "marble-blend", "holographic-cdr", "liquid-filled", "dichroic-crystal"]],
    ];

    for (const [palette, expectedPool] of cases) {
      const pressing = deriveVinylPressing(palette, "classification-seed");
      expect(expectedPool).toContain(pressing.recipe);
    }
  });

  it("normalizes seed whitespace, casing, NFC unicode, and empty fallbacks", () => {
    const palette = buildPalette(
      colorFromRgb(210, 70, 90),
      colorFromRgb(60, 120, 210),
      colorFromRgb(240, 200, 80),
      colorFromRgb(140, 110, 130),
    );

    const nfd = deriveVinylPressing(palette, "  Cafe\u0301 Deluxe  ");
    const nfc = deriveVinylPressing(palette, "CAF\u00c9 DELUXE");

    expect(nfd.seed).toBe("caf\u00e9 deluxe");
    expect(nfc).toEqual(nfd);

    const empty = deriveVinylPressing(palette, "");
    const whitespace = deriveVinylPressing(palette, "   \t\n ");

    expect(empty.seed).toBe("vinyldeck:unknown-record");
    expect(whitespace).toEqual(empty);
  });

  it("produces repeatable outputs including CSS variables and splatter/galaxy deposits", () => {
    const palette = buildPalette(
      colorFromRgb(220, 50, 50),
      colorFromRgb(40, 190, 80),
      colorFromRgb(40, 90, 220),
      colorFromRgb(110, 110, 110),
    );

    const first = deriveVinylPressing(palette, "Artist - Repeatability", "splatter");
    const second = deriveVinylPressing(palette, "Artist - Repeatability", "splatter");

    expect(first).toEqual(second);
    expect(first.cssVars["--pressing-primary"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(first.cssVars["--pressing-seed-angle"]).toMatch(/^\d+deg$/);
    expect(first.cssVars["--pressing-fill-opacity"]).toBe(first.material.alpha.toFixed(3));
    expect(first.cssVars["--pressing-deposits"]).toContain("radial-gradient(");
    expect(first.cssVars["--pressing-deposits-eco"]).toContain("radial-gradient(");

    const solid = deriveVinylPressing(palette, "Artist - Repeatability", "marble");
    expect(solid.cssVars["--pressing-deposits"]).toBeUndefined();
    expect(solid.cssVars["--pressing-deposits-eco"]).toBeUndefined();
  });

  it("respects all manual pressing mode overrides", () => {
    const palette = buildPalette(
      colorFromRgb(180, 60, 120),
      colorFromRgb(60, 150, 200),
      colorFromRgb(240, 210, 90),
      colorFromRgb(130, 120, 140),
    );

    const overrides: ReadonlyArray<{
      mode: Exclude<VinylPressingMode, "auto">;
      recipe: VinylPressingRecipe;
      type: VinylPressingType;
      name: string;
      recipeId: number;
    }> = [
      { mode: "black", recipe: "audiophile-black", type: "audiophile-black", name: "Classic Black", recipeId: 8 },
      { mode: "clear", recipe: "clear-tint", type: "translucent", name: "Clear Tint", recipeId: 1 },
      { mode: "smoke", recipe: "smoke-clear", type: "smoke", name: "Smoke", recipeId: 2 },
      { mode: "marble", recipe: "marble-blend", type: "marble", name: "Veined Marble", recipeId: 3 },
      { mode: "splatter", recipe: "splatter", type: "splatter", name: "Splatter", recipeId: 4 },
      { mode: "split", recipe: "merge", type: "dual-tone", name: "Split", recipeId: 6 },
      { mode: "core", recipe: "color-in-color", type: "translucent", name: "Color in Color", recipeId: 5 },
      { mode: "galaxy", recipe: "galaxy", type: "smoke", name: "Galaxy", recipeId: 7 },
      { mode: "pinwheel", recipe: "pinwheel", type: "dual-tone", name: "Pinwheel", recipeId: 6 },
    ];

    for (const expected of overrides) {
      const pressing = deriveVinylPressing(palette, "override-seed", expected.mode);
      expect(pressing.recipe).toBe(expected.recipe);
      expect(pressing.type).toBe(expected.type);
      expect(pressing.pressingName).toBe(expected.name);
      expect(pressing.material.recipeId).toBe(expected.recipeId);
    }
  });

  it("falls back to audiophile-black when artwork is missing in auto mode", () => {
    const pressing = deriveVinylPressing(null, "Missing Cover");

    expect(pressing.recipe).toBe("audiophile-black");
    expect(pressing.type).toBe("audiophile-black");
    expect(pressing.pressingName).toBe("Classic Black");
    expect(pressing.colors.primary.r).toBe(pressing.colors.primary.g);
    expect(pressing.colors.primary.g).toBe(pressing.colors.primary.b);

    const clearNoArt = deriveVinylPressing(null, "Missing Cover", "clear");
    expect(clearNoArt.recipe).toBe("clear-tint");
    expect(clearNoArt.colors.primary.r).toBe(clearNoArt.colors.primary.g);
  });

  it("produces recipe variety across fixed seeds for monochrome and vivid multi-hue covers", () => {
    const monochrome = createFallbackPalette();
    const monochromeRecipes = new Set(
      FIXED_SEEDS.map((seed) => deriveVinylPressing(monochrome, seed).recipe),
    );
    expect(monochromeRecipes.size).toBeGreaterThanOrEqual(2);
    for (const recipe of monochromeRecipes) {
      expect(["audiophile-black", "smoke-clear", "galaxy", "brushed-dubplate", "stoneware-ceramic", "kintsugi-marble"]).toContain(recipe);
    }

    const vividMultiHue = buildPalette(
      colorFromRgb(220, 45, 55),
      colorFromRgb(35, 195, 90),
      colorFromRgb(45, 95, 230),
      colorFromRgb(115, 115, 120),
    );
    const vividRecipes = new Set(
      FIXED_SEEDS.map((seed) => deriveVinylPressing(vividMultiHue, seed).recipe),
    );
    expect(vividRecipes.size).toBeGreaterThanOrEqual(3);
    for (const recipe of vividRecipes) {
      expect(["pinwheel", "galaxy", "splatter", "merge", "marble-blend", "holographic-cdr", "liquid-filled", "dichroic-crystal"]).toContain(recipe);
    }
  });

  it("pairs every vinyl recipe with a curated ambient lighting shader", () => {
    expect(getPairedAmbientMode("liquid-filled")).toBe("caustics");
    expect(getPairedAmbientMode("holographic-cdr")).toBe("aurora");
    expect(getPairedAmbientMode("dichroic-crystal")).toBe("aurora");
    expect(getPairedAmbientMode("audiophile-black")).toBe("shafts");
    expect(getPairedAmbientMode("marble-blend")).toBe("kawarp");
    expect(getPairedAmbientMode("kintsugi-marble")).toBe("beam");
    expect(getPairedAmbientMode(null)).toBe("kawarp");
  });
});
