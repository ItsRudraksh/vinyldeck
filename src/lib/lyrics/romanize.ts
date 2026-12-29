// src/lib/lyrics/romanize.ts
// Zero-dependency, instant offline phonetic romanizers for:
//   - Korean Hangul (Revised Romanization)
//   - Japanese Hiragana & Katakana (Modified Hepburn)
//   - Punjabi Gurmukhi (phonetic Latin)
//   - Hindi Devanagari (phonetic Latin)
// Plus word-level alignment helpers so enabling Romanization replaces primary
// lyrics while preserving 60fps word-by-word karaoke sweep.

import type { LyricWord } from "./types";

// ── Script detection helpers ─────────────────────────────────

const OFFLINE_SUPPORTED_NON_LATIN =
  /[\u0900-\u097F\u0A00-\u0A7F\u1100-\u11FF\u3040-\u30FF\u3130-\u318F\uAC00-\uD7AF]/;

// Scripts that require backend/network romanization (Kanji/Hanzi, Arabic,
// Cyrillic, Thai, Greek, Hebrew, Bengali, Tamil, Telugu, etc.)
const REQUIRES_NETWORK_ROMANIZATION =
  /[\u0370-\u03FF\u0400-\u052F\u0590-\u06FF\u0750-\u077F\u0980-\u09FF\u0A80-\u0D7F\u0E00-\u0E7F\u3400-\u4DBF\u4E00-\u9FFF]/;

/**
 * Returns true if the text contains non-Latin characters that can be romanized
 * 100% offline with zero network calls (Korean Hangul, Kana-only Japanese,
 * Punjabi Gurmukhi, Hindi Devanagari).
 */
export function canRomanizeOffline(text: string): boolean {
  if (!text) return false;
  return (
    OFFLINE_SUPPORTED_NON_LATIN.test(text) &&
    !REQUIRES_NETWORK_ROMANIZATION.test(text)
  );
}

// ── 1. Korean Hangul (Revised Romanization) ──────────────────

const HANGUL_BASE = 0xac00;
const HANGUL_END = 0xd7a3;

const HANGUL_INITIALS = [
  "g", "kk", "n", "d", "tt", "r", "m", "b", "pp",
  "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h",
] as const;

const HANGUL_MEDIALS = [
  "a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o",
  "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu",
  "eu", "ui", "i",
] as const;

const HANGUL_FINALS = [
  "", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m",
  "l", "l", "l", "l", "l", "m", "p", "p", "t", "t",
  "ng", "t", "t", "k", "t", "p", "t",
] as const;

// Final consonant overrides when the following syllable starts with ㅇ (vowel)
const HANGUL_FINALS_BEFORE_VOWEL: Partial<Record<number, string>> = {
  1: "g",   // ㄱ
  4: "n",   // ㄴ
  7: "d",   // ㄷ
  8: "r",   // ㄹ
  16: "m",  // ㅁ
  17: "b",  // ㅂ
  19: "s",  // ㅅ
  20: "ss", // ㅆ
  22: "j",  // ㅈ
  23: "ch", // ㅊ
  24: "k",  // ㅋ
  25: "t",  // ㅌ
  26: "p",  // ㅍ
};

function romanizeHangulRun(run: string): string {
  let out = "";
  for (let i = 0; i < run.length; i++) {
    const code = run.charCodeAt(i);
    if (code < HANGUL_BASE || code > HANGUL_END) {
      out += run[i];
      continue;
    }
    const offset = code - HANGUL_BASE;
    const initial = Math.floor(offset / 588);
    const medial = Math.floor((offset % 588) / 28);
    const finalIdx = offset % 28;

    let initStr: string = HANGUL_INITIALS[initial];
    // ㄹ after a syllable ending in ㄹ is "l" (e.g., 빨래 -> ppallae)
    if (initial === 5 && out.endsWith("l")) {
      initStr = "l";
    }

    let finalStr: string = HANGUL_FINALS[finalIdx];
    if (finalIdx > 0 && i + 1 < run.length) {
      const nextCode = run.charCodeAt(i + 1);
      if (nextCode >= HANGUL_BASE && nextCode <= HANGUL_END) {
        const nextInitial = Math.floor((nextCode - HANGUL_BASE) / 588);
        if (nextInitial === 11 && HANGUL_FINALS_BEFORE_VOWEL[finalIdx]) {
          finalStr = HANGUL_FINALS_BEFORE_VOWEL[finalIdx]!;
        } else if (finalIdx === 8 && nextInitial === 5) {
          finalStr = "l";
        }
      }
    }

    out += initStr + HANGUL_MEDIALS[medial] + finalStr;
  }
  return out;
}

