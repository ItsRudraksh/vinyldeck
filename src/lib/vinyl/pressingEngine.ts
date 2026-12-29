import { createFallbackPalette } from "./artworkPalette";
import type { ArtworkPalette } from "./artworkPalette";
import {
  chroma,
  clamp,
  colorFromRgb,
  oklabToRgb,
  perceptualDistanceSquared,
  toOklab,
} from "./color";
import type { Oklab, RgbColor } from "./color";
import { getPhysicalDiscProfile } from "./materialPhysics";
import type { PhysicalDiscProfile } from "./materialPhysics";

export { buildPalette, createFallbackPalette } from "./artworkPalette";
export { clamp, colorFromRgb } from "./color";
export { getPhysicalDiscProfile } from "./materialPhysics";
export type { ArtworkPalette } from "./artworkPalette";
export type { RgbColor } from "./color";
export type { DiscMaterialClass, PhysicalDiscProfile } from "./materialPhysics";

export type PairedAmbientShader = "kawarp" | "caustics" | "shafts" | "beam" | "aurora";

export type VinylPressingType =
  | "solid"
  | "marble"
  | "splatter"
  | "translucent"
  | "dual-tone"
  | "smoke"
  | "audiophile-black"
  | "liquid"
  | "dubplate"
  | "ceramic"
  | "frosted"
  | "cdr"
  | "kintsugi"
  | "dichroic";

export type VinylPressingRecipe =
  | "opaque-solid"
  | "clear-tint"
  | "smoke-clear"
  | "marble-blend"
  | "splatter"
  | "color-in-color"
  | "merge"
  | "galaxy"
  | "audiophile-black"
  | "pinwheel"
  | "liquid-filled"
  | "brushed-dubplate"
  | "stoneware-ceramic"
  | "frosted-glass"
  | "holographic-cdr"
  | "kintsugi-marble"
  | "dichroic-crystal";

export type VinylPressingMode =
  | "auto"
  | "black"
  | "clear"
  | "smoke"
  | "marble"
  | "splatter"
  | "split"
  | "core"
  | "galaxy"
  | "pinwheel"
  | "liquid"
  | "dubplate"
  | "ceramic"
  | "frosted"
  | "cdr"
  | "kintsugi"
  | "dichroic";

export interface VinylShaderMaterial {
  recipeId: number;
  translucency: number;
  roughness: number;
  grooveIntensity: number;
  diffraction: number;
  rimAbsorption: number;
  textureScale: number;
  splatterDensity: number;
  marbleFlow: number;
  smokeDensity: number;
  alpha: number;
}

export interface VinylPressing {
  type: VinylPressingType;
  recipe: VinylPressingRecipe;
  pressingName: string;
  seed: string;
  seedHash: number;
  colors: {
    primary: RgbColor;
    secondary: RgbColor;
    accent: RgbColor;
    deep: RgbColor;
    highlight: RgbColor;
    edge: RgbColor;
  };
  material: VinylShaderMaterial;
  physics: PhysicalDiscProfile;
  cssVars: Record<string, string>;
}

const RECIPE_INFO = {
  "opaque-solid": { type: "solid", label: "Solid Color", shaderId: 0 },
  "clear-tint": { type: "translucent", label: "Clear Tint", shaderId: 1 },
  "smoke-clear": { type: "smoke", label: "Smoke", shaderId: 2 },
  "marble-blend": { type: "marble", label: "Veined Marble", shaderId: 3 },
  "splatter": { type: "splatter", label: "Splatter", shaderId: 4 },
  "color-in-color": { type: "translucent", label: "Color in Color", shaderId: 5 },
  "merge": { type: "dual-tone", label: "Split", shaderId: 6 },
  "galaxy": { type: "smoke", label: "Galaxy", shaderId: 7 },
  "audiophile-black": { type: "audiophile-black", label: "Classic Black", shaderId: 8 },
  "pinwheel": { type: "dual-tone", label: "Pinwheel", shaderId: 6 },
  "liquid-filled": { type: "liquid", label: "Liquid-Filled", shaderId: 9 },
  "brushed-dubplate": { type: "dubplate", label: "Brushed Dubplate", shaderId: 10 },
  "stoneware-ceramic": { type: "ceramic", label: "Stoneware Ceramic", shaderId: 11 },
  "frosted-glass": { type: "frosted", label: "Frosted Glass", shaderId: 12 },
  "holographic-cdr": { type: "cdr", label: "Holographic CD-R", shaderId: 13 },
  "kintsugi-marble": { type: "kintsugi", label: "Kintsugi Gold", shaderId: 14 },
  "dichroic-crystal": { type: "dichroic", label: "Dichroic Crystal", shaderId: 15 },
} as const satisfies Record<
  VinylPressingRecipe,
  { type: VinylPressingType; label: string; shaderId: number }
