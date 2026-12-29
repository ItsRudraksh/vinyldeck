import { describe, expect, it } from "vitest";
import {
  computeVocalOnsetSnapMs,
  estimateSyllableWeight,
  hasComplexLigatureScript,
  synthesizeWordsForLine,
} from "./timingSynthesizer";

describe("timingSynthesizer", () => {
  it("synthesizes monotonic, syllable-weighted word spans across a line window", () => {
    const words = synthesizeWordsForLine({
      id: "line-1",
      startMs: 1000,
      endMs: 4000,
      text: "Hello, extraordinary world!",
    });
    expect(words.length).toBe(3);
    expect(words[0].startMs).toBeGreaterThanOrEqual(1000);
    expect(words[words.length - 1].endMs).toBeLessThanOrEqual(4000);

    // Multi-syllable "extraordinary" gets significantly longer duration than "world!"
    const durExtra = words[1].endMs - words[1].startMs;
    const durWorld = words[2].endMs - words[2].startMs;
    expect(durExtra).toBeGreaterThan(durWorld);

    for (let i = 1; i < words.length; i++) {
      expect(words[i].startMs).toBeGreaterThanOrEqual(words[i - 1].endMs);
    }
  });

  it("detects complex Indic/Arabic/Thai scripts that must not break ligatures", () => {
    expect(hasComplexLigatureScript("तुम ही हो")).toBe(true);
    expect(hasComplexLigatureScript("ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ")).toBe(true);
    expect(hasComplexLigatureScript("مرحبا بالعالم")).toBe(true);
    expect(hasComplexLigatureScript("Midnight City")).toBe(false);
  });

  it("estimates higher syllable weight for longer words and aksharas", () => {
    expect(estimateSyllableWeight("beautiful")).toBeGreaterThan(estimateSyllableWeight("go"));
    expect(estimateSyllableWeight("नमस्ते")).toBeGreaterThanOrEqual(2);
  });

  it("computes bounded magnetic vocal onset snap toward the next word boundary", () => {
    const words = synthesizeWordsForLine({
      id: "line-2",
      startMs: 1000,
      endMs: 3000,
      text: "one two three",
    });
    const secondStart = words[1].startMs;
    const snap = computeVocalOnsetSnapMs(words, secondStart - 90, 0.85);
    expect(snap).toBeGreaterThan(0);
    expect(snap).toBeLessThanOrEqual(90);

    expect(computeVocalOnsetSnapMs(words, secondStart - 90, 0.1)).toBe(0);
  });
});
