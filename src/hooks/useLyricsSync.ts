// src/hooks/useLyricsSync.ts
// 60fps imperative sync loop for word-by-word karaoke sweep (including native
// Apple Music syllable-timed romanization words), 3-dot instrumental interlude
// progress, and active-line tracking.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { findActiveLyricPosition } from "../lib/lyrics/parsers";
import type { LyricLine, LyricWord } from "../lib/lyrics/types";
import { useVinylDeckStore } from "../lib/playback/store";

export interface UseLyricsSyncOptions {
  lines: LyricLine[];
  isWordSynced: boolean;
  useRomanizedWords: boolean;
  expressiveMotion: boolean;
  isPlaying: boolean;
  enabled: boolean;
  /** Map from `${lineIndex}:${wordIndex}` -> word DOM span element. */
  wordRefs: React.MutableRefObject<Map<string, HTMLSpanElement>>;
  /** Map from `lineIndex` -> interlude 3-dot container element. */
  interludeRefs: React.MutableRefObject<Map<number, HTMLDivElement>>;
}

type WordVisualState = "upcoming" | "active" | "past";

interface CachedWordVisual {
  el: HTMLSpanElement;
  state: WordVisualState;
  progress: string;
}

interface CachedInterludeVisual {
  el: HTMLDivElement;
  dots: [string, string, string];
}

function getActiveWordsForLine(
  line: LyricLine | undefined,
  useRomanizedWords: boolean,
): LyricWord[] | undefined {
  if (!line) return undefined;
  if (useRomanizedWords && line.romanizedTimedWords && line.romanizedTimedWords.length > 0) {
    return line.romanizedTimedWords;
  }
  return line.words;
}

function setWordVisual(
  el: HTMLSpanElement,
  cache: Map<string, CachedWordVisual>,
  key: string,
  state: WordVisualState,
  progressStr: string,
) {
  const prev = cache.get(key);
  if (
    prev &&
    prev.el === el &&
    prev.state === state &&
    (state !== "active" || prev.progress === progressStr)
  ) {
    return;
  }

  if (!prev || prev.el !== el || prev.state !== state) {
    el.dataset.wordState = state;
  }

  if (state === "active" && progressStr) {
    if (!prev || prev.el !== el || prev.progress !== progressStr) {
      el.style.setProperty("--word-progress", progressStr);
    }
  } else if (prev && prev.el === el && prev.progress !== "") {
    el.style.removeProperty("--word-progress");
  }

  cache.set(key, {
    el,
    state,
    progress: state === "active" ? progressStr : "",
  });
}

function paintLineWordSweep(
  lines: LyricLine[],
  wordRefs: Map<string, HTMLSpanElement>,
  wordCache: Map<string, CachedWordVisual>,
  lineIdx: number,
  timeMs: number,
  useRomanizedWords: boolean,
  expressiveMotion: boolean,
) {
  const words = getActiveWordsForLine(lines[lineIdx], useRomanizedWords);
  if (!words || words.length === 0) return;

  for (let w = 0; w < words.length; w++) {
    const key = `${lineIdx}:${w}`;
    const el = wordRefs.get(key);
    if (!el) {
      wordCache.delete(key);
      continue;
    }
    const word = words[w];

    if (timeMs < word.startMs) {
      setWordVisual(el, wordCache, key, "upcoming", "");
    } else if (timeMs >= word.endMs) {
      setWordVisual(el, wordCache, key, "past", "");
    } else if (!expressiveMotion) {
      setWordVisual(el, wordCache, key, "active", "");
    } else {
      const span = Math.max(1, word.endMs - word.startMs);
      const rawPct = Math.min(100, Math.max(0, ((timeMs - word.startMs) / span) * 100));
      setWordVisual(el, wordCache, key, "active", `${Math.round(rawPct)}%`);
    }
  }
}

function paintInterludeDots(
  el: HTMLDivElement | undefined,
  cache: Map<number, CachedInterludeVisual>,
  lineIdx: number,
  progress: number,
) {
  if (!el) {
    cache.delete(lineIdx);
    return;
  }
  const clamped = Math.min(1, Math.max(0, progress));
  const prev = cache.get(lineIdx);
  const nextDots: [string, string, string] = ["0.00", "0.00", "0.00"];

  for (let i = 0; i < 3; i++) {
    const start = i / 3;
    const local = Math.min(1, Math.max(0, (clamped - start) * 3));
    const quantized = (Math.round(local * 50) / 50).toFixed(2);
    nextDots[i] = quantized;
    if (!prev || prev.el !== el || prev.dots[i] !== quantized) {
      el.style.setProperty(`--dot-${i}`, quantized);
    }
  }

  if (!prev || prev.el !== el) {
    cache.set(lineIdx, { el, dots: nextDots });
  } else {
    prev.dots[0] = nextDots[0];
    prev.dots[1] = nextDots[1];
    prev.dots[2] = nextDots[2];
  }
}