>;

const MODE_RECIPE = {
  black: "audiophile-black",
  clear: "clear-tint",
  smoke: "smoke-clear",
  marble: "marble-blend",
  splatter: "splatter",
  split: "merge",
  core: "color-in-color",
  galaxy: "galaxy",
  pinwheel: "pinwheel",
  liquid: "liquid-filled",
  dubplate: "brushed-dubplate",
  ceramic: "stoneware-ceramic",
  frosted: "frosted-glass",
  cdr: "holographic-cdr",
  kintsugi: "kintsugi-marble",
  dichroic: "dichroic-crystal",
} as const satisfies Record<Exclude<VinylPressingMode, "auto">, VinylPressingRecipe>;

/**
 * Curated PBR material -> ambient lighting pairings so Auto Ambient showcases
 * every procedural shader harmoniously alongside each vinyl craft.
 */
const PAIRED_AMBIENT_MAP: Record<VinylPressingRecipe, PairedAmbientShader> = {
  "liquid-filled": "caustics",
  "clear-tint": "caustics",
  "holographic-cdr": "aurora",
  "dichroic-crystal": "aurora",
  "galaxy": "aurora",
  "audiophile-black": "shafts",
  "brushed-dubplate": "shafts",
  "smoke-clear": "shafts",
  "marble-blend": "kawarp",
  "splatter": "kawarp",
  "merge": "kawarp",
  "pinwheel": "kawarp",
  "frosted-glass": "kawarp",
  "kintsugi-marble": "beam",
  "stoneware-ceramic": "beam",
  "opaque-solid": "beam",
  "color-in-color": "beam",
};

export function getPairedAmbientMode(
  recipe: VinylPressingRecipe | null | undefined,
): PairedAmbientShader {
  if (!recipe) return "kawarp";
  return PAIRED_AMBIENT_MAP[recipe] ?? "kawarp";
}

type RecipePool = readonly [VinylPressingRecipe, number][];

// All 17 vinyl crafts (16 selectable modes + opaque-solid) are represented
// across the 8 artwork-characteristic pools, with each pool summing to 100.
const RECIPE_POOLS = {
  darkNeutral: [
    ["audiophile-black", 26],
    ["brushed-dubplate", 20],
    ["smoke-clear", 18],
    ["kintsugi-marble", 16],
    ["galaxy", 12],
    ["stoneware-ceramic", 8],
  ],
  lightNeutral: [
    ["marble-blend", 24],
    ["frosted-glass", 22],
    ["stoneware-ceramic", 20],
    ["clear-tint", 18],
    ["dichroic-crystal", 16],
  ],
  grayNeutral: [
    ["brushed-dubplate", 22],
    ["marble-blend", 20],
    ["stoneware-ceramic", 18],
    ["smoke-clear", 16],
    ["holographic-cdr", 8],
    ["kintsugi-marble", 16],
  ],
  darkHue: [
    ["liquid-filled", 20],
    ["smoke-clear", 18],
    ["galaxy", 18],
    ["kintsugi-marble", 16],
    ["marble-blend", 14],
    ["color-in-color", 14],
  ],
  singleHue: [
    ["liquid-filled", 20],
    ["frosted-glass", 18],
    ["opaque-solid", 18],
    ["marble-blend", 18],
    ["stoneware-ceramic", 14],
    ["dichroic-crystal", 12],
  ],
  highContrast: [
    ["liquid-filled", 20],
    ["splatter", 18],
    ["marble-blend", 20],
    ["holographic-cdr", 10],
    ["merge", 18],
    ["kintsugi-marble", 14],
  ],
  twoHue: [
    ["liquid-filled", 18],
    ["marble-blend", 16],
    ["merge", 16],
    ["frosted-glass", 14],
    ["dichroic-crystal", 14],
    ["splatter", 12],
    ["pinwheel", 10],
  ],
  manyHue: [
    ["liquid-filled", 20],
    ["holographic-cdr", 10],
    ["dichroic-crystal", 18],
    ["pinwheel", 16],
    ["galaxy", 14],
    ["splatter", 12],
    ["marble-blend", 10],
  ],
} as const satisfies Record<string, RecipePool>;

