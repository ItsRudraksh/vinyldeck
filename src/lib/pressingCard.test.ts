import { describe, expect, it, vi } from "vitest";
import {
  PRESSING_CARD_SIZE,
  copyPressingCardToClipboard,
  createSeededRng,
  drawPressingCard,
  formatCatalogCode,
  hashPressingSeed,
  readPressingCardSpecFromDocument,
  splitGraphemes,
  truncateToWidth,
} from "./pressingCard";
import type { PressingCardSpec } from "./pressingCard";

interface RecordedFillText {
  text: string;
  x: number;
  y: number;
  font: string;
  align: CanvasTextAlign;
  width: number;
}

function createMockCanvasContext() {
  const ops: string[] = [];
  const texts: RecordedFillText[] = [];
  let font = '500 16px "Inter", sans-serif';
  let textAlign: CanvasTextAlign = "left";

  const parseFontSize = (value: string): number => {
    const match = /(\d+(?:\.\d+)?)px/.exec(value);
    return match ? Number.parseFloat(match[1]) : 16;
  };

  const makeGradient = () => ({
    addColorStop: (offset: number, color: string) => {
      ops.push(`stop:${offset.toFixed(2)}:${color}`);
    },
  });

  const ctx = {
    get font() {
      return font;
    },
    set font(value: string) {
      font = value;
    },
    get textAlign() {
      return textAlign;
    },
    set textAlign(value: CanvasTextAlign) {
      textAlign = value;
    },
    textBaseline: "alphabetic" as CanvasTextBaseline,
    fillStyle: "#000000" as string | CanvasGradient,
    strokeStyle: "#000000" as string | CanvasGradient,
    lineWidth: 1,
    lineCap: "butt" as CanvasLineCap,
    shadowColor: "transparent",
    shadowBlur: 0,
    shadowOffsetY: 0,
    letterSpacing: "0px",
    save: () => ops.push("save"),
    restore: () => ops.push("restore"),
    scale: (x: number, y: number) => ops.push(`scale:${x}:${y}`),
    translate: (x: number, y: number) => ops.push(`translate:${x.toFixed(1)}:${y.toFixed(1)}`),
    rotate: (angle: number) => ops.push(`rotate:${angle.toFixed(3)}`),
    clip: () => ops.push("clip"),
    beginPath: () => ops.push("beginPath"),
    closePath: () => ops.push("closePath"),
    moveTo: (x: number, y: number) => ops.push(`moveTo:${x.toFixed(1)}:${y.toFixed(1)}`),
    lineTo: (x: number, y: number) => ops.push(`lineTo:${x.toFixed(1)}:${y.toFixed(1)}`),
    bezierCurveTo: (
      cp1x: number,
      cp1y: number,
      cp2x: number,
      cp2y: number,
      x: number,
      y: number,
    ) => {
      ops.push(
        `bezier:${cp1x.toFixed(1)}:${cp1y.toFixed(1)}:${cp2x.toFixed(1)}:${cp2y.toFixed(1)}:${x.toFixed(1)}:${y.toFixed(1)}`,
      );
    },
    arc: (x: number, y: number, r: number) => {
      ops.push(`arc:${x.toFixed(1)}:${y.toFixed(1)}:${r.toFixed(1)}`);
    },
    ellipse: (x: number, y: number, rx: number, ry: number) => {
      ops.push(`ellipse:${x.toFixed(1)}:${y.toFixed(1)}:${rx.toFixed(1)}:${ry.toFixed(1)}`);
    },
    fillRect: (x: number, y: number, w: number, h: number) => {
      ops.push(`fillRect:${x.toFixed(1)}:${y.toFixed(1)}:${w.toFixed(1)}:${h.toFixed(1)}`);
    },
    fill: () => ops.push("fill"),
    stroke: () => ops.push("stroke"),
    createLinearGradient: () => makeGradient(),
    createRadialGradient: () => makeGradient(),
    measureText: (text: string) => {
      const size = parseFontSize(font);
      const graphemes = splitGraphemes(text);
      return { width: graphemes.length * size * 0.62 } as TextMetrics;
    },
    fillText: (text: string, x: number, y: number) => {
      const size = parseFontSize(font);
      const width = splitGraphemes(text).length * size * 0.62;
      texts.push({ text, x, y, font, align: textAlign, width });
      ops.push(`fillText:${text}:${x.toFixed(1)}:${y.toFixed(1)}`);
    },
  } as unknown as CanvasRenderingContext2D;

  return { ctx, ops, texts };
}

function makeSpec(overrides: Partial<PressingCardSpec> = {}): PressingCardSpec {
  return {
    track: "Midnight Velocity",
    artist: "Nadia Voss",
    pressingName: "Pinwheel",
    pressingRecipe: "pinwheel",
    pressingType: "dual-tone",
    theme: "noir",
    pigments: {
      primary: "#1e3a5f",
      secondary: "#e29578",
      accent: "#ffddd2",
      deep: "#0b1320",
      highlight: "#6b8fb8",
      edge: "#102036",
      pearl: "#f7f4ee",
      labelBg: "#3d5a80",
      seedAngleDeg: 42,
      organicX: 0.49,
      organicY: 0.51,
      fillOpacity: 1,
    },
    ...overrides,
  };
}