// ── 2. Japanese Hiragana & Katakana (Modified Hepburn) ───────

const KANA_DIGRAPHS: Record<string, string> = {
  きゃ: "kya", きゅ: "kyu", きょ: "kyo",
  ぎゃ: "gya", ぎゅ: "gyu", ぎょ: "gyo",
  しゃ: "sha", しゅ: "shu", しょ: "sho",
  じゃ: "ja",  じゅ: "ju",  じょ: "jo",
  ちゃ: "cha", ちゅ: "chu", ちょ: "cho",
  にゃ: "nya", にゅ: "nyu", にょ: "nyo",
  ひゃ: "hya", ひゅ: "hyu", ひょ: "hyo",
  びゃ: "bya", びゅ: "byu", びょ: "byo",
  ぴゃ: "pya", ぴゅ: "pyu", ぴょ: "pyo",
  みゃ: "mya", みゅ: "myu", みょ: "myo",
  りゃ: "rya", りゅ: "ryu", りょ: "ryo",
  ふぁ: "fa",  ふぃ: "fi",  ふぇ: "fe",  ふぉ: "fo",
  てぃ: "ti",  でぃ: "di",  ゔぁ: "va",  ゔぃ: "vi",  ゔぇ: "ve",  ゔぉ: "vo",
  うぃ: "wi",  うぇ: "we",  うぉ: "wo",  ちぇ: "che", しぇ: "she", じぇ: "je",
};

const KANA_SINGLE: Record<string, string> = {
  あ: "a",  い: "i",  う: "u",  え: "e",  お: "o",
  か: "ka", き: "ki", く: "ku", け: "ke", こ: "ko",
  が: "ga", ぎ: "gi", ぐ: "gu", げ: "ge", ご: "go",
  さ: "sa", し: "shi", す: "su", せ: "se", そ: "so",
  ざ: "za", じ: "ji", ず: "zu", ぜ: "ze", ぞ: "zo",
  た: "ta", ち: "chi", つ: "tsu", て: "te", と: "to",
  だ: "da", ぢ: "ji", づ: "zu", で: "de", ど: "do",
  な: "na", に: "ni", ぬ: "nu", ね: "ne", の: "no",
  は: "ha", ひ: "hi", ふ: "fu", へ: "he", ほ: "ho",
  ば: "ba", び: "bi", ぶ: "bu", べ: "be", ぼ: "bo",
  ぱ: "pa", ぴ: "pi", ぷ: "pu", ぺ: "pe", ぽ: "po",
  ま: "ma", み: "mi", む: "mu", め: "me", も: "mo",
  や: "ya", ゆ: "yu", よ: "yo",
  ら: "ra", り: "ri", る: "ru", れ: "re", ろ: "ro",
  わ: "wa", ゐ: "i",  ゑ: "e",  を: "o",  ん: "n",
  ぁ: "a",  ぃ: "i",  ぅ: "u",  ぇ: "e",  ぉ: "o",
  ゃ: "ya", ゅ: "yu", ょ: "yo", ゔ: "vu",
};

function toHiragana(ch: string): string {
  const code = ch.charCodeAt(0);
  // Katakana ァ (0x30A1) .. ヶ (0x30F6) -> Hiragana
  if (code >= 0x30a1 && code <= 0x30f6) {
    return String.fromCharCode(code - 0x60);
  }
  return ch;
}