const BLACK_PIGMENT = { l: 0.19, a: 0, b: 0 };
const NEUTRAL_LIGHT = { l: 0.84, a: 0, b: 0 };

export function deriveVinylPressing(
  palette: ArtworkPalette | null,
  seedInput: string,
  mode: VinylPressingMode = "auto",
): VinylPressing {
  const seed = seedInput.trim().normalize("NFC").toLowerCase() || "vinyldeck:unknown-record";
  const seedHash = hashString(seed);
  const recipe =
    mode === "auto"
      ? palette
        ? chooseRecipe(palette, seededUnit(seedHash))
        : "audiophile-black"
      : MODE_RECIPE[mode];
  const { type, label, shaderId } = RECIPE_INFO[recipe];
  const material = shaderMaterial(recipe, shaderId, seedHash);
  const physics = getPhysicalDiscProfile(recipe);
  const pigments = preparePigments(palette ?? createFallbackPalette(), recipe);
  const colors = {
    primary: oklabToRgb(pigments.primary),
    secondary: oklabToRgb(pigments.secondary),
    accent: oklabToRgb(pigments.accent),
    deep: oklabToRgb(pigment(pigments.primary, 0.14, 0.61, -0.16, 0.83)),
    highlight: oklabToRgb(pigment(pigments.primary, 0.49, 0.95, 0.23, 0.58)),
    edge: oklabToRgb(pigment(pigments.primary, 0.09, 0.56, -0.29, 0.75)),
  };

  return {
    type,
    recipe,
    pressingName: label,
    seed,
    seedHash,
    colors,
    material,
    physics,
    cssVars: pressingCssVars(colors, recipe, material, seedHash),
  };
}

function chooseRecipe(palette: ArtworkPalette, roll: number): VinylPressingRecipe {
  const { lightness, contrast, chromaCoverage, hueFamilies } = palette.characteristics;
  let pool: RecipePool;
  if (chromaCoverage < 0.12) {
    pool =
      lightness < 0.36
        ? RECIPE_POOLS.darkNeutral
        : lightness > 0.77
          ? RECIPE_POOLS.lightNeutral
          : RECIPE_POOLS.grayNeutral;
  } else if (hueFamilies >= 3 && chromaCoverage > 0.36) {
    pool = RECIPE_POOLS.manyHue;
  } else if (hueFamilies >= 2) {
    pool = RECIPE_POOLS.twoHue;
  } else if (contrast > 0.39) {
    pool = RECIPE_POOLS.highContrast;
  } else {
    pool = lightness < 0.46 ? RECIPE_POOLS.darkHue : RECIPE_POOLS.singleHue;
  }

  let threshold = roll * 100;
  for (const [recipe, weight] of pool) {
    threshold -= weight;
    if (threshold < 0) return recipe;
  }
  return pool[0][0];
}