describe("pressingCard", () => {
  it("normalizes unicode NFC/NFD and casing deterministically in seed hashing", () => {
    const a = hashPressingSeed("  Cafe\u0301 Deluxe  ");
    const b = hashPressingSeed("CAF\u00c9 DELUXE");

    expect(a).toBe(b);
    expect(formatCatalogCode(a)).toMatch(/^VD-[0-9A-F]{4}$/);

    const rngA = createSeededRng(a);
    const rngB = createSeededRng(b);
    expect([rngA(), rngA(), rngA()]).toEqual([rngB(), rngB(), rngB()]);
  });

  it("truncates long unicode grapheme clusters without splitting multi-codepoint emoji", () => {
    const { ctx } = createMockCanvasContext();
    const emojiTitle = "👩🏽‍🎤👩🏽‍🎤👩🏽‍🎤👩🏽‍🎤👩🏽‍🎤👩🏽‍🎤👩🏽‍🎤👩🏽‍🎤👩🏽‍🎤👩🏽‍🎤";
    const truncated = truncateToWidth(ctx, emojiTitle, 64);

    expect(truncated.endsWith("…")).toBe(true);
    expect(ctx.measureText(truncated).width).toBeLessThanOrEqual(64);
    for (const grapheme of splitGraphemes(truncated)) {
      expect(grapheme === "👩🏽‍🎤" || grapheme === "…").toBe(true);
    }
  });

  it("renders deterministically across all pressing recipes and both themes", () => {
    const recipes: Array<[string, string]> = [
      ["pinwheel", "Pinwheel"],
      ["merge", "Split"],
      ["marble-blend", "Marble"],
      ["splatter", "Splatter"],
      ["galaxy", "Galaxy"],
      ["color-in-color", "Color in Color"],
      ["smoke-clear", "Smoke"],
      ["clear-tint", "Clear Tint"],
      ["audiophile-black", "Classic Black"],
      ["opaque-solid", "Solid Color"],
    ];

    for (const [recipe, name] of recipes) {
      for (const theme of ["noir", "glass"] as const) {
        const spec = makeSpec({
          pressingRecipe: recipe,
          pressingName: name,
          theme,
        });
        const first = createMockCanvasContext();
        const second = createMockCanvasContext();

        drawPressingCard(first.ctx, spec, { size: PRESSING_CARD_SIZE });
        drawPressingCard(second.ctx, spec, { size: PRESSING_CARD_SIZE });

        expect(first.ops).toEqual(second.ops);
        expect(first.texts.some((entry) => entry.text === "VINYLDECK")).toBe(true);
        expect(
          first.texts.some((entry) => entry.text.includes(name.toUpperCase())),
        ).toBe(true);
      }
    }
  });

  it("fits and wraps very long CJK/Unicode titles within safe horizontal and vertical bounds", () => {
    const { ctx, texts } = createMockCanvasContext();
    const longTrack =
      "東京ミッドナイト・シンフォニー第9番「硝子の円盤」特別限定盤コレクション・エディション2026";
    const longArtist =
      "Orchestra of the Endless Horizon feat. 坂本龍一 & Café Society";

    drawPressingCard(
      ctx,
      makeSpec({
        track: longTrack,
        artist: longArtist,
        pressingRecipe: "marble-blend",
        pressingName: "Marble",
      }),
    );

    for (const item of texts) {
      if (item.align === "left") {
        expect(item.x).toBeGreaterThanOrEqual(72);
        expect(item.x + item.width).toBeLessThanOrEqual(1008 + 1);
      } else if (item.align === "right") {
        expect(item.x).toBeLessThanOrEqual(1008);
        expect(item.x - item.width).toBeGreaterThanOrEqual(72);
      }
      expect(item.y).toBeGreaterThanOrEqual(72);
      expect(item.y).toBeLessThanOrEqual(1008);
    }
  });

  it("reads pressing tokens from a root element safely and falls back cleanly without DOM", () => {
    const noDomSpec = readPressingCardSpecFromDocument("Track A", "Artist B", null);
    expect(noDomSpec.track).toBe("Track A");
    expect(noDomSpec.pressingName).toBe("Classic Black");

    const mockRoot = {
      getAttribute: (name: string) => {
        const attrs: Record<string, string> = {
          "data-vinyl-pressing-name": "Splatter",
          "data-vinyl-recipe": "splatter",
          "data-vinyl-pressing": "splatter",
          "data-theme": "glass",
        };
        return attrs[name] ?? null;
      },
    } as unknown as HTMLElement;

    vi.stubGlobal("getComputedStyle", () => ({
      getPropertyValue: (name: string) => {
        const vars: Record<string, string> = {
          "--pressing-primary": "#336699",
          "--pressing-secondary": "#ff9933",
          "--pressing-accent": "#ffffff",
          "--pressing-seed-angle": "125deg",
          "--pressing-organic-x": "54%",
          "--pressing-organic-y": "46%",
        };
        return vars[name] ?? "";
      },
    }));

    try {
      const parsed = readPressingCardSpecFromDocument("Song", "Singer", mockRoot);
      expect(parsed.theme).toBe("glass");
      expect(parsed.pressingName).toBe("Splatter");
      expect(parsed.pigments.primary).toBe("#336699");
      expect(parsed.pigments.seedAngleDeg).toBe(125);
      expect(parsed.pigments.organicX).toBeCloseTo(0.54, 4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns a clean failure result when clipboard APIs are unavailable", async () => {
    const result = await copyPressingCardToClipboard(makeSpec());
    expect(result.ok).toBe(false);
    expect(result.message.length).toBeGreaterThan(0);
  });
});
