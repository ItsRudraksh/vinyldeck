// src/lib/pressingCard.ts
// Pure Canvas2D generator for a 1080x1080 Swiss-grid collector record sleeve
// card, plus click-time DOM token reader and local PNG clipboard export.

export const PRESSING_CARD_SIZE = 1080;

export interface PressingCardPigments {
  primary: string;
  secondary: string;
  accent: string;
  deep: string;
  highlight: string;
  edge: string;
  pearl: string;
  labelBg: string;
  seedAngleDeg?: number;
  organicX?: number;
  organicY?: number;
  fillOpacity?: number;
}

export interface PressingCardSpec {
  track: string;
  artist: string;
  pressingName: string;
  pressingRecipe?: string;
  pressingType?: string;
  seed?: string;
  pigments: PressingCardPigments;
  theme?: "noir" | "glass";
}

export interface PressingCardRenderOptions {
  size?: number;
}

export interface PressingCardCopyResult {
  ok: boolean;
  message: string;
}

type RecipeKind =
  | "pinwheel"
  | "split"
  | "marble"
  | "splatter"
  | "galaxy"
  | "core"
  | "smoke"
  | "clear"
  | "black"
  | "solid";

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const DEFAULT_PIGMENTS: PressingCardPigments = {
  primary: "#1a1a1d",
  secondary: "#d8d4cb",
  accent: "#9e2a2b",
  deep: "#0b0b0d",
  highlight: "#4b4b52",
  edge: "#111114",
  pearl: "#f4f1ea",
  labelBg: "#252529",
  seedAngleDeg: 38,
  organicX: 0.48,
  organicY: 0.5,
  fillOpacity: 1,
};

const DISPLAY_FONT_STACK =
  '"Hanken Grotesk", "Sora", "Manrope", "Inter", "Segoe UI", system-ui, sans-serif';
const BODY_FONT_STACK =
  '"Geist", "Inter", "Segoe UI", system-ui, sans-serif';
const MONO_FONT_STACK =
  '"JetBrains Mono", "Cascadia Mono", "Consolas", monospace';

export function hashPressingSeed(value: string): number {
  const normalized =
    value.trim().normalize("NFC").toLowerCase() || "vinyldeck:pressing-card";
  let hash = 2166136261;
  for (let index = 0; index < normalized.length; index += 1) {
    hash = Math.imul(hash ^ normalized.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatCatalogCode(hash: number): string {
  const code = ((hash >>> 12) ^ (hash & 0xffff)) & 0xffff;
  return `VD-${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

export function normalizeCardText(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().normalize("NFC");
}

export function splitGraphemes(text: string): string[] {
  if (!text) return [];
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const SegmenterCtor = (
      Intl as unknown as {
        Segmenter?: new (
          locale?: string,
          options?: { granularity: "grapheme" },
        ) => { segment(input: string): Iterable<{ segment: string }> };
      }
    ).Segmenter;
    if (SegmenterCtor) {
      const segmenter = new SegmenterCtor(undefined, { granularity: "grapheme" });
      return Array.from(segmenter.segment(text), (part) => part.segment);
    }
  }
  return Array.from(text);
}

export function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  const clean = normalizeCardText(text);
  if (!clean || maxWidth <= 0) return "";
  if (ctx.measureText(clean).width <= maxWidth) return clean;

  const ellipsis = "…";
  if (ctx.measureText(ellipsis).width > maxWidth) return "";

  const graphemes = splitGraphemes(clean);
  let low = 0;
  let high = graphemes.length;

  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = `${graphemes.slice(0, mid).join("").trimEnd()}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxWidth) low = mid;
    else high = mid - 1;
  }

  return `${graphemes.slice(0, low).join("").trimEnd()}${ellipsis}`;
}

export function wrapLinesToFit(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): { lines: string[]; truncated: boolean } {
  const clean = normalizeCardText(text);
  if (!clean || maxLines <= 0 || maxWidth <= 0) {
    return { lines: [], truncated: false };
  }

  const tokens = clean.split(" ");
  const lines: string[] = [];
  let currentLine = "";

  const pushWrappedToken = (token: string) => {
    const graphemes = splitGraphemes(token);
    let chunk = "";
    for (const grapheme of graphemes) {
      const next = `${chunk}${grapheme}`;
      if (chunk && ctx.measureText(next).width > maxWidth) {
        lines.push(chunk);
        chunk = grapheme;
      } else {
        chunk = next;
      }
    }
    if (chunk) currentLine = chunk;
  };

  for (const token of tokens) {
    if (!token) continue;
    const candidate = currentLine ? `${currentLine} ${token}` : token;
    if (ctx.measureText(candidate).width <= maxWidth) {
      currentLine = candidate;
      continue;
    }

    if (currentLine) {
      lines.push(currentLine);
      currentLine = "";
    }

    if (ctx.measureText(token).width <= maxWidth) {
      currentLine = token;
    } else {
      pushWrappedToken(token);
    }
  }

  if (currentLine) lines.push(currentLine);

  if (lines.length <= maxLines) {
    return { lines, truncated: false };
  }

  const head = lines.slice(0, maxLines - 1);
  const tailRaw = lines.slice(maxLines - 1).join(" ");
  const tail = truncateToWidth(ctx, tailRaw, maxWidth);
  return { lines: [...head, tail], truncated: true };
}

function fitTrackTitle(
  ctx: CanvasRenderingContext2D,
  rawTitle: string,
  maxWidth: number,
): { fontSize: number; lineHeight: number; lines: string[] } {
  const title = normalizeCardText(rawTitle) || "Untitled Track";
  const sizes = [54, 46, 38];

  for (const fontSize of sizes) {
    ctx.font = `700 ${fontSize}px ${DISPLAY_FONT_STACK}`;
    const wrapped = wrapLinesToFit(ctx, title, maxWidth, 2);
    if (!wrapped.truncated) {
      return {
        fontSize,
        lineHeight: Math.round(fontSize * 1.12),
        lines: wrapped.lines,
      };
    }
  }

  const fallbackSize = sizes[sizes.length - 1];
  ctx.font = `700 ${fallbackSize}px ${DISPLAY_FONT_STACK}`;
  const wrapped = wrapLinesToFit(ctx, title, maxWidth, 2);
  return {
    fontSize: fallbackSize,
    lineHeight: Math.round(fallbackSize * 1.12),
    lines: wrapped.lines,
  };
}

function parseColorRgb(color: string): Rgb | null {
  const value = color.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value);
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
      };
    }
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  }

  const rgbMatch = /^rgba?\(\s*([0-9.]+)[,\s]+([0-9.]+)[,\s]+([0-9.]+)/i.exec(value);
  if (rgbMatch) {
    return {
      r: Math.min(255, Math.max(0, Math.round(Number(rgbMatch[1])))),
      g: Math.min(255, Math.max(0, Math.round(Number(rgbMatch[2])))),
      b: Math.min(255, Math.max(0, Math.round(Number(rgbMatch[3])))),
    };
  }

  return null;
}