function preparePigments(
  palette: ArtworkPalette,
  recipe: VinylPressingRecipe,
): {
  primary: Oklab;
  secondary: Oklab;
  accent: Oklab;
} {
  if (recipe === "audiophile-black") {
    return { primary: BLACK_PIGMENT, secondary: { ...BLACK_PIGMENT, l: 0.34 }, accent: NEUTRAL_LIGHT };
  }

  const base = toOklab(palette.primary);
  const second = toOklab(palette.secondary);
  const third = toOklab(palette.accent);
  const neutral = palette.characteristics.chromaCoverage < 0.12;
  const clear =
    recipe === "clear-tint" ||
    recipe === "color-in-color" ||
    recipe === "frosted-glass" ||
    recipe === "liquid-filled";
  const dark =
    recipe === "galaxy" ||
    recipe === "smoke-clear" ||
    recipe === "brushed-dubplate" ||
    recipe === "kintsugi-marble";
  const primary = pigment(
    base,
    clear ? 0.46 : 0.34,
    dark ? 0.64 : 0.93,
    clear ? 0.09 : 0.025,
    neutral ? 0.5 : 1.08,
  );
  const secondarySource =
    perceptualDistanceSquared(base, second) < 0.095 ** 2
      ? { ...base, l: base.l > 0.7 ? base.l - 0.27 : base.l + 0.29 }
      : second;
  let secondary = pigment(secondarySource, 0.29, 0.94, 0.04, neutral ? 0.55 : 1.06);
  if (perceptualDistanceSquared(primary, secondary) < 0.14 ** 2) {
    secondary = { ...secondary, l: primary.l > 0.69 ? primary.l - 0.23 : primary.l + 0.23 };
  }
  const accentSource =
    Math.min(
      perceptualDistanceSquared(base, third),
      perceptualDistanceSquared(second, third),
    ) <
    0.092 ** 2
      ? { ...secondary, l: secondary.l > 0.73 ? secondary.l - 0.25 : secondary.l + 0.22 }
      : third;
  const accent = pigment(accentSource, 0.38, 0.96, 0.04, neutral ? 0.46 : 1.15);

  return { primary, secondary, accent };
}

function pigment(
  color: Oklab,
  min: number,
  max: number,
  lift: number,
  colorStrength: number,
): Oklab {
  const nextL = clamp(color.l + lift, min, max);
  const c = chroma(color);
  const scale = Math.min(colorStrength, 0.24 / Math.max(c, 0.001));
  let a = color.a * scale;
  let b = color.b * scale;
  if (c > 0.045 && nextL < 0.72) {
    const deg = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
    if (deg >= 72 && deg <= 128) {
      const darkFactor = clamp((0.72 - nextL) / 0.38, 0, 1);
      const centerWeight = 1 - Math.abs(deg - 100) / 28;
      const shiftRad = -(16 * darkFactor * clamp(centerWeight, 0.25, 1)) * (Math.PI / 180);
      const cosS = Math.cos(shiftRad);
      const sinS = Math.sin(shiftRad);
      const na = a * cosS - b * sinS;
      const nb = a * sinS + b * cosS;
      a = na;
      b = nb;
    }
  }
  return { l: nextL, a, b };
}

function shaderMaterial(
  recipe: VinylPressingRecipe,
  recipeId: number,
  hash: number,
): VinylShaderMaterial {
  const clear =
    recipe === "clear-tint" ||
    recipe === "color-in-color" ||
    recipe === "frosted-glass" ||
    recipe === "liquid-filled";
  const smoke = recipe === "smoke-clear";
  const shimmer =
    recipe === "galaxy" ||
    recipe === "holographic-cdr" ||
    recipe === "dichroic-crystal" ||
    clear;
  const variance = seededUnit(hash ^ 0x91e10da5);
  return {
    recipeId,
    translucency:
      recipe === "frosted-glass"
        ? 0.82
        : recipe === "liquid-filled"
          ? 0.72
          : recipe === "dichroic-crystal"
            ? 0.66
            : clear
              ? 0.62
              : smoke
                ? 0.44
                : 0.03,
    roughness:
      recipe === "stoneware-ceramic"
        ? 0.84
        : recipe === "liquid-filled" || recipe === "dichroic-crystal"
          ? 0.12
          : clear
            ? 0.25
            : 0.38,
    grooveIntensity: recipe === "holographic-cdr" ? 0.28 : clear ? 0.75 : 0.73,
    diffraction:
      recipe === "holographic-cdr"
        ? 0.95
        : recipe === "dichroic-crystal"
          ? 0.78
          : shimmer
            ? 0.22
            : 0.11,
    rimAbsorption: clear || smoke ? 0.58 : 0.37,
    textureScale: 1 + variance * 0.45,
    splatterDensity: 0.48 + variance * 0.35,
    marbleFlow: 0.44 + variance * 0.31,
    smokeDensity: 0.5 + variance * 0.24,
    alpha:
      recipe === "frosted-glass"
        ? 0.78
        : recipe === "liquid-filled"
          ? 0.88
          : recipe === "dichroic-crystal"
            ? 0.86
            : clear
              ? 0.66 + variance * 0.12
              : smoke
                ? 0.77
                : 1,
  };
}

