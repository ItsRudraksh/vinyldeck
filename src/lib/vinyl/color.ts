export interface RgbColor {
  r: number;
  g: number;
  b: number;
  hex: string;
}

export interface Oklab {
  l: number;
  a: number;
  b: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function colorFromRgb(r: number, g: number, b: number): RgbColor {
  const channels = [r, g, b].map((value) => Math.round(clamp(value, 0, 255)));
  const [red, green, blue] = channels;
  return {
    r: red,
    g: green,
    b: blue,
    hex: `#${channels.map((value) => value.toString(16).padStart(2, "0")).join("")}`,
  };
}

const LINEAR_CHANNELS = Array.from({ length: 256 }, (_, index) => {
  const value = index / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
});

// Björn Ottosson's linear sRGB ↔ Oklab matrices.
export function rgbToOklab(red: number, green: number, blue: number): Oklab {
  const r = LINEAR_CHANNELS[red];
  const g = LINEAR_CHANNELS[green];
  const b = LINEAR_CHANNELS[blue];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function linearRgb(lab: Oklab, chromaScale: number): [number, number, number] {
  const { l } = lab;
  const a = lab.a * chromaScale;
  const b = lab.b * chromaScale;
  const ll = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const ss = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * ll - 3.3077115913 * mm + 0.2309699292 * ss,
    -1.2684380046 * ll + 2.6097574011 * mm - 0.3413193965 * ss,
    -0.0041960863 * ll - 0.7034186147 * mm + 1.707614701 * ss,
  ];
}

function inGamut(channels: number[]): boolean {
  return channels.every((value) => value >= -0.000001 && value <= 1.000001);
}

export function oklabToRgb(lab: Oklab): RgbColor {
  lab = { ...lab, l: clamp(lab.l, 0, 1) };
  let channels = linearRgb(lab, 1);
  if (!inGamut(channels)) {
    // Reduce chroma at fixed hue/lightness for colours outside sRGB.
    let low = 0;
    let high = 1;
    for (let step = 0; step < 11; step += 1) {
      const scale = (low + high) / 2;
      if (inGamut(linearRgb(lab, scale))) low = scale;
      else high = scale;
    }
    channels = linearRgb(lab, low);
  }
  const [r, g, b] = channels.map((value) => {
    const srgb = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
    return 255 * srgb;
  });
  return colorFromRgb(r, g, b);
}

export function toOklab(color: RgbColor): Oklab {
  return rgbToOklab(color.r, color.g, color.b);
}

export function chroma(color: Oklab): number {
  return Math.hypot(color.a, color.b);
}

export function perceptualDistanceSquared(a: Oklab, b: Oklab): number {
  return (a.l - b.l) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2;
}