function toRgba(color: string, alpha: number, fallbackHex = "#ffffff"): string {
  const clamped = Math.min(1, Math.max(0, alpha));
  const rgb = parseColorRgb(color) ?? parseColorRgb(fallbackHex) ?? { r: 255, g: 255, b: 255 };
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clamped.toFixed(3)})`;
}

function mixRgb(a: Rgb, b: Rgb, weightB: number): string {
  const w = Math.min(1, Math.max(0, weightB));
  const r = Math.round(a.r * (1 - w) + b.r * w);
  const g = Math.round(a.g * (1 - w) + b.g * w);
  const bl = Math.round(a.b * (1 - w) + b.b * w);
  return `rgb(${r}, ${g}, ${bl})`;
}

function relativeLuminance(rgb: Rgb): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

function colorDistance(a: Rgb, b: Rgb): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function pickLabelColor(pigments: PressingCardPigments, kind: RecipeKind): string {
  const primaryRgb = parseColorRgb(pigments.primary) ?? { r: 24, g: 24, b: 27 };
  if (kind === "black") {
    return pigments.pearl || "#f1ede4";
  }

  const candidates = [
    pigments.accent,
    pigments.secondary,
    pigments.pearl,
    pigments.highlight,
    pigments.labelBg,
  ];

  let best = candidates[0] || "#f1ede4";
  let bestScore = -1;
  for (const candidate of candidates) {
    const rgb = parseColorRgb(candidate);
    if (!rgb) continue;
    const dist = colorDistance(primaryRgb, rgb);
    const lumDiff = Math.abs(relativeLuminance(primaryRgb) - relativeLuminance(rgb));
    const score = dist + lumDiff * 180;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return bestScore > 65 ? best : relativeLuminance(primaryRgb) < 0.35 ? "#f1ede4" : "#16161a";
}

function pickContrastingInk(bgColor: string, darkInk: string, lightInk: string): string {
  const rgb = parseColorRgb(bgColor);
  if (!rgb) return lightInk;
  return relativeLuminance(rgb) > 0.38 ? darkInk : lightInk;
}

function resolveRecipeKind(spec: PressingCardSpec): RecipeKind {
  const token = `${spec.pressingRecipe ?? ""} ${spec.pressingType ?? ""} ${spec.pressingName}`
    .toLowerCase();

  if (token.includes("pinwheel")) return "pinwheel";
  if (token.includes("merge") || token.includes("split") || token.includes("dual-tone")) {
    return "split";
  }
  if (token.includes("marble")) return "marble";
  if (token.includes("splatter")) return "splatter";
  if (token.includes("galaxy")) return "galaxy";
  if (token.includes("color-in-color") || token.includes("core")) return "core";
  if (token.includes("smoke")) return "smoke";
  if (token.includes("clear") || token.includes("translucent")) return "clear";
  if (token.includes("black")) return "black";
  return "solid";
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, value: string): void {
  const target = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in target) {
    target.letterSpacing = value;
  }
}

function sanitizePigments(input: Partial<PressingCardPigments> | undefined): PressingCardPigments {
  const pick = (value: string | undefined, fallback: string) =>
    value && value.trim() ? value.trim() : fallback;
  return {
    primary: pick(input?.primary, DEFAULT_PIGMENTS.primary),
    secondary: pick(input?.secondary, DEFAULT_PIGMENTS.secondary),
    accent: pick(input?.accent, DEFAULT_PIGMENTS.accent),
    deep: pick(input?.deep, DEFAULT_PIGMENTS.deep),
    highlight: pick(input?.highlight, DEFAULT_PIGMENTS.highlight),
    edge: pick(input?.edge, DEFAULT_PIGMENTS.edge),
    pearl: pick(input?.pearl, DEFAULT_PIGMENTS.pearl),
    labelBg: pick(input?.labelBg, DEFAULT_PIGMENTS.labelBg),
    seedAngleDeg: Number.isFinite(input?.seedAngleDeg) ? input?.seedAngleDeg : 38,
    organicX: Number.isFinite(input?.organicX) ? input?.organicX : 0.48,
    organicY: Number.isFinite(input?.organicY) ? input?.organicY : 0.5,
    fillOpacity: Number.isFinite(input?.fillOpacity) ? input?.fillOpacity : 1,
  };
}

function drawSleeveBackdrop(
  ctx: CanvasRenderingContext2D,
  size: number,
  pigments: PressingCardPigments,
  isDarkTheme: boolean,
  rng: () => number,
): void {
  const bg = ctx.createLinearGradient(0, 0, size, size);
  if (isDarkTheme) {
    bg.addColorStop(0, "#0b0b0d");
    bg.addColorStop(0.52, "#101013");
    bg.addColorStop(1, "#08080a");
  } else {
    bg.addColorStop(0, "#f5f1e8");
    bg.addColorStop(0.55, "#ede7db");
    bg.addColorStop(1, "#e5ded0");
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Restrained radial pigment wash behind the turntable stage
  const wash = ctx.createRadialGradient(540, 420, 40, 540, 434, 520);
  wash.addColorStop(0, toRgba(pigments.primary, isDarkTheme ? 0.22 : 0.14));
  wash.addColorStop(0.55, toRgba(pigments.accent, isDarkTheme ? 0.09 : 0.06));
  wash.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, size, size);

  // Subtle deterministic paper grain flecks
  ctx.save();
  for (let index = 0; index < 750; index += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const alpha = (0.014 + rng() * 0.022).toFixed(3);
    ctx.fillStyle = isDarkTheme
      ? `rgba(255, 255, 255, ${alpha})`
      : `rgba(20, 18, 16, ${alpha})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  ctx.restore();
}