function romanizeKanaRun(run: string): string {
  const hira = Array.from(run, toHiragana);
  let out = "";
  let i = 0;

  while (i < hira.length) {
    const ch = hira[i];

    // Chōonpu (ー): lengthen previous vowel
    if (ch === "ー") {
      const last = out[out.length - 1];
      if (last && "aeiou".includes(last)) {
        out += last;
      }
      i += 1;
      continue;
    }

    // Sokuon (っ): double next consonant
    if (ch === "っ") {
      const nextPair = i + 2 < hira.length ? hira[i + 1] + hira[i + 2] : "";
      const nextRom =
        KANA_DIGRAPHS[nextPair] ?? (i + 1 < hira.length ? KANA_SINGLE[hira[i + 1]] : "");
      if (nextRom && /^[bcdfghjklmnpqrstvwxyz]/.test(nextRom)) {
        out += nextRom.startsWith("ch") ? "t" : nextRom[0];
      }
      i += 1;
      continue;
    }

    // Digraph check
    if (i + 1 < hira.length) {
      const pair = ch + hira[i + 1];
      if (KANA_DIGRAPHS[pair]) {
        out += KANA_DIGRAPHS[pair];
        i += 2;
        continue;
      }
    }

    // Single kana
    if (KANA_SINGLE[ch] !== undefined) {
      out += KANA_SINGLE[ch];
      i += 1;
      continue;
    }

    out += run[i];
    i += 1;
  }

  return out;
}

// ── 3. Punjabi Gurmukhi (Natural Phonetic Punglish) ──────────
// Handles BOTH precomposed NFC (\u0A33, \u0A36, \u0A59, \u0A5A, \u0A5B, \u0A5E)
// and decomposed NFD (base + \u0A3C nukta) — critical because Unicode's
// Composition Exclusion Table leaves \u0A33 (ਲ਼) decomposed in NFC!
// Also implements Addak gemination, Tippi/Bindi labial assimilation (ਕੰਮ -> kamm),
// Gurmukhi digits (੦-੯ -> 0-9), medial schwa deletion, and vowel-run polish.

const GURMUKHI_DIGITS: Record<string, string> = {
  "\u0A66": "0", "\u0A67": "1", "\u0A68": "2", "\u0A69": "3", "\u0A6A": "4",
  "\u0A6B": "5", "\u0A6C": "6", "\u0A6D": "7", "\u0A6E": "8", "\u0A6F": "9",
};

const GURMUKHI_VOWELS: Record<string, string> = {
  "\u0A05": "a",  // ਅ
  "\u0A06": "aa", // ਆ
  "\u0A07": "i",  // ਇ
  "\u0A08": "ee", // ਈ
  "\u0A09": "u",  // ਉ
  "\u0A0A": "oo", // ਊ
  "\u0A0F": "e",  // ਏ
  "\u0A10": "ai", // ਐ
  "\u0A13": "o",  // ਓ
  "\u0A14": "au", // ਔ
};

const GURMUKHI_CARRIERS = new Set(["\u0A72", "\u0A73"]); // ੲ (Iri), ੳ (Ura)