function pressingCssVars(
  colors: VinylPressing["colors"],
  recipe: VinylPressingRecipe,
  material: VinylShaderMaterial,
  hash: number,
): Record<string, string> {
  const { primary, secondary, accent, deep, highlight, edge } = colors;
  const angle = Math.round(seededUnit(hash ^ 0x7f4a7c15) * 360);
  const x = 41 + Math.round(seededUnit(hash ^ 0x51ed270b) * 18);
  const y = 43 + Math.round(seededUnit(hash ^ 0x27d4eb2d) * 14);
  const cssVars: Record<string, string> = {
    "--pressing-primary": primary.hex,
    "--pressing-secondary": secondary.hex,
    "--pressing-accent": accent.hex,
    "--pressing-deep": deep.hex,
    "--pressing-highlight": highlight.hex,
    "--pressing-edge": edge.hex,
    "--pressing-shadow": mixColors(edge, colorFromRgb(0, 0, 0), 0.35).hex,
    "--pressing-soft": mixColors(primary, highlight, 0.32).hex,
    "--pressing-pearl": mixColors(highlight, colorFromRgb(247, 244, 233), 0.54).hex,
    "--pressing-groove": edge.hex,
    "--pressing-groove-bright": highlight.hex,
    "--pressing-label-bg": mixColors(primary, secondary, 0.26).hex,
    "--pressing-seed-angle": `${angle}deg`,
    "--pressing-seed-angle-alt": `${(angle + 135) % 360}deg`,
    "--pressing-organic-x": `${x}%`,
    "--pressing-organic-y": `${y}%`,
    "--pressing-fill-opacity": material.alpha.toFixed(3),
    "--pressing-reflection-strength": (0.72 + material.diffraction).toFixed(3),
  };
  if (recipe === "splatter" || recipe === "galaxy") {
    const deposits = pigmentDeposits(hash, recipe === "galaxy");
    cssVars["--pressing-deposits"] = deposits.join(", ");
    cssVars["--pressing-deposits-eco"] = deposits.slice(0, 9).join(", ");
  }
  return cssVars;
}

function pigmentDeposits(hash: number, fine: boolean): string[] {
  const count = fine ? 28 : 25;
  return Array.from({ length: count }, (_, index) => {
    const mixed = hash ^ Math.imul(index + 1, 0x9e3779b9);
    const angle = (index * 2.399963 + seededUnit(mixed) * 0.46) % (Math.PI * 2);
    const radius = 0.43 + seededUnit(mixed ^ 0x94d049bb) * 0.54;
    const x = 50 + Math.cos(angle) * radius * 49;
    const y = 50 + Math.sin(angle) * radius * 49;
    const size = fine
      ? 0.13 + seededUnit(mixed ^ 0x7f4a7c15) * 0.44
      : 0.34 + seededUnit(mixed ^ 0x7f4a7c15) ** 2 * 2.25;
    const stretch = fine ? 1.1 : 1.35 + radius * 0.7;
    const wide = Math.abs(Math.cos(angle)) * (stretch - 1) + 1;
    const tall = Math.abs(Math.sin(angle)) * (stretch - 1) + 1;
    const paint = fine
      ? "var(--pressing-pearl)"
      : index % 3 === 0
        ? "var(--pressing-accent)"
        : "var(--pressing-secondary)";
    return `radial-gradient(ellipse ${(size * wide).toFixed(2)}% ${(size * tall).toFixed(2)}% at ${x.toFixed(2)}% ${y.toFixed(2)}%, ${paint} 52%, transparent 100%)`;
  });
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

export function seededUnit(seed: number): number {
  let mixed = Math.imul(seed ^ (seed >>> 16), 0x21f0aaad);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97);
  return ((mixed ^ (mixed >>> 15)) >>> 0) / 4294967296;
}

export function mixColors(a: RgbColor, b: RgbColor, bWeight: number): RgbColor {
  const weight = clamp(bWeight, 0, 1);
  return colorFromRgb(
    a.r * (1 - weight) + b.r * weight,
    a.g * (1 - weight) + b.g * weight,
    a.b * (1 - weight) + b.b * weight,
  );
}