function drawSwissPosterGuides(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  pigments: PressingCardPigments,
  isDarkTheme: boolean,
  rng: () => number,
): void {
  const ruleColor = isDarkTheme
    ? "rgba(242, 239, 233, 0.14)"
    : "rgba(20, 21, 24, 0.14)";

  // Subtle Swiss sleeve geometric accent offset behind the disc
  ctx.save();
  const accentOffsetX = (rng() > 0.5 ? 1 : -1) * 44;
  const accentOffsetY = -14;
  ctx.beginPath();
  ctx.arc(cx + accentOffsetX, cy + accentOffsetY, r * 0.84, 0, Math.PI * 2);
  ctx.strokeStyle = toRgba(pigments.accent, isDarkTheme ? 0.26 : 0.22);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Registration ticks flanking the upper disc zone
  ctx.strokeStyle = ruleColor;
  ctx.lineWidth = 1;
  const tickCoords: Array<[number, number, number, number]> = [
    [72, 164, 88, 164],
    [72, 164, 72, 180],
    [1008, 164, 992, 164],
    [1008, 164, 1008, 180],
    [72, 704, 88, 704],
    [72, 704, 72, 688],
    [1008, 704, 992, 704],
    [1008, 704, 1008, 688],
  ];
  for (const [x1, y1, x2, y2] of tickCoords) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPressingPattern(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  kind: RecipeKind,
  pigments: PressingCardPigments,
  rng: () => number,
): void {
  const angleRad = ((pigments.seedAngleDeg ?? 38) * Math.PI) / 180;
  const primaryRgb = parseColorRgb(pigments.primary) ?? { r: 28, g: 28, b: 32 };
  const secondaryRgb = parseColorRgb(pigments.secondary) ?? { r: 210, g: 204, b: 192 };
  const midBlend = mixRgb(primaryRgb, secondaryRgb, 0.5);
  const ox = cx + ((pigments.organicX ?? 0.48) - 0.5) * r * 0.45;
  const oy = cy + ((pigments.organicY ?? 0.5) - 0.5) * r * 0.45;

  // Base wax fill
  const baseGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  if (kind === "black") {
    baseGrad.addColorStop(0, "#242428");
    baseGrad.addColorStop(0.42, "#111114");
    baseGrad.addColorStop(0.82, "#070709");
    baseGrad.addColorStop(1, "#18181c");
  } else if (kind === "clear" || kind === "smoke" || kind === "core") {
    baseGrad.addColorStop(0, toRgba(pigments.pearl, 0.42));
    baseGrad.addColorStop(0.35, toRgba(pigments.primary, 0.56));
    baseGrad.addColorStop(0.75, toRgba(pigments.primary, 0.42));
    baseGrad.addColorStop(1, toRgba(pigments.deep, 0.72));
  } else if (kind === "galaxy") {
    baseGrad.addColorStop(0, pigments.deep);
    baseGrad.addColorStop(0.55, pigments.edge);
    baseGrad.addColorStop(1, "#100f15");
  } else {
    baseGrad.addColorStop(0, pigments.highlight);
    baseGrad.addColorStop(0.45, pigments.primary);
    baseGrad.addColorStop(1, pigments.deep);
  }
  ctx.fillStyle = baseGrad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  if (kind === "pinwheel") {
    const blades = 8 + Math.floor(rng() * 3) * 2;
    const step = (Math.PI * 2) / blades;
    const palette = [pigments.primary, pigments.secondary, pigments.accent, midBlend];
    for (let i = 0; i < blades; i += 1) {
      const start = angleRad + i * step;
      const end = start + step + 0.02;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.arc(ox, oy, r * 1.4, start, end);
      ctx.closePath();
      ctx.fillStyle = palette[i % palette.length];
      ctx.fill();
    }
    return;
  }

  if (kind === "split") {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad + Math.PI * 0.75);
    const splitGrad = ctx.createLinearGradient(-r, 0, r, 0);
    splitGrad.addColorStop(0, pigments.primary);
    splitGrad.addColorStop(0.47, pigments.primary);
    splitGrad.addColorStop(0.51, mixRgb(primaryRgb, secondaryRgb, 0.65));
    splitGrad.addColorStop(0.55, pigments.secondary);
    splitGrad.addColorStop(1, pigments.accent);
    ctx.fillStyle = splitGrad;
    ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
    ctx.restore();
    return;
  }

  if (kind === "marble") {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    for (let i = 0; i < 9; i += 1) {
      const yOffset = -r * 0.85 + (i / 8) * r * 1.7 + (rng() - 0.5) * 32;
      const thickness = 14 + rng() * 34;
      const amp = 24 + rng() * 44;
      const phase = rng() * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(-r * 1.2, yOffset);
      ctx.bezierCurveTo(
        -r * 0.4,
        yOffset + Math.sin(phase) * amp,
        r * 0.4,
        yOffset - Math.cos(phase) * amp,
        r * 1.2,
        yOffset + (rng() - 0.5) * 40,
      );
      ctx.strokeStyle =
        i % 3 === 0
          ? toRgba(pigments.accent, 0.68)
          : i % 2 === 0
            ? toRgba(pigments.secondary, 0.6)
            : toRgba(pigments.pearl, 0.34);
      ctx.lineWidth = thickness;
      ctx.lineCap = "round";
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (kind === "splatter") {
    const count = 34;
    for (let i = 0; i < count; i += 1) {
      const theta = i * 2.399963 + rng() * 0.45;
      const dist = r * (0.36 + rng() * 0.58);
      const sx = cx + Math.cos(theta) * dist;
      const sy = cy + Math.sin(theta) * dist;
      const major = 7 + rng() ** 1.6 * 26;
      const minor = 3 + rng() * 8;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(theta);
      ctx.beginPath();
      ctx.ellipse(0, 0, major, minor, 0, 0, Math.PI * 2);
      ctx.fillStyle =
        i % 4 === 0
          ? toRgba(pigments.pearl, 0.82)
          : i % 2 === 0
            ? pigments.accent
            : pigments.secondary;
      ctx.fill();
      ctx.restore();
    }
    return;
  }

  if (kind === "galaxy") {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    for (let i = 0; i < 4; i += 1) {
      const gx = (rng() - 0.5) * r * 0.7;
      const gy = (rng() - 0.5) * r * 0.7;
      const nebula = ctx.createRadialGradient(gx, gy, 10, gx, gy, r * 0.78);
      nebula.addColorStop(
        0,
        toRgba(i % 2 === 0 ? pigments.secondary : pigments.accent, 0.48),
      );
      nebula.addColorStop(0.55, toRgba(pigments.primary, 0.28));
      nebula.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = nebula;
      ctx.fillRect(-r, -r, r * 2, r * 2);
    }
    ctx.restore();

    for (let i = 0; i < 64; i += 1) {
      const theta = rng() * Math.PI * 2;
      const dist = r * (0.35 + Math.sqrt(rng()) * 0.62);
      const starX = cx + Math.cos(theta) * dist;
      const starY = cy + Math.sin(theta) * dist;
      const starR = 0.8 + rng() * 2.1;
      ctx.beginPath();
      ctx.arc(starX, starY, starR, 0, Math.PI * 2);
      ctx.fillStyle = toRgba(pigments.pearl, 0.45 + rng() * 0.5);
      ctx.fill();
    }
    return;
  }

  if (kind === "core") {
    const coreGrad = ctx.createRadialGradient(ox, oy, r * 0.14, ox, oy, r * 0.68);
    coreGrad.addColorStop(0, pigments.accent);
    coreGrad.addColorStop(0.62, pigments.secondary);
    coreGrad.addColorStop(0.86, toRgba(pigments.secondary, 0.65));
    coreGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(ox, oy, r * 0.68, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (kind === "smoke") {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    for (let i = 0; i < 7; i += 1) {
      const px = (rng() - 0.5) * r * 0.9;
      const py = (rng() - 0.5) * r * 0.9;
      const smokeGrad = ctx.createRadialGradient(px, py, 8, px, py, r * 0.58);
      smokeGrad.addColorStop(
        0,
        toRgba(i % 2 === 0 ? pigments.edge : pigments.secondary, 0.55),
      );
      smokeGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = smokeGrad;
      ctx.fillRect(-r, -r, r * 2, r * 2);
    }
    ctx.restore();
    return;
  }

  if (kind === "clear") {
    const rimTint = ctx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r);
    rimTint.addColorStop(0, "rgba(0,0,0,0)");
    rimTint.addColorStop(0.76, toRgba(pigments.primary, 0.34));
    rimTint.addColorStop(1, toRgba(pigments.pearl, 0.55));
    ctx.fillStyle = rimTint;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    return;
  }

  // Solid / Classic Black subtle tonal bloom
  const bloom = ctx.createRadialGradient(ox, oy, 10, ox, oy, r * 0.92);
  bloom.addColorStop(0, toRgba(pigments.highlight, kind === "black" ? 0.14 : 0.24));
  bloom.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = bloom;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
}

function drawVinylGroovesAndSheen(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  pigments: PressingCardPigments,
  kind: RecipeKind,
): void {
  const innerGrooveR = 104;
  const outerGrooveR = r - 9;
  const step = 2.6;
  const bandGapA = Math.round(r * 0.56);
  const bandGapB = Math.round(r * 0.77);

  ctx.save();
  for (let radius = innerGrooveR; radius <= outerGrooveR; radius += step) {
    const rounded = Math.round(radius);
    const isBandGap =
      Math.abs(rounded - bandGapA) < 2 ||
      Math.abs(rounded - bandGapB) < 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    if (isBandGap) {
      ctx.strokeStyle = toRgba(pigments.deep, 0.55);
      ctx.lineWidth = 2.2;
    } else {
      const bright = Math.round(radius / step) % 3 === 0;
      ctx.strokeStyle = bright
        ? toRgba(pigments.pearl, kind === "black" ? 0.085 : 0.11)
        : toRgba(pigments.deep, kind === "clear" ? 0.16 : 0.28);
      ctx.lineWidth = 0.85;
    }
    ctx.stroke();
  }

  // Dual opposing anisotropic vinyl sheen wedges
  const sheenAngles = [-0.85, Math.PI - 0.85];
  for (const baseAngle of sheenAngles) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, baseAngle - 0.36, baseAngle + 0.36);
    ctx.closePath();
    const sheenGrad = ctx.createRadialGradient(cx, cy, innerGrooveR, cx, cy, r);
    sheenGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
    sheenGrad.addColorStop(0.35, "rgba(255, 255, 255, 0.11)");
    sheenGrad.addColorStop(0.85, "rgba(255, 255, 255, 0.06)");
    sheenGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = sheenGrad;
    ctx.fill();
  }

  // Sculpted outer wax edge catchlight
  ctx.beginPath();
  ctx.arc(cx, cy, r - 1.5, 0, Math.PI * 2);
  ctx.strokeStyle = toRgba(pigments.pearl, kind === "clear" ? 0.45 : 0.22);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawCollectorLabel(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  labelRadius: number,
  spec: PressingCardSpec,
  kind: RecipeKind,
  pigments: PressingCardPigments,
  catalogCode: string,
): void {
  const labelColor = pickLabelColor(pigments, kind);
  const ink = pickContrastingInk(labelColor, "#121215", "#f4f1ea");
  const mutedInk = toRgba(ink, 0.68);
  const ruleInk = toRgba(ink, 0.28);

  ctx.save();
  // Dead-wax runout ring
  ctx.beginPath();
  ctx.arc(cx, cy, labelRadius + 9, 0, Math.PI * 2);
  ctx.fillStyle = toRgba(pigments.deep, 0.52);
  ctx.fill();

  // Solid center label (no center spindle hole)
  ctx.beginPath();
  ctx.arc(cx, cy, labelRadius, 0, Math.PI * 2);
  ctx.fillStyle = labelColor;
  ctx.fill();

  // Subtle paper vignette inside label
  const labelShade = ctx.createRadialGradient(cx, cy - 18, 8, cx, cy, labelRadius);
  labelShade.addColorStop(0, "rgba(255, 255, 255, 0.14)");
  labelShade.addColorStop(1, "rgba(0, 0, 0, 0.12)");
  ctx.fillStyle = labelShade;
  ctx.fill();

  // Stamped press ring
  ctx.beginPath();
  ctx.arc(cx, cy, labelRadius - 9, 0, Math.PI * 2);
  ctx.strokeStyle = ruleInk;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Clean Swiss horizontal micro-typography inside label (no spindle hole)
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = mutedInk;
  ctx.font = `600 10px ${MONO_FONT_STACK}`;
  setLetterSpacing(ctx, "2.5px");
  ctx.fillText("SIDE A  ·  33⅓", cx, cy - 42);

  ctx.strokeStyle = ruleInk;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 46, cy - 22);
  ctx.lineTo(cx + 46, cy - 22);
  ctx.moveTo(cx - 46, cy + 22);
  ctx.lineTo(cx + 46, cy + 22);
  ctx.stroke();

  ctx.fillStyle = ink;
  ctx.font = `700 13px ${DISPLAY_FONT_STACK}`;
  setLetterSpacing(ctx, "1.6px");
  const labelPressing = truncateToWidth(
    ctx,
    (normalizeCardText(spec.pressingName) || "CLASSIC").toUpperCase(),
    labelRadius * 1.48,
  );
  ctx.fillText(labelPressing, cx, cy);

  ctx.fillStyle = mutedInk;
  ctx.font = `500 10px ${MONO_FONT_STACK}`;
  setLetterSpacing(ctx, "2px");
  ctx.fillText(catalogCode, cx, cy + 40);
  setLetterSpacing(ctx, "0px");
  ctx.restore();
}

function drawRestrainedBrandMark(
  ctx: CanvasRenderingContext2D,
  rightX: number,
  centerY: number,
  inkColor: string,
  mutedColor: string,
): void {
  ctx.save();
  ctx.font = `600 13px ${MONO_FONT_STACK}`;
  setLetterSpacing(ctx, "3px");
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillStyle = inkColor;
  const label = "VINYLDECK";
  const textWidth = ctx.measureText(label).width;
  ctx.fillText(label, rightX, centerY);

  // Tiny geometric disc mark left of wordmark
  const markCx = rightX - textWidth - 16;
  ctx.beginPath();
  ctx.arc(markCx, centerY, 6.5, 0, Math.PI * 2);
  ctx.strokeStyle = mutedColor;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(markCx, centerY, 2.2, 0, Math.PI * 2);
  ctx.fillStyle = inkColor;
  ctx.fill();
  setLetterSpacing(ctx, "0px");
  ctx.restore();
}

export function drawPressingCard(
  ctx: CanvasRenderingContext2D,
  spec: PressingCardSpec,
  options?: PressingCardRenderOptions,
): void {
  const targetSize = options?.size ?? PRESSING_CARD_SIZE;
  const scale = targetSize / PRESSING_CARD_SIZE;
  const pigments = sanitizePigments(spec.pigments);
  const isDarkTheme = spec.theme !== "glass";
  const trackText = normalizeCardText(spec.track) || "Untitled Track";
  const artistText = normalizeCardText(spec.artist) || "Unknown Artist";
  const pressingName = normalizeCardText(spec.pressingName) || "Classic Black";
  const pressingKind = resolveRecipeKind(spec);

  const seedMaterial =
    spec.seed || `${trackText}|${artistText}|${pressingName}|${pressingKind}`;
  const seedHash = hashPressingSeed(seedMaterial);
  const rng = createSeededRng(seedHash);
  const catalogCode = formatCatalogCode(seedHash);

  const inkPrimary = isDarkTheme ? "#f2efe9" : "#141518";
  const inkSecondary = isDarkTheme
    ? "rgba(242, 239, 233, 0.64)"
    : "rgba(20, 21, 24, 0.62)";
  const ruleColor = isDarkTheme
    ? "rgba(242, 239, 233, 0.16)"
    : "rgba(20, 21, 24, 0.16)";

  ctx.save();
  if (scale !== 1) ctx.scale(scale, scale);

  // 1. Archival sleeve backdrop & subtle Swiss registration geometry
  drawSleeveBackdrop(ctx, PRESSING_CARD_SIZE, pigments, isDarkTheme, rng);

  const cx = 540;
  const cy = 434;
  const discR = 270;
  const labelR = 92;
  drawSwissPosterGuides(ctx, cx, cy, discR, pigments, isDarkTheme, rng);

  // 2. Top Header Band (y: 72 .. 128)
  ctx.save();
  ctx.font = `500 13px ${MONO_FONT_STACK}`;
  setLetterSpacing(ctx, "2.4px");
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = inkSecondary;
  ctx.fillText(`EDITION // ${catalogCode}`, 72, 96);
  setLetterSpacing(ctx, "0px");

  drawRestrainedBrandMark(ctx, 1008, 96, inkPrimary, inkSecondary);

  ctx.strokeStyle = ruleColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(72, 128);
  ctx.lineTo(1008, 128);
  ctx.stroke();
  ctx.restore();

  // 3. Hero Grooved Vinyl Disc (y: 164 .. 704)
  ctx.save();
  ctx.shadowColor = isDarkTheme
    ? "rgba(0, 0, 0, 0.68)"
    : "rgba(24, 28, 34, 0.24)";
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 16;
  ctx.beginPath();
  ctx.arc(cx, cy, discR, 0, Math.PI * 2);
  ctx.fillStyle = pigments.deep;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, discR, 0, Math.PI * 2);
  ctx.clip();
  drawPressingPattern(ctx, cx, cy, discR, pressingKind, pigments, rng);
  drawVinylGroovesAndSheen(ctx, cx, cy, discR, pigments, pressingKind);
  ctx.restore();

  drawCollectorLabel(ctx, cx, cy, labelR, spec, pressingKind, pigments, catalogCode);

  // 4. Lower Typography & Pressing Spec Zone (y: 732 .. 1008)
  ctx.strokeStyle = ruleColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(72, 732);
  ctx.lineTo(1008, 732);
  ctx.stroke();

  // Spec kicker row (y: 764) — 3 pigment swatches + pressing name
  const swatches = [pigments.primary, pigments.secondary, pigments.accent];
  swatches.forEach((swatchColor, index) => {
    const sx = 79 + index * 18;
    const sy = 764;
    ctx.beginPath();
    ctx.arc(sx, sy, 6, 0, Math.PI * 2);
    ctx.fillStyle = swatchColor;
    ctx.fill();
    ctx.strokeStyle = ruleColor;
    ctx.lineWidth = 1;
    ctx.stroke();
  });

  ctx.save();
  ctx.font = `600 13px ${MONO_FONT_STACK}`;
  setLetterSpacing(ctx, "2.2px");
  ctx.textBaseline = "middle";
  ctx.fillStyle = inkSecondary;

  ctx.textAlign = "right";
  const rightSpec = '12" · 33⅓ RPM';
  const rightSpecW = ctx.measureText(rightSpec).width;
  ctx.fillText(rightSpec, 1008, 764);

  ctx.textAlign = "left";
  ctx.fillStyle = inkPrimary;
  const pressingLabelMaxW = 1008 - 138 - rightSpecW - 24;
  const pressingLabel = truncateToWidth(
    ctx,
    `PRESSING · ${pressingName.toUpperCase()}`,
    pressingLabelMaxW,
  );
  ctx.fillText(pressingLabel, 138, 764);
  setLetterSpacing(ctx, "0px");
  ctx.restore();

  // Track Title (y: 800 .. 920)
  ctx.save();
  const fittedTitle = fitTrackTitle(ctx, trackText, 936);
  ctx.font = `700 ${fittedTitle.fontSize}px ${DISPLAY_FONT_STACK}`;
  ctx.fillStyle = inkPrimary;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  setLetterSpacing(ctx, "-0.5px");
  const titleBlockHeight = fittedTitle.lines.length * fittedTitle.lineHeight;
  const titleStartY = fittedTitle.lines.length === 1 ? 826 : 802;
  const clampedStartY = Math.min(titleStartY, 926 - titleBlockHeight);
  fittedTitle.lines.forEach((line, lineIndex) => {
    ctx.fillText(line, 72, clampedStartY + lineIndex * fittedTitle.lineHeight);
  });
  setLetterSpacing(ctx, "0px");
  ctx.restore();

  // Footer rule & Artist / Colophon row (y: 944 .. 1008)
  ctx.strokeStyle = ruleColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(72, 944);
  ctx.lineTo(1008, 944);
  ctx.stroke();

  ctx.save();
  ctx.textBaseline = "middle";
  ctx.font = `500 13px ${MONO_FONT_STACK}`;
  setLetterSpacing(ctx, "2px");
  ctx.textAlign = "right";
  ctx.fillStyle = inkSecondary;
  const colophon = truncateToWidth(ctx, `VINYLDECK · ${catalogCode}`, 280);
  const colophonW = ctx.measureText(colophon).width;
  ctx.fillText(colophon, 1008, 980);
  setLetterSpacing(ctx, "0px");

  ctx.font = `500 25px ${BODY_FONT_STACK}`;
  ctx.textAlign = "left";
  ctx.fillStyle = inkPrimary;
  const artistMaxW = Math.max(180, 1008 - 72 - colophonW - 32);
  ctx.fillText(truncateToWidth(ctx, artistText, artistMaxW), 72, 980);
  ctx.restore();

  ctx.restore();
}