const GURMUKHI_CONSONANTS: Record<string, string> = {
  "\u0A38": "s",  "\u0A39": "h",
  "\u0A15": "k",  "\u0A16": "kh", "\u0A17": "g",  "\u0A18": "gh", "\u0A19": "ng",
  "\u0A1A": "ch", "\u0A1B": "chh","\u0A1C": "j",  "\u0A1D": "jh", "\u0A1E": "ny",
  "\u0A1F": "t",  "\u0A20": "th", "\u0A21": "d",  "\u0A22": "dh", "\u0A23": "n",
  "\u0A24": "t",  "\u0A25": "th", "\u0A26": "d",  "\u0A27": "dh", "\u0A28": "n",
  "\u0A2A": "p",  "\u0A2B": "ph", "\u0A2C": "b",  "\u0A2D": "bh", "\u0A2E": "m",
  "\u0A2F": "y",  "\u0A30": "r",  "\u0A32": "l",  "\u0A35": "v",  "\u0A5C": "r",
  // Precomposed nukta consonants (explicit hex escapes so NFC/NFD never diverge)
  "\u0A33": "l",  // ਲ਼ (LLA)
  "\u0A36": "sh", // ਸ਼ (SHA)
  "\u0A59": "kh", // ਖ਼ (KHHA)
  "\u0A5A": "gh", // ਗ਼ (GHHA)
  "\u0A5B": "z",  // ਜ਼ (ZA)
  "\u0A5E": "f",  // ਫ਼ (FA)
};

const GURMUKHI_NUKTA_BASE: Record<string, string> = {
  "\u0A38": "sh", // ਸ + ਼
  "\u0A16": "kh", // ਖ + ਼
  "\u0A17": "gh", // ਗ + ਼
  "\u0A1C": "z",  // ਜ + ਼
  "\u0A2B": "f",  // ਫ + ਼
  "\u0A32": "l",  // ਲ + ਼
  "\u0A15": "q",  // ਕ + ਼ (occasional loanwords)
};

const GURMUKHI_LABIALS = new Set(["\u0A2A", "\u0A2B", "\u0A2C", "\u0A2D", "\u0A2E"]);

const GURMUKHI_MATRAS: Record<string, string> = {
  "\u0A3E": "aa", // ਾ
  "\u0A3F": "i",  // ਿ
  "\u0A40": "ee", // ੀ
  "\u0A41": "u",  // ੁ
  "\u0A42": "oo", // ੂ
  "\u0A47": "e",  // ੇ
  "\u0A48": "ai", // ੈ
  "\u0A4B": "o",  // ੋ
  "\u0A4C": "au", // ੌ
};

interface IndicSyllable {
  kind: "cons" | "vowel" | "raw";
  onset: string;
  vowel: string;       // "" if explicit virama/none, "a" if inherent schwa
  inherent: boolean;   // true when vowel === "a" came from inherent schwa
  nasal: string;       // "" | "n" | "m"
  geminate: boolean;
  virama: boolean;
}

