// src/lib/lyrics/timingSynthesizer.ts
// Native code-driven kinetic timing synthesizer for line-synced LRC tracks.
// Converts line-level timestamps into expressive word-level durations using:
//   - Script-safe tokenization via Intl.Segmenter (never splits connected Indic/Arabic ligatures)
//   - Vowel-cluster / akshara syllable weighting (0.7 * syllables + 0.3 * len/4)
//   - Punctuation rest budgets (commas, semicolons, periods, dashes)
//   - Natural tail-hold decay so the final word breathes instead of snapping off

import type { LyricLine, LyricWord } from "./types";

/**
 * Matches scripts where ligatures, matras, or cursive joins MUST NEVER be split
 * into per-character spans or stretched with letter-spacing:
 * Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam,
 * Arabic, Syriac, Thaana, Thai, Khmer, Myanmar.
 */
const COMPLEX_SCRIPT_REGEX =
  /[\u0600-\u06FF\u0750-\u077F\u0900-\u0DFF\u0E00-\u0E7F\u1000-\u109F\u1780-\u17FF]/;

const LATIN_VOWEL_CLUSTER_REGEX = /[aeiouyàáâãäåèéêëìíîïòóôõöùúûüýÿ]+/gi;
const CJK_CHAR_REGEX = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/g;
const INDIC_VOWEL_MARK_REGEX = /[\u0900-\u0D7F]/g;

export function hasComplexLigatureScript(text: string): boolean {
  return COMPLEX_SCRIPT_REGEX.test(text);
}

/**
 * Estimates spoken syllable weight for a token across Latin, CJK, and Indic scripts.
 */
export function estimateSyllableWeight(token: string): number {
  const trimmed = token.trim();
  if (!trimmed) return 0.25;

  const cjkMatches = trimmed.match(CJK_CHAR_REGEX);
  if (cjkMatches && cjkMatches.length > 0) {
    return Math.max(1, cjkMatches.length * 0.92);
  }

  if (COMPLEX_SCRIPT_REGEX.test(trimmed)) {
    const indicChars = trimmed.match(INDIC_VOWEL_MARK_REGEX)?.length ?? trimmed.length;
    // Approximate akshara count (~2 codepoints per spoken syllable in Devanagari/Gurmukhi)
    const aksharas = Math.max(1, Math.round(indicChars / 1.9));
    return 0.7 * aksharas + 0.3 * (trimmed.length / 4);
  }

  const vowelClusters = trimmed.match(LATIN_VOWEL_CLUSTER_REGEX)?.length ?? 1;
  // Silent trailing 'e' heuristic for English words > 3 chars
  const adjustedSyllables =
    trimmed.length > 3 && /[^aeiou]e$/i.test(trimmed) && vowelClusters > 1
      ? vowelClusters - 1
      : vowelClusters;

  return 0.7 * Math.max(1, adjustedSyllables) + 0.3 * (trimmed.length / 4);
}

function punctuationPauseWeight(token: string): number {
  const trimmed = token.trim();
  if (!trimmed) return 0;
  const last = trimmed[trimmed.length - 1];
  if (last === "." || last === "!" || last === "?" || last === "।" || last === "。") {
    return 0.85;
  }
  if (last === ";" || last === ":" || last === "—" || last === "–") {
    return 0.55;
  }
  if (last === "," || last === "、") {
    return 0.35;
  }
  return 0;
}

/**
 * Splits a lyric line into word-level tokens while preserving whitespace and
 * keeping connected scripts / grapheme clusters intact.
 */
export function tokenizeLyricLine(text: string): string[] {
  const normalized = text.trim();
  if (!normalized) return [];

  // For space-delimited scripts (Latin, Devanagari, Gurmukhi, Arabic, Korean, Cyrillic)
  if (/\s/.test(normalized)) {
    const parts = normalized.split(/\s+/).filter(Boolean);
    return parts.map((part, idx) => (idx < parts.length - 1 ? `${part} ` : part));
  }

  // For CJK without spaces, use Intl.Segmenter when available
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    try {
      const SegmenterCtor = (Intl as unknown as {
        Segmenter: new (
          locale?: string,
          options?: { granularity: "word" | "grapheme" },
        ) => { segment(input: string): Iterable<{ segment: string }> };
      }).Segmenter;
      const segmenter = new SegmenterCtor(undefined, { granularity: "word" });
      const tokens: string[] = [];
      for (const seg of segmenter.segment(normalized)) {
        if (seg.segment.trim()) tokens.push(seg.segment);
      }
      if (tokens.length > 0) return tokens;
    } catch {
      // Fallback below
    }
  }

  return [normalized];
}

/**
 * Synthesizes realistic word-level timings for a line-synced LyricLine so
 * kinetic typography, spring reveals, and vocal-band beat snapping work natively
 * even when the upstream lyrics provider only supplied line timestamps.
 */
export function synthesizeWordsForLine(line: LyricLine): LyricWord[] {
  if (line.words && line.words.length > 0) return line.words;
  if (line.isInterlude || !line.text.trim()) return [];

  const tokens = tokenizeLyricLine(line.text);
  if (tokens.length === 0) return [];

  const lineStart = Math.max(0, line.startMs);
  const rawDuration = Math.max(450, line.endMs - lineStart);
  // Reserve a gentle 8% breath/tail decay at the end of long lines so the last word holds cleanly
  const activeSpan = rawDuration > 1800 ? rawDuration * 0.92 : rawDuration * 0.96;

  const entries = tokens.map((token, idx) => {
    const speak = estimateSyllableWeight(token);
    const pause = idx < tokens.length - 1 ? punctuationPauseWeight(token) : 0;
    return { token, speak, pause };
  });

  const totalWeight = entries.reduce((sum, e) => sum + e.speak + e.pause, 0);
  if (totalWeight <= 0) return [];

  const words: LyricWord[] = [];
  let cursor = lineStart;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const wordMs = (entry.speak / totalWeight) * activeSpan;
    const pauseMs = (entry.pause / totalWeight) * activeSpan;
    const startMs = Math.round(cursor);
    const endMs = Math.round(
      i === entries.length - 1
        ? Math.max(startMs + 140, lineStart + activeSpan)
        : Math.max(startMs + 90, cursor + wordMs),
    );

    words.push({
      text: entry.token,
      startMs,
      endMs,
      isBackground: line.isBackground,
    });

    cursor += wordMs + pauseMs;
  }

  return words;
}

/**
 * Computes a kinetic timing offset when a live WASAPI vocal onset fires near
 * the upcoming word boundary (±90ms magnetic snap window).
 */
export function computeVocalOnsetSnapMs(
  words: LyricWord[],
  timeMs: number,
  vocalOnset: number,
  snapWindowMs = 90,
): number {
  if (vocalOnset < 0.45 || words.length === 0) return 0;
  for (let i = 0; i < words.length; i++) {
    const delta = words[i].startMs - timeMs;
    if (delta > 0 && delta <= snapWindowMs) {
      return delta;
    }
  }
  return 0;
}