function readCssNumber(
  style: Pick<CSSStyleDeclaration, "getPropertyValue">,
  name: string,
  fallback: number,
  scale = 1,
): number {
  const raw = style.getPropertyValue(name).trim();
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed * scale : fallback;
}

export function readPressingCardSpecFromDocument(
  track: string,
  artist: string,
  root?: HTMLElement | null,
): PressingCardSpec {
  const target =
    root ??
    (typeof document !== "undefined" ? document.documentElement : null);

  if (!target || typeof getComputedStyle !== "function") {
    return {
      track,
      artist,
      pressingName: "Classic Black",
      pressingRecipe: "audiophile-black",
      pressingType: "audiophile-black",
      pigments: { ...DEFAULT_PIGMENTS },
      theme: "noir",
    };
  }

  const style = getComputedStyle(target);
  const css = (name: string, fallback: string) =>
    style.getPropertyValue(name).trim() || fallback;

  const pressingName =
    target.getAttribute("data-vinyl-pressing-name")?.trim() || "Classic Black";
  const pressingRecipe =
    target.getAttribute("data-vinyl-recipe")?.trim() || "audiophile-black";
  const pressingType =
    target.getAttribute("data-vinyl-pressing")?.trim() || "audiophile-black";
  const themeAttr = target.getAttribute("data-theme");

  return {
    track,
    artist,
    pressingName,
    pressingRecipe,
    pressingType,
    seed: `${track}|${artist}|${pressingName}|${pressingRecipe}`,
    theme: themeAttr === "glass" ? "glass" : "noir",
    pigments: {
      primary: css("--pressing-primary", DEFAULT_PIGMENTS.primary),
      secondary: css("--pressing-secondary", DEFAULT_PIGMENTS.secondary),
      accent: css("--pressing-accent", DEFAULT_PIGMENTS.accent),
      deep: css("--pressing-deep", DEFAULT_PIGMENTS.deep),
      highlight: css("--pressing-highlight", DEFAULT_PIGMENTS.highlight),
      edge: css("--pressing-edge", DEFAULT_PIGMENTS.edge),
      pearl: css("--pressing-pearl", DEFAULT_PIGMENTS.pearl),
      labelBg: css("--pressing-label-bg", DEFAULT_PIGMENTS.labelBg),
      seedAngleDeg: readCssNumber(style, "--pressing-seed-angle", 38),
      organicX: readCssNumber(style, "--pressing-organic-x", 0.48, 0.01),
      organicY: readCssNumber(style, "--pressing-organic-y", 0.5, 0.01),
      fillOpacity: readCssNumber(style, "--pressing-fill-opacity", 1),
    },
  };
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Canvas PNG encoding failed"));
    }, "image/png");
  });
}

export async function copyPressingCardToClipboard(
  spec: PressingCardSpec,
): Promise<PressingCardCopyResult> {
  if (
    typeof document === "undefined" ||
    typeof navigator === "undefined" ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === "undefined"
  ) {
    return {
      ok: false,
      message: "Clipboard image export unavailable",
    };
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = PRESSING_CARD_SIZE;
    canvas.height = PRESSING_CARD_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return { ok: false, message: "Canvas 2D context unavailable" };
    }

    drawPressingCard(ctx, spec, { size: PRESSING_CARD_SIZE });
    const blob = await canvasToPngBlob(canvas);
    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": blob }),
    ]);
    return { ok: true, message: "Pressing card copied" };
  } catch {
    return {
      ok: false,
      message: "Could not copy pressing card",
    };
  }
}
