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
  rawWeight: number;
}

const BIN_SIZE = 0.048;
const MERGE_DISTANCE_SQUARED = 0.062 ** 2;
const MIN_SWATCH_COVERAGE = 0.008;
const MIN_CHROMA = 0.045;
const MAX_CLUSTERS = 28;
const DEG = 180 / Math.PI;

/**
 * Perceptual Oklab palette extractor with:
 * - Uniform black/white border & letterbox cropping
 * - Gentle center-vignette weighting (reduces corner badge/text bias)
 * - Chai & Ngan YCbCr skin-tone attenuation (prevents flesh-beige wash on portraits)
 * - 30-degree circular excited-hue neighborhood scoring (Material Color Utilities style)
 * - Dual-role sqrt(proportion) + chroma scoring with >=35deg hue separation
 */
export function extractPaletteFromPixels(
  pixels: Uint8ClampedArray,
  explicitWidth?: number,
  explicitHeight?: number,
): ArtworkPalette | null {
  const totalPixels = Math.floor(pixels.length / 4);
  if (totalPixels === 0) return null;

  const inferredSide = Math.round(Math.sqrt(totalPixels));
  const hasGrid =
    (explicitWidth && explicitHeight && explicitWidth * explicitHeight === totalPixels) ||
    (inferredSide >= 16 && inferredSide * inferredSide === totalPixels);
  const width = explicitWidth && explicitHeight ? explicitWidth : inferredSide;
  const height = explicitWidth && explicitHeight ? explicitHeight : inferredSide;

  const bounds = hasGrid
    ? detectContentBounds(pixels, width, height)
    : { x0: 0, y0: 0, x1: totalPixels, y1: 1 };

  const histogram = new Map<number, ColorCluster>();
  const lightness = new Float64Array(64);
  const hueHistogram = new Float64Array(360);
  const average: ColorCluster = { l: 0, a: 0, b: 0, weight: 0, rawWeight: 0 };
  const pixelColors = new Map<number, Oklab>();
  let chromaWeight = 0;

  const cx = hasGrid ? (bounds.x0 + bounds.x1 - 1) * 0.5 : 0;
  const cy = hasGrid ? (bounds.y0 + bounds.y1 - 1) * 0.5 : 0;
  const invRx = hasGrid ? 2 / Math.max(1, bounds.x1 - bounds.x0) : 1;
  const invRy = hasGrid ? 2 / Math.max(1, bounds.y1 - bounds.y0) : 1;

  for (let y = bounds.y0; y < bounds.y1; y += 1) {
    const dy = hasGrid ? (y - cy) * invRy : 0;
    const rowOffset = hasGrid ? y * width : 0;
    for (let x = bounds.x0; x < bounds.x1; x += 1) {
      const index = (rowOffset + x) * 4;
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

      const dx = hasGrid ? (x - cx) * invRx : 0;
      const radialWeight = hasGrid ? 0.62 + 0.38 * Math.exp(-1.8 * (dx * dx + dy * dy)) : 1;
      const baseWeight = alpha * radialWeight;

      const cSq = color.a * color.a + color.b * color.b;
      const isChromatic = cSq >= MIN_CHROMA * MIN_CHROMA;
      const skinFactor =
        hasGrid && cSq < 0.12 * 0.12 && isSkinTone(r, g, b) ? 0.38 : 1;
      const swatchWeight = baseWeight * skinFactor;

      const key =
        (Math.floor(color.l / BIN_SIZE) << 10) |
        (Math.floor((color.a + 0.4) / BIN_SIZE) << 5) |
        Math.floor((color.b + 0.4) / BIN_SIZE);
      let bin = histogram.get(key);
      if (!bin) {
        bin = { l: 0, a: 0, b: 0, weight: 0, rawWeight: 0 };
        histogram.set(key, bin);
      }

      addWeightedColor(bin, color, swatchWeight, baseWeight);
      addWeightedColor(average, color, baseWeight, baseWeight);
      lightness[Math.min(63, Math.floor(color.l * 64))] += baseWeight;
      if (isChromatic) {
        chromaWeight += baseWeight;
        const hueDeg = hueDegrees(color);
        hueHistogram[hueDeg] += swatchWeight;
      }
    }
  }

  if (!average.weight) return null;

  const mergedAll = mergeBins(histogram);
  const totalSwatchWeight = mergedAll.reduce((sum, item) => sum + item.weight, 0) || average.weight;
  const totalHueWeight = hueHistogram.reduce((sum, val) => sum + val, 0);

  const swatches = mergedAll.filter((color, index) => (
    index === 0 || color.rawWeight >= average.rawWeight * MIN_SWATCH_COVERAGE
  ));
  const chromaCoverage = chromaWeight / average.weight;

  // Compute 30-degree circular excited-hue proportion for each chromatic cluster
  const excitedFor = (color: ColorCluster): number => {
    if (totalHueWeight <= 0 || chroma(color) < MIN_CHROMA) return 0;
    const h = hueDegrees(color);
    let sum = 0;
    for (let offset = -15; offset <= 15; offset += 1) {
      sum += hueHistogram[(h + offset + 360) % 360];
    }
    return sum / totalHueWeight;
  };

  // Truly neutral/monochrome covers should stay grounded in their dominant tone
  const primary =
    bestSwatch(swatches, (color) => {
      const prop = color.weight / totalSwatchWeight;
      if (chromaCoverage < 0.1) {
        return prop;
      }
      const c = chroma(color);
      const excited = excitedFor(color);
      const tonePenalty = color.l < 0.16 || color.l > 0.9 ? 0.72 : 1;
      const chromaBoost = c < MIN_CHROMA ? 0.55 : 0.75 + Math.min(c, 0.28) * 3.8;
      return Math.sqrt(prop) * chromaBoost * (0.45 + 0.55 * Math.sqrt(Math.max(excited, prop))) * tonePenalty;
    }) ?? center(average);

  const pickSecondary = (minHueGapDeg: number): Oklab | undefined =>
    bestSwatch(swatches, (color) => {
      const distSq = perceptualDistanceSquared(color, primary);
      if (distSq <= 0.085 ** 2) return 0;
      if (
        minHueGapDeg > 0 &&
        chroma(primary) >= MIN_CHROMA &&
        chroma(color) >= MIN_CHROMA &&
        hueDistanceDeg(color, primary) < minHueGapDeg
      ) {
        return 0;
      }
      const prop = color.weight / totalSwatchWeight;
      const c = chroma(color);
      return Math.sqrt(prop) * (0.85 + Math.min(c, 0.28) * 2.6) * Math.min(2.1, 0.65 + distSq * 8);
    });

  const secondary = pickSecondary(35) ?? pickSecondary(20) ?? pickSecondary(0) ?? primary;

  const pickAccent = (minHueGapDeg: number): Oklab | undefined =>
    bestSwatch(swatches, (color) => {
      const distSq = Math.min(
        perceptualDistanceSquared(color, primary),
        perceptualDistanceSquared(color, secondary),
      );
      if (distSq <= 0.085 ** 2) return 0;
      if (minHueGapDeg > 0 && chroma(color) >= MIN_CHROMA) {
        if (chroma(primary) >= MIN_CHROMA && hueDistanceDeg(color, primary) < minHueGapDeg) return 0;
        if (chroma(secondary) >= MIN_CHROMA && hueDistanceDeg(color, secondary) < minHueGapDeg) return 0;
      }
      const prop = color.weight / totalSwatchWeight;
      const c = chroma(color);
      const tonePenalty = color.l < 0.18 || color.l > 0.92 ? 0.75 : 1;
      return Math.sqrt(prop) * (0.8 + Math.min(c, 0.3) * 4.2) * (0.55 + distSq * 7) * tonePenalty;
    });

  const accent = pickAccent(35) ?? pickAccent(20) ?? pickAccent(0) ?? secondary;

  return {
    primary: oklabToRgb(primary),
    secondary: oklabToRgb(secondary),
    accent: oklabToRgb(accent),
    average: oklabToRgb(center(average)),
    characteristics: {
      lightness: average.l / average.weight,
      contrast:
        lightnessPercentile(lightness, average.weight * 0.9) -
        lightnessPercentile(lightness, average.weight * 0.1),
      chromaCoverage,
      hueFamilies: countHueFamilies(swatches.filter((s) => s.rawWeight >= average.rawWeight * 0.025)),
    },
  };
}

