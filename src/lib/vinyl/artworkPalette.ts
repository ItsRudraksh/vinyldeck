import {
  chroma,
  clamp,
  oklabToRgb,
  perceptualDistanceSquared,
  rgbToOklab,
  toOklab,
} from "./color";
import type { Oklab, RgbColor } from "./color";

export interface ArtworkPalette {
  primary: RgbColor;
  secondary: RgbColor;
  accent: RgbColor;
  average: RgbColor;
  characteristics: {
    lightness: number;
    contrast: number;
    chromaCoverage: number;
    hueFamilies: number;
  };
}

interface ColorCluster extends Oklab {
  weight: number;
}

const BIN_SIZE = 0.05;
const MERGE_DISTANCE_SQUARED = 0.065 ** 2;
const MIN_SWATCH_COVERAGE = 0.025;
const MIN_CHROMA = 0.045;
const MAX_CLUSTERS = 24;

/** Quantize thumbnail pixels once, then score distinct Oklab groups by coverage. */
export function extractPaletteFromPixels(pixels: Uint8ClampedArray): ArtworkPalette | null {
  const histogram = new Map<number, ColorCluster>();
  const lightness = new Float64Array(64);
  const average: ColorCluster = { l: 0, a: 0, b: 0, weight: 0 };
  const pixelColors = new Map<number, Oklab>();
  let chromaWeight = 0;

  for (let index = 0; index + 3 < pixels.length; index += 4) {
    const alpha = pixels[index + 3] / 255;
    if (alpha < 0.12) continue;

    const r = pixels[index];
    const g = pixels[index + 1];
    const b = pixels[index + 2];
    const packed = (r << 16) | (g << 8) | b;
    let color = pixelColors.get(packed);
    if (!color) {
      color = rgbToOklab(r, g, b);
      pixelColors.set(packed, color);
    }

    const key = (Math.floor(color.l / BIN_SIZE) << 10)
      | (Math.floor((color.a + 0.4) / BIN_SIZE) << 5)
      | Math.floor((color.b + 0.4) / BIN_SIZE);
    let bin = histogram.get(key);
    if (!bin) {
      bin = { l: 0, a: 0, b: 0, weight: 0 };
      histogram.set(key, bin);
    }

    addWeightedColor(bin, color, alpha);
    addWeightedColor(average, color, alpha);
    lightness[Math.min(63, Math.floor(color.l * 64))] += alpha;
    if (color.a ** 2 + color.b ** 2 >= MIN_CHROMA ** 2) chromaWeight += alpha;
  }

  if (!average.weight) return null;

  const swatches = mergeBins(histogram).filter((color, index) => (
    index === 0 || color.weight >= average.weight * MIN_SWATCH_COVERAGE
  ));
  const chromaCoverage = chromaWeight / average.weight;

  // A little colour in typography should not displace a neutral cover.
  const primary = bestSwatch(swatches, (color) => (
    color.weight * (1 + Math.min(chroma(color), 0.2) * 2 * chromaCoverage)
  )) ?? center(average);
  const secondary = bestSwatch(swatches, (color) => {
    const distance = perceptualDistanceSquared(color, primary);
    return distance > 0.085 ** 2 ? color.weight * Math.min(2, 0.7 + distance * 9) : 0;
  }) ?? primary;
  const accent = bestSwatch(swatches, (color) => {
    const distance = Math.min(
      perceptualDistanceSquared(color, primary),
      perceptualDistanceSquared(color, secondary),
    );
    return distance > 0.085 ** 2 ? color.weight * (1 + chroma(color) * 2) * (0.5 + distance * 7) : 0;
  }) ?? secondary;

  return {
    primary: oklabToRgb(primary),
    secondary: oklabToRgb(secondary),
    accent: oklabToRgb(accent),
    average: oklabToRgb(center(average)),
    characteristics: {
      lightness: average.l / average.weight,
      contrast: lightnessPercentile(lightness, average.weight * 0.9)
        - lightnessPercentile(lightness, average.weight * 0.1),
      chromaCoverage,
      hueFamilies: countHueFamilies(swatches),
    },
  };
}

/** A neutral wax palette doubles as the deterministic fallback for missing art. */
export function createFallbackPalette(): ArtworkPalette {
  const primary = oklabToRgb({ l: 0.34, a: 0, b: 0 });
  const secondary = oklabToRgb({ l: 0.66, a: 0, b: 0 });
  return {
    primary,
    secondary,
    accent: secondary,
    average: primary,
    characteristics: { lightness: 0.34, contrast: 0.32, chromaCoverage: 0, hueFamilies: 0 },
  };
}

export function buildPalette(
  primary: RgbColor,
  secondary: RgbColor,
  accent: RgbColor,
  average: RgbColor,
): ArtworkPalette {
  const swatches = [primary, secondary, accent].map((color) => toOklab(color));
  const tones = swatches.map((color) => color.l);
  return {
    primary,
    secondary,
    accent,
    average,
    characteristics: {
      lightness: toOklab(average).l,
      contrast: Math.max(...tones) - Math.min(...tones),
      chromaCoverage: swatches.filter((color) => chroma(color) >= MIN_CHROMA).length / 3,
      hueFamilies: countHueFamilies(swatches),
    },
  };
}

function addWeightedColor(target: ColorCluster, color: Oklab, weight: number): void {
  target.l += color.l * weight;
  target.a += color.a * weight;
  target.b += color.b * weight;
  target.weight += weight;
}

function center(cluster: ColorCluster): ColorCluster {
  const { l, a, b, weight } = cluster;
  return { l: l / weight, a: a / weight, b: b / weight, weight };
}

function mergeBins(histogram: Map<number, ColorCluster>): ColorCluster[] {
  const merged: ColorCluster[] = [];
  const bins = [...histogram.entries()].sort(([keyA, a], [keyB, b]) => b.weight - a.weight || keyA - keyB);

  for (const [, bin] of bins) {
    const sample = center(bin);
    let closest: ColorCluster | undefined;
    let bestDistance = MERGE_DISTANCE_SQUARED;
    for (const cluster of merged) {
      const distance = perceptualDistanceSquared(sample, center(cluster));
      if (distance < bestDistance) {
        closest = cluster;
        bestDistance = distance;
      }
    }

    if (closest) addWeightedColor(closest, sample, bin.weight);
    else if (merged.length < MAX_CLUSTERS) merged.push(bin);
  }

  return merged.map(center).sort((a, b) => b.weight - a.weight);
}

function bestSwatch(swatches: ColorCluster[], score: (color: ColorCluster) => number): Oklab | undefined {
  let best: Oklab | undefined;
  let highScore = 0;
  for (const color of swatches) {
    const value = score(color);
    if (value > highScore) {
      best = color;
      highScore = value;
    }
  }
  return best;
}

function countHueFamilies(colors: Oklab[]): number {
  const directions: number[] = [];
  for (const color of colors) {
    if (chroma(color) < MIN_CHROMA) continue;
    const direction = Math.atan2(color.b, color.a);
    if (directions.every((hue) => Math.cos(direction - hue) < 0.79)) directions.push(direction);
  }
  return directions.length;
}

function lightnessPercentile(counts: Float64Array, target: number): number {
  let sum = 0;
  for (const [index, count] of counts.entries()) {
    sum += count;
    if (sum >= target) return clamp((index + 0.5) / 64, 0, 1);
  }
  return 1;
}