export function useLyricsSync({
  lines,
  isWordSynced,
  useRomanizedWords,
  expressiveMotion,
  isPlaying,
  enabled,
  wordRefs,
  interludeRefs,
}: UseLyricsSyncOptions): number {
  const [activeLineIndex, setActiveLineIndex] = useState<number>(-1);
  const activeLineRef = useRef<number>(-1);
  const lastPaintedLineRef = useRef<number>(-1);
  const wordCacheRef = useRef<Map<string, CachedWordVisual>>(new Map());
  const interludeCacheRef = useRef<Map<number, CachedInterludeVisual>>(new Map());

  const trackIdentity = lines.length > 0 ? `${lines[0].id}:${lines.length}` : "";
  useEffect(() => {
    activeLineRef.current = -1;
    lastPaintedLineRef.current = -1;
    wordCacheRef.current.clear();
    interludeCacheRef.current.clear();
    setActiveLineIndex(-1);
  }, [trackIdentity]);

  useLayoutEffect(() => {
    if (!enabled || activeLineIndex < 0) return;
    const prefix = `${activeLineIndex}:`;
    for (const key of wordCacheRef.current.keys()) {
      if (!key.startsWith(prefix)) wordCacheRef.current.delete(key);
    }
    if (document.hidden) return;
    const store = useVinylDeckStore.getState();
    const timeMs = (store.devForceEmpty ? 0 : store.getPosition()) * 1000;
    const line = lines[activeLineIndex];
    if (line?.isInterlude) {
      const span = Math.max(1, line.endMs - line.startMs);
      paintInterludeDots(
        interludeRefs.current.get(activeLineIndex),
        interludeCacheRef.current,
        activeLineIndex,
        (timeMs - line.startMs) / span,
      );
    } else if (isWordSynced) {
      paintLineWordSweep(
        lines,
        wordRefs.current,
        wordCacheRef.current,
        activeLineIndex,
        timeMs,
        useRomanizedWords,
        expressiveMotion,
      );
    }
  }, [activeLineIndex, lines, isWordSynced, useRomanizedWords, expressiveMotion, enabled, wordRefs, interludeRefs]);

  useEffect(() => {
    if (!enabled || lines.length === 0) return;

    let rafId = 0;

    function stopRaf() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function resetLineVisuals(lineIdx: number, state: "past" | "upcoming") {
      const line = lines[lineIdx];
      if (!line) return;
      if (line.isInterlude) {
        paintInterludeDots(
          interludeRefs.current.get(lineIdx),
          interludeCacheRef.current,
          lineIdx,
          state === "past" ? 1 : 0,
        );
        return;
      }
      const words = getActiveWordsForLine(line, useRomanizedWords);
      if (!isWordSynced || !words) return;
      for (let w = 0; w < words.length; w++) {
        const key = `${lineIdx}:${w}`;
        const el = wordRefs.current.get(key);
        if (!el) {
          wordCacheRef.current.delete(key);
          continue;
        }
        setWordVisual(el, wordCacheRef.current, key, state, "");
      }
    }

    function syncFrame() {
      rafId = 0;
      if (document.hidden) return;
      const store = useVinylDeckStore.getState();
      const timeMs = (store.devForceEmpty ? 0 : store.getPosition()) * 1000;
      const { lineIndex, wordProgress } = findActiveLyricPosition(lines, timeMs);

      const prevActiveLine = activeLineRef.current;
      if (lineIndex !== prevActiveLine) {
        activeLineRef.current = lineIndex;
        setActiveLineIndex(lineIndex);

        if (prevActiveLine >= 0 && prevActiveLine !== lineIndex) {
          resetLineVisuals(prevActiveLine, prevActiveLine < lineIndex ? "past" : "upcoming");
        }
      }

      if (
        lastPaintedLineRef.current >= 0 &&
        lastPaintedLineRef.current !== lineIndex &&
        lastPaintedLineRef.current !== prevActiveLine
      ) {
        resetLineVisuals(
          lastPaintedLineRef.current,
          lastPaintedLineRef.current < lineIndex ? "past" : "upcoming",
        );
      }

      if (lineIndex >= 0) {
        const current = lines[lineIndex];
        if (current?.isInterlude) {
          paintInterludeDots(
            interludeRefs.current.get(lineIndex),
            interludeCacheRef.current,
            lineIndex,
            wordProgress,
          );
        } else if (isWordSynced) {
          paintLineWordSweep(
            lines,
            wordRefs.current,
            wordCacheRef.current,
            lineIndex,
            timeMs,
            useRomanizedWords,
            expressiveMotion,
          );
        }
      }
      lastPaintedLineRef.current = lineIndex;

      if (isPlaying && !document.hidden) {
        rafId = window.requestAnimationFrame(syncFrame);
      }
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        stopRaf();
        return;
      }
      stopRaf();
      syncFrame();
    }

    syncFrame();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    let unsubscribeStore: (() => void) | undefined;
    if (!isPlaying) {
      unsubscribeStore = useVinylDeckStore.subscribe(
        (s) => `${s.lastKnownPosition}:${s.pendingSeekPosition ?? "none"}`,
        () => {
          syncFrame();
        },
      );
    }

    return () => {
      stopRaf();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (unsubscribeStore) unsubscribeStore();
    };
  }, [lines, isWordSynced, useRomanizedWords, expressiveMotion, isPlaying, enabled, wordRefs, interludeRefs]);

  return activeLineIndex;
}