function romanizeGurmukhiWord(word: string): string {
  // Normalize to NFD so base + \u0A3C is uniform, while also retaining fallback map for NFC.
  const chars = Array.from(word.normalize("NFD"));
  const units: IndicSyllable[] = [];
  let geminateNext = false;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];

    // Ek Onkar
    if (ch === "\u0A74") {
      units.push({ kind: "raw", onset: "Ik Onkar", vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
      continue;
    }

    // Gurmukhi digits (੦-੯ -> 0-9)
    if (GURMUKHI_DIGITS[ch]) {
      units.push({ kind: "raw", onset: GURMUKHI_DIGITS[ch], vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
      geminateNext = false;
      continue;
    }

    // Addak (ੱ): geminates following consonant
    if (ch === "\u0A71") {
      geminateNext = true;
      continue;
    }

    // Udaat / stray Nukta / Virama: ignore silently
    if (ch === "\u0A51" || ch === "\u0A3C") {
      continue;
    }

    // Yakash (ੵ): subjoined y
    if (ch === "\u0A75") {
      units.push({ kind: "raw", onset: "y", vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
      continue;
    }

    // Visarga (ਃ)
    if (ch === "\u0A03") {
      units.push({ kind: "raw", onset: "h", vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
      continue;
    }

    // Tippi (ੰ) / Bindi (ਂ) / Adak Bindi (ਁ): nasalization with labial assimilation
    if (ch === "\u0A01" || ch === "\u0A02" || ch === "\u0A70") {
      const nextCh = chars[i + 1];
      const nasalChar = nextCh && GURMUKHI_LABIALS.has(nextCh) ? "m" : "n";
      const prev = units[units.length - 1];
      if (prev && prev.kind !== "raw" && !prev.nasal) {
        prev.nasal = nasalChar;
      } else {
        units.push({ kind: "raw", onset: nasalChar, vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
      }
      continue;
    }

    // Vowel carriers ੲ (Iri) / ੳ (Ura): consume following matra
    if (GURMUKHI_CARRIERS.has(ch)) {
      const next = chars[i + 1];
      if (next && GURMUKHI_MATRAS[next]) {
        units.push({ kind: "vowel", onset: "", vowel: GURMUKHI_MATRAS[next], inherent: false, nasal: "", geminate: false, virama: false });
        i += 1;
      } else {
        units.push({ kind: "vowel", onset: "", vowel: ch === "\u0A72" ? "i" : "u", inherent: false, nasal: "", geminate: false, virama: false });
      }
      geminateNext = false;
      continue;
    }

    // Independent vowels
    if (GURMUKHI_VOWELS[ch]) {
      units.push({ kind: "vowel", onset: "", vowel: GURMUKHI_VOWELS[ch], inherent: false, nasal: "", geminate: false, virama: false });
      geminateNext = false;
      continue;
    }

    // Consonants (with optional combining nukta \u0A3C)
    if (GURMUKHI_CONSONANTS[ch]) {
      let cons = GURMUKHI_CONSONANTS[ch];
      if (chars[i + 1] === "\u0A3C") {
        if (GURMUKHI_NUKTA_BASE[ch]) {
          cons = GURMUKHI_NUKTA_BASE[ch];
        }
        i += 1;
      }

      const next = chars[i + 1];
      if (next && GURMUKHI_MATRAS[next]) {
        units.push({ kind: "cons", onset: cons, vowel: GURMUKHI_MATRAS[next], inherent: false, nasal: "", geminate: geminateNext, virama: false });
        i += 1;
      } else if (next === "\u0A4D") {
        units.push({ kind: "cons", onset: cons, vowel: "", inherent: false, nasal: "", geminate: geminateNext, virama: true });
        i += 1;
      } else {
        units.push({ kind: "cons", onset: cons, vowel: "a", inherent: true, nasal: "", geminate: geminateNext, virama: false });
      }
      geminateNext = false;
      continue;
    }

    // Standalone matra
    if (GURMUKHI_MATRAS[ch]) {
      units.push({ kind: "vowel", onset: "", vowel: GURMUKHI_MATRAS[ch], inherent: false, nasal: "", geminate: false, virama: false });
      continue;
    }

    // Devanagari/Gurmukhi danda
    if (ch === "\u0964" || ch === "\u0965") {
      units.push({ kind: "raw", onset: ".", vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
      continue;
    }

    units.push({ kind: "raw", onset: ch, vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
  }

  // Apply natural Punjabi schwa deletion (word-final + medial V C a C V -> V C C V)
  applyIndicSchwaDeletion(units);

  let out = "";
  for (let u = 0; u < units.length; u++) {
    const unit = units[u];
    if (unit.kind === "raw") {
      out += unit.onset;
      continue;
    }
    if (unit.geminate && unit.onset) {
      out += unit.onset[0];
    }
    out += unit.onset + unit.vowel + unit.nasal;
  }

  return polishIndicRomanization(out);
}

// ── 4. Hindi Devanagari (Natural Phonetic Hinglish) ──────────

const DEVA_DIGITS: Record<string, string> = {
  "\u0966": "0", "\u0967": "1", "\u0968": "2", "\u0969": "3", "\u096A": "4",
  "\u096B": "5", "\u096C": "6", "\u096D": "7", "\u096E": "8", "\u096F": "9",
};

const DEVA_VOWELS: Record<string, string> = {
  "\u0905": "a",  "\u0906": "aa", "\u0907": "i",  "\u0908": "ee",
  "\u0909": "u",  "\u090A": "oo", "\u090B": "ri", "\u090F": "e",
  "\u0910": "ai", "\u0913": "o",  "\u0914": "au", "\u0911": "o",
};

const DEVA_CONSONANTS: Record<string, string> = {
  "\u0915": "k",  "\u0916": "kh", "\u0917": "g",  "\u0918": "gh", "\u0919": "ng",
  "\u091A": "ch", "\u091B": "chh","\u091C": "j",  "\u091D": "jh", "\u091E": "ny",
  "\u091F": "t",  "\u0920": "th", "\u0921": "d",  "\u0922": "dh", "\u0923": "n",
  "\u0924": "t",  "\u0925": "th", "\u0926": "d",  "\u0927": "dh", "\u0928": "n",
  "\u092A": "p",  "\u092B": "ph", "\u092C": "b",  "\u092D": "bh", "\u092E": "m",
  "\u092F": "y",  "\u0930": "r",  "\u0932": "l",  "\u0935": "v",
  "\u0936": "sh", "\u0937": "sh", "\u0938": "s",  "\u0939": "h",  "\u0933": "l",
  // Precomposed nukta consonants
  "\u0958": "q",  "\u0959": "kh", "\u095A": "gh", "\u095B": "z",
  "\u095C": "r",  "\u095D": "rh", "\u095E": "f",  "\u095F": "y",
  "\u0929": "n",  "\u0931": "r",  "\u0934": "l",
};

const DEVA_NUKTA_BASE: Record<string, string> = {
  "\u0915": "q",  "\u0916": "kh", "\u0917": "gh", "\u091C": "z",
  "\u0921": "r",  "\u0922": "rh", "\u092B": "f",  "\u092F": "y",
  "\u0928": "n",  "\u0930": "r",  "\u0933": "l",
};

const DEVA_LABIALS = new Set(["\u092A", "\u092B", "\u092C", "\u092D", "\u092E"]);

const DEVA_MATRAS: Record<string, string> = {
  "\u093E": "aa", "\u093F": "i",  "\u0940": "ee", "\u0941": "u",
  "\u0942": "oo", "\u0943": "ri", "\u0947": "e",  "\u0948": "ai",
  "\u094B": "o",  "\u094C": "au", "\u0949": "o",
};

function romanizeDevanagariWord(word: string): string {
  const chars = Array.from(word.normalize("NFD"));
  const units: IndicSyllable[] = [];

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];

    if (DEVA_DIGITS[ch]) {
      units.push({ kind: "raw", onset: DEVA_DIGITS[ch], vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
      continue;
    }

    if (ch === "\u093C") {
      continue;
    }

    if (ch === "\u0902" || ch === "\u0901") {
      const nextCh = chars[i + 1];
      const nasalChar = nextCh && DEVA_LABIALS.has(nextCh) ? "m" : "n";
      const prev = units[units.length - 1];
      if (prev && prev.kind !== "raw" && !prev.nasal) {
        prev.nasal = nasalChar;
      } else {
        units.push({ kind: "raw", onset: nasalChar, vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
      }
      continue;
    }

    if (ch === "\u0903") {
      units.push({ kind: "raw", onset: "h", vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
      continue;
    }

    if (ch === "\u0964" || ch === "\u0965") {
      units.push({ kind: "raw", onset: ".", vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
      continue;
    }

    if (DEVA_VOWELS[ch]) {
      units.push({ kind: "vowel", onset: "", vowel: DEVA_VOWELS[ch], inherent: false, nasal: "", geminate: false, virama: false });
      continue;
    }

    if (DEVA_CONSONANTS[ch]) {
      let cons = DEVA_CONSONANTS[ch];
      if (chars[i + 1] === "\u093C") {
        if (DEVA_NUKTA_BASE[ch]) {
          cons = DEVA_NUKTA_BASE[ch];
        }
        i += 1;
      }

      const next = chars[i + 1];
      if (next && DEVA_MATRAS[next]) {
        units.push({ kind: "cons", onset: cons, vowel: DEVA_MATRAS[next], inherent: false, nasal: "", geminate: false, virama: false });
        i += 1;
      } else if (next === "\u094D") {
        units.push({ kind: "cons", onset: cons, vowel: "", inherent: false, nasal: "", geminate: false, virama: true });
        i += 1;
      } else {
        units.push({ kind: "cons", onset: cons, vowel: "a", inherent: true, nasal: "", geminate: false, virama: false });
      }
      continue;
    }

    if (DEVA_MATRAS[ch]) {
      units.push({ kind: "vowel", onset: "", vowel: DEVA_MATRAS[ch], inherent: false, nasal: "", geminate: false, virama: false });
      continue;
    }

    units.push({ kind: "raw", onset: ch, vowel: "", inherent: false, nasal: "", geminate: false, virama: false });
  }

  applyIndicSchwaDeletion(units);

  let out = "";
  for (const unit of units) {
    if (unit.kind === "raw") {
      out += unit.onset;
    } else {
      out += unit.onset + unit.vowel + unit.nasal;
    }
  }
  return polishIndicRomanization(out);
}

/**
 * Rule-based Punjabi/Hindi schwa deletion:
 *   1. Drop word-final inherent 'a' (unless monosyllabic bare consonant or after virama cluster).
 *   2. Delete medial inherent 'a' in V C a C V -> V C C V when safe (no 3-consonant pileup).
 */
function applyIndicSchwaDeletion(units: IndicSyllable[]): void {
  const phoneticIndices: number[] = [];
  for (let i = 0; i < units.length; i++) {
    if (units[i].kind !== "raw") phoneticIndices.push(i);
  }
  if (phoneticIndices.length <= 1) return;

  // 1. Word-final inherent schwa drop
  const lastIdx = phoneticIndices[phoneticIndices.length - 1];
  const last = units[lastIdx];
  const prevOfLast = phoneticIndices.length >= 2 ? units[phoneticIndices[phoneticIndices.length - 2]] : null;
  if (last.kind === "cons" && last.inherent && (!prevOfLast || !prevOfLast.virama)) {
    last.vowel = "";
    last.inherent = false;
  }

  // 2. Medial schwa syncope (left-to-right with consonant-cluster protection)
  for (let p = 1; p < phoneticIndices.length - 1; p++) {
    const prev = units[phoneticIndices[p - 1]];
    const cur = units[phoneticIndices[p]];
    const next = units[phoneticIndices[p + 1]];

    if (cur.kind !== "cons" || !cur.inherent || cur.nasal || cur.geminate) {
      continue;
    }
    // Require previous syllable to actually have a vowel and not be a virama cluster
    const prevHasVowel = prev.vowel.length > 0 && !prev.virama;
    // Require next syllable to be a consonant with an explicit full vowel (matra or surviving vowel)
    const nextHasFullVowel = next.kind === "cons" && next.vowel.length > 0 && !next.geminate;
    if (prevHasVowel && nextHasFullVowel && !prev.nasal) {
      cur.vowel = "";
      cur.inherent = false;
    }
  }
}

/**
 * Light phonetic polish so Punjabi/Hindi lyrics read like natural Punglish/Hinglish
 * instead of stiff doubled vowel chains (e.g., aaleeaan -> aaliyan, karda, laggdi).
 */
function polishIndicRomanization(raw: string): string {
  return raw
    .replace(/eeaan\b/g, "iyan")
    .replace(/eeaa\b/g, "iya")
    .replace(/eeaan/g, "iyan")
    .replace(/eee+/g, "ee")
    .replace(/aaa+/g, "aa");
}

// ── Unified Offline Romanizer Entry Point ────────────────────

const SCRIPT_TOKEN_REGEX =
  /([\uAC00-\uD7AF]+)|([\u3040-\u30FFー]+)|([\u0A00-\u0A7F]+)|([\u0900-\u097F]+)/g;

/**
 * Deterministically romanizes Korean Hangul, Japanese Kana, Punjabi Gurmukhi,
 * and Hindi Devanagari runs inside `text` while leaving Latin text, spaces,
 * and punctuation intact.
 */
export function romanizeOffline(text: string): string {
  if (!text || !OFFLINE_SUPPORTED_NON_LATIN.test(text)) return text;

  return text.replace(
    SCRIPT_TOKEN_REGEX,
    (match, hangul?: string, kana?: string, gurmukhi?: string, deva?: string) => {
      if (hangul) return romanizeHangulRun(hangul);
      if (kana) return romanizeKanaRun(kana);
      if (gurmukhi) return romanizeGurmukhiWord(gurmukhi);
      if (deva) return romanizeDevanagariWord(deva);
      return match;
    },
  );
}

/**
 * Romanizes each timed word token offline when the entire line uses offline-supported
 * scripts (Hangul, Kana, Gurmukhi, Devanagari), preserving exact word timing & spacing.
 */
export function romanizeWordTokensOffline(words: LyricWord[]): string[] | null {
  if (!words || words.length === 0) return null;
  const full = words.map((w) => w.text).join("");
  if (!canRomanizeOffline(full)) return null;

  return words.map((w, idx) => {
    const rom = romanizeOffline(w.text);
    // Ensure CJK/Kana syllable tokens that had no spaces between them don't mash into
    // unreadable walls when converted to Latin unless original had trailing space
    if (
      idx < words.length - 1 &&
      !/\s$/.test(rom) &&
      !/^[\s.,!?;:)'"”’]/.test(words[idx + 1].text) &&
      /[\u3040-\u30FF]/.test(w.text)
    ) {
      return `${rom} `;
    }
    return rom;
  });
}

/**
 * Aligns a line-level romanized string (from LyricsPlus, TTML x-roman, or
 * per-line GTX enrichment for Kanji/Chinese/Arabic/etc.) onto existing timed
 * `LyricWord` entries so karaoke word-by-word sweep stays smooth when
 * Romanization replaces the primary line.
 */
export function alignRomanizedWords(
  words: LyricWord[],
  romanizedLine: string,
): string[] | null {
  const trimmed = romanizedLine.trim();
  if (!trimmed || words.length === 0) return null;

  if (words.length === 1) {
    return [trimmed];
  }

  // Split into whitespace-delimited words
  const romTokens = trimmed.split(/\s+/).filter(Boolean);
  if (romTokens.length === 0) return null;

  // Exact 1:1 token match (very common for Korean, Punjabi, Hindi, Russian, Arabic)
  if (romTokens.length === words.length) {
    return romTokens.map((tok, i) => (i < romTokens.length - 1 ? `${tok} ` : tok));
  }

  // Proportional distribution by word duration (with character-length fallback)
  const weights = words.map((w) => {
    const dur = Math.max(80, w.endMs - w.startMs);
    const len = Math.max(1, w.text.trim().length);
    return dur * 0.6 + len * 60 * 0.4;
  });
  const totalWeight = weights.reduce((acc, v) => acc + v, 0) || 1;

  const assigned: string[][] = words.map(() => []);
  let cumulative = 0;
  let nextWordIdx = 0;

  for (let t = 0; t < romTokens.length; t++) {
    const tokenPos = (t + 0.5) / romTokens.length;
    while (
      nextWordIdx < words.length - 1 &&
      (cumulative + weights[nextWordIdx]) / totalWeight < tokenPos
    ) {
      cumulative += weights[nextWordIdx];
      nextWordIdx += 1;
    }
    assigned[nextWordIdx].push(romTokens[t]);
  }

  // Build final strings with clean spacing between non-empty buckets
  const result = assigned.map((bucket) => bucket.join(" "));
  let lastNonEmpty = -1;
  for (let i = result.length - 1; i >= 0; i--) {
    if (result[i].length > 0) {
      lastNonEmpty = i;
      break;
    }
  }

  return result.map((chunk, i) =>
    chunk.length > 0 && i < lastNonEmpty ? `${chunk} ` : chunk,
  );
}