/** Detect uniform black/white letterboxing or photo borders on square/rectangular art. */
function detectContentBounds(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): { x0: number; y0: number; x1: number; y1: number } {
  const strip = Math.max(2, Math.floor(Math.min(width, height) * 0.06));
  const inset = Math.max(3, Math.floor(Math.min(width, height) * 0.08));

  const isUniformBorder = (x0: number, y0: number, x1: number, y1: number): boolean => {
    let count = 0;
    let sumL = 0;
    let sumL2 = 0;
    let sumSat = 0;
    for (let y = y0; y < y1; y += 1) {
      const row = y * width;
      for (let x = x0; x < x1; x += 1) {
        const idx = (row + x) * 4;
        if (pixels[idx + 3] < 32) continue;
        const r = pixels[idx] / 255;
        const g = pixels[idx + 1] / 255;
        const b = pixels[idx + 2] / 255;
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        sumL += lum;
        sumL2 += lum * lum;
        sumSat += sat;
        count += 1;
      }
    }
    if (count === 0) return false;
    const meanL = sumL / count;
    const variance = Math.max(0, sumL2 / count - meanL * meanL);
    const meanSat = sumSat / count;
    const isExtremeNeutral = (meanL < 0.08 || meanL > 0.92) && meanSat < 0.06;
    return isExtremeNeutral && variance < 0.0025;
  };

  let x0 = 0;
  let y0 = 0;
  let x1 = width;
  let y1 = height;

  if (isUniformBorder(0, 0, width, strip)) y0 = inset;
  if (isUniformBorder(0, height - strip, width, height)) y1 = height - inset;
  if (isUniformBorder(0, 0, strip, height)) x0 = inset;
  if (isUniformBorder(width - strip, 0, width, height)) x1 = width - inset;

  if (x1 - x0 < width * 0.5 || y1 - y0 < height * 0.5) {
    return { x0: 0, y0: 0, x1: width, y1: height };
  }
  return { x0, y0, x1, y1 };
}

/** Chai & Ngan YCbCr + RGB skin-tone detector to avoid fleshy beige washes on portraits. */
function isSkinTone(r: number, g: number, b: number): boolean {
  if (!(r > 95 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 15)) {
    return false;
  }
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC - minC <= 15) return false;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173;
}

function hueDegrees(color: Oklab): number {
  const deg = Math.round(Math.atan2(color.b, color.a) * DEG);
  return ((deg % 360) + 360) % 360;
}

function hueDistanceDeg(a: Oklab, b: Oklab): number {
  const diff = Math.abs(hueDegrees(a) - hueDegrees(b));
  return diff > 180 ? 360 - diff : diff;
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

function addWeightedColor(
  target: ColorCluster,
  color: Oklab,
  weight: number,
  rawWeight: number,
): void {
  target.l += color.l * weight;
  target.a += color.a * weight;
  target.b += color.b * weight;
  target.weight += weight;
  target.rawWeight += rawWeight;
}

function center(cluster: ColorCluster): ColorCluster {
  const { l, a, b, weight, rawWeight } = cluster;
  return { l: l / weight, a: a / weight, b: b / weight, weight, rawWeight };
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

    if (closest) addWeightedColor(closest, sample, bin.weight, bin.rawWeight);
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
