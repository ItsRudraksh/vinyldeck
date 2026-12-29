// src/components/LyricsStage/index.tsx
// Realtime kinetic typography & karaoke lyrics stage supporting Split View
// (left or right side), Compact Strip, and Kinetic Poster mode. Features
// variable-font axis breathing (GRAD/SOFT/wdth), native code-driven LRC-to-word
// timing synthesis with WASAPI vocal-onset snapping, multilingual complex-script
// shaping safety, damped-spring scroll choreography, 3-dot interludes, and seek.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useLyricsSync } from "../../hooks/useLyricsSync";
import { useVinylDeckStore } from "../../lib/playback/store";
import type { LyricsStatus } from "../../hooks/useLyrics";
import {
  buildDisplayLinesWithInterludes,
  formatTimestampMs,
} from "../../lib/lyrics/parsers";
import {
  hasComplexLigatureScript,
  synthesizeWordsForLine,
} from "../../lib/lyrics/timingSynthesizer";
import {
  LYRICS_FONT_FAMILY_META,
  LYRICS_TARGET_LANG_LABELS,
  type LyricLine,
  type LyricWord,
  type LyricsDocument,
  type LyricsFontFamily,
  type LyricsFontSize,
  type LyricsLayout,
  type LyricsTargetLang,
} from "../../lib/lyrics/types";
import { Kbd } from "../Kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "../Tooltip";
import "./LyricsStage.css";

interface LyricsStageProps {
  layout: LyricsLayout;
  fontFamily: LyricsFontFamily;
  fontSize: LyricsFontSize;
  status: LyricsStatus;
  document: LyricsDocument | null;
  isPlaying: boolean;
  isIdle: boolean;
  canSeek: boolean;
  duration: number;
  showRomanized: boolean;
  showTranslated: boolean;
  targetLang: LyricsTargetLang;
  hasNonLatin: boolean;
  isSameAsTargetLang: boolean;
  isEnriching: boolean;
  enrichmentNonce: number;
  onSeek: (seconds: number) => void;
  onLayoutChange: (layout: LyricsLayout) => void;
  onToggleRomanized: () => void;
  onToggleTranslated: () => void;
  onRetry: () => void;
}

const MANUAL_SCROLL_RESUME_MS = 4000;
const SPLIT_FOCAL_RATIO = 0.44;
const SPRING_STIFFNESS = 140;
const SPRING_DAMPING = 22.5;
const SPRING_SETTLE_POS_EPS = 0.35;
const SPRING_SETTLE_VEL_EPS = 0.5;

interface SpringScrollState {
  rafId: number;
  position: number;
  velocity: number;
  target: number;
  lastTs: number;
  active: boolean;
}

export function LyricsStage({
  layout,
  fontFamily,
  fontSize,
  status,
  document,
  isPlaying,
  isIdle,
  canSeek,
  duration,
  showRomanized,
  showTranslated,
  targetLang,
  hasNonLatin,
  isSameAsTargetLang,
  isEnriching,
  enrichmentNonce,
  onSeek,
  onLayoutChange,
  onToggleRomanized,
  onToggleTranslated,
  onRetry,
}: LyricsStageProps) {
  const lyricMotion = useVinylDeckStore((state) => state.settings.lyricMotion);
  const [environmentCalm, setEnvironmentCalm] = useState(
    () =>
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      window.document.documentElement.dataset.quality === "eco",
  );

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () =>
      setEnvironmentCalm(
        media.matches || window.document.documentElement.dataset.quality === "eco",
      );
    media.addEventListener("change", update);
    const observer = new MutationObserver(update);
    observer.observe(window.document.documentElement, {
      attributes: true,
      attributeFilter: ["data-quality"],
    });
    update();
    return () => {
      media.removeEventListener("change", update);
      observer.disconnect();
    };
  }, []);
  const expressiveMotion = lyricMotion && !environmentCalm;

  const lines = useMemo(
    () => buildDisplayLinesWithInterludes(document?.lines ?? []),
    [document],
  );
  const isWordSynced = document?.kind === "word";
  const isTimed = document?.kind === "word" || document?.kind === "line";
  const useRomanizedWords = Boolean(showRomanized && hasNonLatin);

  // Synthesize word timings for line-synced LRC tracks so kinetic typography
  // works natively even when providers only supply line timestamps.
  const synthesizedWordsMap = useMemo(() => {
    const map = new Map<number, LyricWord[]>();
    if (isWordSynced || !isTimed) return map;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.isInterlude) continue;
      const text =
        useRomanizedWords && line.romanized ? line.romanized : line.text;
      if (!text.trim()) continue;
      const nextStart = i + 1 < lines.length ? lines[i + 1].startMs : line.endMs;
      const effectiveEnd = Math.max(
        line.startMs + 600,
        line.endMs > line.startMs ? line.endMs : nextStart,
      );
      const words = synthesizeWordsForLine({
        ...line,
        text,
        endMs: effectiveEnd,
        words: undefined,
      });
      if (words.length > 0) {
        map.set(i, words);
      }
    }
    return map;
  }, [lines, isWordSynced, isTimed, useRomanizedWords]);

  const stageRef = useRef<HTMLElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Map<number, HTMLElement>>(new Map());
  const wordRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const interludeRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const manualScrollTimerRef = useRef<number | null>(null);
  const springRef = useRef<SpringScrollState>({
    rafId: 0,
    position: 0,
    velocity: 0,
    target: 0,
    lastTs: 0,
    active: false,
  });

  const [userScrolling, setUserScrolling] = useState<boolean>(false);

  const activeLineIndex = useLyricsSync({
    lines,
    isWordSynced,
    synthesizedWordsMap,
    stageRef,
    useRomanizedWords,
    expressiveMotion,
    isPlaying,
    enabled: isTimed && lines.length > 0,
    wordRefs,
    interludeRefs,
  });

  const stopSpringScroll = useCallback(() => {
    const spring = springRef.current;
    if (spring.rafId) {
      window.cancelAnimationFrame(spring.rafId);
      spring.rafId = 0;
    }
    spring.active = false;
    spring.velocity = 0;
    spring.lastTs = 0;
  }, []);

  useEffect(() => {
    stopSpringScroll();
    setUserScrolling(false);
    if (manualScrollTimerRef.current !== null) {
      window.clearTimeout(manualScrollTimerRef.current);
      manualScrollTimerRef.current = null;
    }
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTop = 0;
      springRef.current.position = 0;
      springRef.current.target = 0;
    }
  }, [document?.trackKey, stopSpringScroll]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!window.document.hidden) return;
      const spring = springRef.current;
      if (!spring.active) return;
      const target = spring.target;
      stopSpringScroll();
      const container = scrollContainerRef.current;
      if (container) {
        const maxNow = Math.max(0, container.scrollHeight - container.clientHeight);
        const clamped = Math.max(0, Math.min(target, maxNow));
        container.scrollTop = clamped;
        spring.position = clamped;
      }
    };
    window.document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [stopSpringScroll]);

  const scrollToLine = useCallback(
    (lineIdx: number, instant = false) => {
      if (layout !== "split") return;
      const container = scrollContainerRef.current;
      const lineEl = lineRefs.current.get(lineIdx);
      if (!container || !lineEl) return;

      const containerRect = container.getBoundingClientRect();
      const lineRect = lineEl.getBoundingClientRect();
      if (containerRect.height <= 0) return;

      const lineCenterY = lineRect.top + lineRect.height * 0.5;
      const viewportFocalY = containerRect.top + containerRect.height * SPLIT_FOCAL_RATIO;
      const deltaY = lineCenterY - viewportFocalY;
      const rawTarget = container.scrollTop + deltaY;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const clampedTarget = Math.max(0, Math.min(rawTarget, maxScroll));

      if (instant || !expressiveMotion || window.document.hidden) {
        stopSpringScroll();
        container.scrollTop = clampedTarget;
        springRef.current.position = clampedTarget;
        springRef.current.target = clampedTarget;
        return;
      }

      const spring = springRef.current;
      if (!spring.active) {
        spring.position = container.scrollTop;
        spring.velocity = 0;
        spring.lastTs = 0;
      }
      spring.target = clampedTarget;

      if (spring.active) return;
      spring.active = true;

      const step = (ts: number) => {
        const el = scrollContainerRef.current;
        if (!el || !spring.active) {
          stopSpringScroll();
          return;
        }
        if (window.document.hidden) {
          const maxNow = Math.max(0, el.scrollHeight - el.clientHeight);
          const clamped = Math.max(0, Math.min(spring.target, maxNow));
          el.scrollTop = clamped;
          spring.position = clamped;
          stopSpringScroll();
          return;
        }

        if (spring.lastTs === 0) {
          spring.lastTs = ts;
          spring.rafId = window.requestAnimationFrame(step);
          return;
        }

        const dt = Math.min(0.032, Math.max(0.001, (ts - spring.lastTs) / 1000));
        spring.lastTs = ts;

        const displacement = spring.position - spring.target;
        const accel =
          -SPRING_STIFFNESS * displacement - SPRING_DAMPING * spring.velocity;
        spring.velocity += accel * dt;
        spring.position += spring.velocity * dt;

        const maxNow = Math.max(0, el.scrollHeight - el.clientHeight);
        const clampedPos = Math.max(0, Math.min(spring.position, maxNow));
        el.scrollTop = clampedPos;

        if (
          Math.abs(spring.position - spring.target) < SPRING_SETTLE_POS_EPS &&
          Math.abs(spring.velocity) < SPRING_SETTLE_VEL_EPS
        ) {
          el.scrollTop = Math.max(0, Math.min(spring.target, maxNow));
          stopSpringScroll();
          return;
        }

        spring.rafId = window.requestAnimationFrame(step);
      };

      spring.rafId = window.requestAnimationFrame(step);
    },
    [layout, stopSpringScroll, expressiveMotion],
  );

  useEffect(() => {
    if (layout !== "split" || userScrolling || activeLineIndex < 0) return;
    scrollToLine(activeLineIndex);
  }, [activeLineIndex, layout, userScrolling, scrollToLine]);

  useEffect(() => {
    if (layout !== "split" || userScrolling || activeLineIndex < 0) return;
    const rafId = window.requestAnimationFrame(() => {
      scrollToLine(activeLineIndex);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    isIdle,
    fontFamily,
    fontSize,
    showRomanized,
    showTranslated,
    targetLang,
    enrichmentNonce,
    layout,
    userScrolling,
    activeLineIndex,
    scrollToLine,
  ]);

  useEffect(() => {
    if (layout !== "split") return;
    const container = scrollContainerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() => {
      if (userScrolling || activeLineIndex < 0) return;
      scrollToLine(activeLineIndex);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [layout, userScrolling, activeLineIndex, scrollToLine]);

  const handleManualScrollIntent = useCallback(() => {
    stopSpringScroll();
    setUserScrolling(true);
    if (manualScrollTimerRef.current !== null) {
      window.clearTimeout(manualScrollTimerRef.current);
    }
    manualScrollTimerRef.current = window.setTimeout(() => {
      setUserScrolling(false);
      manualScrollTimerRef.current = null;
    }, MANUAL_SCROLL_RESUME_MS);
  }, [stopSpringScroll]);

  useEffect(() => {
    return () => {
      stopSpringScroll();
      if (manualScrollTimerRef.current !== null) {
        window.clearTimeout(manualScrollTimerRef.current);
      }
    };
  }, [stopSpringScroll]);

  function handleRecenter() {
    setUserScrolling(false);
    if (manualScrollTimerRef.current !== null) {
      window.clearTimeout(manualScrollTimerRef.current);
      manualScrollTimerRef.current = null;
    }
    if (activeLineIndex >= 0) {
      scrollToLine(activeLineIndex);
    }
  }

  function handleLineClick(
    line: LyricLine,
    event: MouseEvent<HTMLButtonElement>,
  ) {
    if (event.detail > 0) {
      event.currentTarget.blur();
    }
    if (!canSeek || !isTimed || line.isInterlude) return;
    const rawTarget = line.startMs / 1000;
    const maxSec = duration > 0 ? duration : Math.max(rawTarget, 0);
    const targetSec = Math.min(maxSec, Math.max(0, rawTarget));
    setUserScrolling(event.detail === 0);
    if (manualScrollTimerRef.current !== null) {
      window.clearTimeout(manualScrollTimerRef.current);
      manualScrollTimerRef.current = null;
    }
    onSeek(targetSec);
  }

  function registerWordRef(
    lineIdx: number,
    wordIdx: number,
    el: HTMLSpanElement | null,
  ) {
    const key = `${lineIdx}:${wordIdx}`;
    if (el) {
      wordRefs.current.set(key, el);
    } else {
      wordRefs.current.delete(key);
    }
  }

  function renderTranslation(line: LyricLine, isActive: boolean, inStrip: boolean) {
    if (inStrip && !isActive) return null;

    const translatedText =
      showTranslated && !isSameAsTargetLang
        ? line.translations?.[targetLang] ?? null
        : null;

    if (!translatedText) return null;

    return (
      <span
        className={`lyrics-subtitles${isActive ? " lyrics-subtitles--active" : ""}`}
      >
        <span className="lyrics-subtitle lyrics-subtitle--translated">
          {translatedText}
        </span>
      </span>
    );
  }

  function renderInterludeDots(lineIdx: number, isActive: boolean) {
    return (
      <div
        ref={(el) => {
          if (el) interludeRefs.current.set(lineIdx, el);
          else interludeRefs.current.delete(lineIdx);
        }}
        className={`lyrics-interlude__dots${isActive ? " lyrics-interlude__dots--active" : ""}`}
        aria-hidden="true"
      >
        <span className="lyrics-interlude__dot lyrics-interlude__dot--0" />
        <span className="lyrics-interlude__dot lyrics-interlude__dot--1" />
        <span className="lyrics-interlude__dot lyrics-interlude__dot--2" />
      </div>
    );
  }

  function renderLineContent(
    line: LyricLine,
    lineIdx: number,
    isActive: boolean,
    inStrip: boolean,
  ) {
    if (line.isInterlude) {
      return renderInterludeDots(lineIdx, isActive);
    }

    const useRom = Boolean(
      showRomanized &&
        hasNonLatin &&
        (line.romanized || line.romanizedWords || line.romanizedTimedWords),
    );
    const primaryDisplayText = useRom ? line.romanized || line.text : line.text;
    const isComplexScript = hasComplexLigatureScript(primaryDisplayText);

    const hasNativeTimedRom = Boolean(
      useRom && line.romanizedTimedWords && line.romanizedTimedWords.length > 0,
    );
    const hasAlignedRom = Boolean(
      useRom &&
        line.words &&
        line.romanizedWords &&
        line.romanizedWords.length === line.words.length,
    );

    const synthWords = synthesizedWordsMap.get(lineIdx);
    const activeWordsList = hasNativeTimedRom
      ? line.romanizedTimedWords
      : line.words && line.words.length > 0
        ? line.words
        : synthWords;

    const usingSynthesizedWords = !isWordSynced && Boolean(synthWords && synthWords.length > 0);
    const canRenderWordSpans =
      Boolean(activeWordsList && activeWordsList.length > 0) &&
      (usingSynthesizedWords || !useRom || hasNativeTimedRom || hasAlignedRom);

    const renderWordToken = (
      word: NonNullable<typeof activeWordsList>[number],
      wIdx: number,
    ) => {
      const wordText =
        useRom && !hasNativeTimedRom && !usingSynthesizedWords
          ? (line.romanizedWords?.[wIdx] ?? "")
          : word.text;
      if (!wordText) return null;
      if (!isActive) {
        return (
          <span
            key={`${line.id}-w-${wIdx}-${useRom ? "rom" : "orig"}`}
            className="lyrics-word"
            data-complex-script={isComplexScript ? "true" : undefined}
          >
            {wordText}
          </span>
        );
      }
      return (
        <span
          key={`${line.id}-w-${wIdx}-${useRom ? "rom" : "orig"}`}
          ref={(el) => registerWordRef(lineIdx, wIdx, el)}
          className="lyrics-word"
          data-word-state="upcoming"
          data-complex-script={isComplexScript ? "true" : undefined}
        >
          <span className="lyrics-word__base">{wordText}</span>
          {expressiveMotion && (
            <span className="lyrics-word__fill" aria-hidden="true">
              {wordText}
            </span>
          )}
        </span>
      );
    };

    let primary: ReactNode;
    if (canRenderWordSpans && activeWordsList) {
      const leadEntries: Array<{ word: (typeof activeWordsList)[number]; idx: number }> = [];
      const bgEntries: Array<{ word: (typeof activeWordsList)[number]; idx: number }> = [];
      for (let wIdx = 0; wIdx < activeWordsList.length; wIdx++) {
        const w = activeWordsList[wIdx];
        if (w.isBackground && !line.isBackground) {
          bgEntries.push({ word: w, idx: wIdx });
        } else {
          leadEntries.push({ word: w, idx: wIdx });
        }
      }

      primary = (
        <>
          {leadEntries.length > 0 && (
            <span
              className="lyrics-line__words lyrics-line__lead"
              data-complex-script={isComplexScript ? "true" : undefined}
            >
              {leadEntries.map(({ word, idx }) => renderWordToken(word, idx))}
            </span>
          )}
          {bgEntries.length > 0 && (
            <span
              className="lyrics-line__words lyrics-line__bg"
              data-complex-script={isComplexScript ? "true" : undefined}
            >
              {bgEntries.map(({ word, idx }) => renderWordToken(word, idx))}
            </span>
          )}
        </>
      );
    } else {
      primary = (
        <span
          className="lyrics-line__text"
          data-complex-script={isComplexScript ? "true" : undefined}
        >
          {primaryDisplayText}
        </span>
      );
    }

    return (
      <>
        {primary}
        {renderTranslation(line, isActive, inStrip)}
      </>
    );
  }

  const stripIndices = useMemo(() => {
    if (lines.length === 0) return [];
    const center = activeLineIndex < 0 ? 0 : activeLineIndex;
    const result: Array<{ idx: number; role: "prev" | "active" | "next" }> = [];
    if (center > 0) result.push({ idx: center - 1, role: "prev" });
    result.push({ idx: center, role: activeLineIndex < 0 ? "next" : "active" });
    if (center + 1 < lines.length) {
      result.push({ idx: center + 1, role: "next" });
    }
    return result;
  }, [lines.length, activeLineIndex]);

  const activeKineticIdx = activeLineIndex < 0 ? 0 : activeLineIndex;
  const activeKineticLine = lines[activeKineticIdx];
  const prevKineticLine = activeKineticIdx > 0 ? lines[activeKineticIdx - 1] : undefined;
  const nextKineticLine =
    activeKineticIdx + 1 < lines.length ? lines[activeKineticIdx + 1] : undefined;

  const showUtilityBar =
    status !== "idle" &&
    document?.kind !== "instrumental" &&
    document?.kind !== "not_found";

  const targetLangLabel = LYRICS_TARGET_LANG_LABELS[targetLang] ?? "English";
  const fontStack =
    LYRICS_FONT_FAMILY_META[fontFamily]?.stack ??
    LYRICS_FONT_FAMILY_META.display.stack;

  const romTooltipText = !hasNonLatin
    ? "Already in Latin script"
    : showRomanized
      ? "Show original script"
      : "Romanize lyrics";

  const trTooltipText = isSameAsTargetLang
    ? `Already in ${targetLangLabel}`
    : showTranslated
      ? "Hide translation"
      : `Translate to ${targetLangLabel}`;

  return (
    <section
      ref={stageRef}
      className={`lyrics-stage lyrics-stage--${layout}${isIdle ? " lyrics-stage--idle" : ""}`}
      style={{ "--lyrics-font-family": fontStack } as CSSProperties}
      aria-label="Realtime lyrics"
      data-testid="lyrics-stage"
      data-layout={layout}
      data-font={fontFamily}
      data-size={fontSize}
      data-lyrics-kind={document?.kind ?? status}
      data-motion={expressiveMotion ? "expressive" : "calm"}
    >
      {/* ── Body ─────────────────────────────────────────────── */}
      {status === "loading" ? (
        <div
          className="lyrics-state lyrics-state--loading"
          role="status"
          aria-live="polite"
          aria-label="Loading lyrics"
        >
          <span className="lyrics-skeleton lyrics-skeleton--wide" />
          <span className="lyrics-skeleton lyrics-skeleton--mid" />
          <span className="lyrics-skeleton lyrics-skeleton--short" />
        </div>
      ) : status === "error" ? (
        <div className="lyrics-state" role="status">
          <p className="lyrics-state__title">Couldn&rsquo;t load lyrics</p>
          <p className="lyrics-state__hint">
            Check your connection and try again.
          </p>
          <button
            type="button"
            className="lyrics-action-btn"
            onClick={onRetry}
          >
            Retry
          </button>
        </div>
      ) : document?.kind === "plain" ? (
        <div className="lyrics-plain-wrap">
          <p className="lyrics-plain__caption">Unsynced lyrics</p>
          <div className="lyrics-plain__scroll">
            {(document.plainText || "").split(/\r?\n/).map((row, idx) => (
              <p key={idx} className="lyrics-plain__line">
                {row || "\u00A0"}
              </p>
            ))}
          </div>
        </div>
      ) : layout === "split" ? (
        <div className="lyrics-split-wrap">
          <div
            ref={scrollContainerRef}
            className="lyrics-scroll"
            data-user-scrolling={userScrolling ? "true" : "false"}
            onWheel={handleManualScrollIntent}
            onTouchMove={handleManualScrollIntent}
            onFocus={() => {
              stopSpringScroll();
              setUserScrolling(true);
              if (manualScrollTimerRef.current !== null) {
                window.clearTimeout(manualScrollTimerRef.current);
                manualScrollTimerRef.current = null;
              }
            }}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                handleManualScrollIntent();
              }
            }}
          >
            <div
              className="lyrics-scroll__spacer lyrics-scroll__spacer--top"
              aria-hidden="true"
            />
            {lines.map((line, idx) => {
              const isActive = idx === activeLineIndex;
              const isPast = activeLineIndex >= 0 && idx < activeLineIndex;
              const distance =
                activeLineIndex >= 0 ? Math.abs(idx - activeLineIndex) : idx;
              const clampedDistance = Math.min(distance, 4);
              const staggerMs = isActive ? 0 : Math.min(clampedDistance * 22, 88);

              if (line.isInterlude) {
                return (
                  <div
                    key={line.id}
                    ref={(el) => {
                      if (el) lineRefs.current.set(idx, el);
                      else lineRefs.current.delete(idx);
                    }}
                    className={[
                      "lyrics-interlude",
                      isActive ? "lyrics-interlude--active" : "",
                      isPast ? "lyrics-interlude--past" : "lyrics-interlude--upcoming",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    aria-hidden={!isActive}
                  >
                    {renderInterludeDots(idx, isActive)}
                  </div>
                );
              }

              const accessibleText =
                showRomanized && hasNonLatin && line.romanized
                  ? line.romanized
                  : line.text;

              return (
                <button
                  key={line.id}
                  ref={(el) => {
                    if (el) lineRefs.current.set(idx, el);
                    else lineRefs.current.delete(idx);
                  }}
                  type="button"
                  disabled={!canSeek}
                  className={[
                    "lyrics-line",
                    isActive ? "lyrics-line--active" : "",
                    isPast ? "lyrics-line--past" : "lyrics-line--upcoming",
                    line.singer === "secondary" ? "lyrics-line--secondary" : "",
                    line.isBackground ? "lyrics-line--background" : "",
                    canSeek ? "lyrics-line--seekable" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  style={{ "--line-stagger": `${staggerMs}ms` } as CSSProperties}
                  data-distance={clampedDistance}
                  aria-current={isActive ? "true" : undefined}
                  aria-label={
                    `${canSeek ? `Seek to ${formatTimestampMs(line.startMs)}: ` : ""}${accessibleText}${
                      showTranslated && !isSameAsTargetLang && line.translations?.[targetLang]
                        ? `. ${targetLangLabel}: ${line.translations[targetLang]}`
                        : ""
                    }`
                  }
                  onClick={(event) => handleLineClick(line, event)}
                >
                  <span className="lyrics-line__body">
                    {renderLineContent(line, idx, isActive, false)}
                  </span>
                  {canSeek && (
                    <span className="lyrics-line__time" aria-hidden="true">
                      {formatTimestampMs(line.startMs)}
                    </span>
                  )}
                </button>
              );
            })}
            <div
              className="lyrics-scroll__spacer lyrics-scroll__spacer--bottom"
              aria-hidden="true"
            />
          </div>

          <AnimatePresence>
            {userScrolling && !isIdle && (
              <motion.div
                className="lyrics-recenter-wrap"
                initial={expressiveMotion ? { opacity: 0, y: 6, scale: 0.96 } : false}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={expressiveMotion ? { opacity: 0, y: 6, scale: 0.96 } : { opacity: 0 }}
                transition={{ duration: expressiveMotion ? 0.22 : 0, ease: [0.16, 1, 0.3, 1] }}
              >
                <Tooltip side="top">
                  <TooltipTrigger>
                    <button
                      type="button"
                      className="lyrics-recenter"
                      onClick={handleRecenter}
                    >
                      Recenter
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Return to active lyric</TooltipContent>
                </Tooltip>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : layout === "kinetic" ? (
        /* ── Kinetic Poster Mode (sculptural editorial typography in motion) ── */
        <div className="lyrics-kinetic" aria-live="off">
          {/* Oversized background echo typography */}
          {activeKineticLine && !activeKineticLine.isInterlude && (
            <div className="lyrics-kinetic__echo" aria-hidden="true">
              {useRomanizedWords && activeKineticLine.romanized
                ? activeKineticLine.romanized
                : activeKineticLine.text}
            </div>
          )}

          {/* Previous whisper line */}
          <div className="lyrics-kinetic__whisper lyrics-kinetic__whisper--prev">
            {prevKineticLine && !prevKineticLine.isInterlude && (
              <span>
                {useRomanizedWords && prevKineticLine.romanized
                  ? prevKineticLine.romanized
                  : prevKineticLine.text}
              </span>
            )}
          </div>

          {/* Center hero kinetic line with directional mask & spring punch */}
          <div className="lyrics-kinetic__hero-wrap">
            <AnimatePresence mode="wait" initial={false}>
              {activeKineticLine && (
                <motion.button
                  key={activeKineticLine.id}
                  type="button"
                  disabled={!canSeek || activeKineticLine.isInterlude}
                  className={[
                    "lyrics-kinetic__hero",
                    canSeek && !activeKineticLine.isInterlude ? "lyrics-line--seekable" : "",
                    activeKineticLine.isBackground ? "lyrics-kinetic__hero--bg" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  initial={
                    expressiveMotion
                      ? {
                          opacity: 0,
                          y: 26,
                          scale: 0.92,
                          filter: "blur(6px)",
                        }
                      : false
                  }
                  animate={{
                    opacity: 1,
                    y: 0,
                    scale: 1,
                    filter: "blur(0px)",
                  }}
                  exit={
                    expressiveMotion
                      ? {
                          opacity: 0,
                          y: -22,
                          scale: 1.04,
                          filter: "blur(5px)",
                        }
                      : { opacity: 0 }
                  }
                  transition={
                    expressiveMotion
                      ? {
                          type: "spring",
                          stiffness: 240,
                          damping: 26,
                          mass: 0.85,
                        }
                      : { duration: 0 }
                  }
                  onClick={(event) => handleLineClick(activeKineticLine, event)}
                >
                  {(() => {
                    if (activeKineticLine.isInterlude) {
                      return renderLineContent(activeKineticLine, activeKineticIdx, true, true);
                    }
                    const displayText =
                      useRomanizedWords && activeKineticLine.romanized
                        ? activeKineticLine.romanized
                        : activeKineticLine.text;
                    if (hasComplexLigatureScript(displayText)) {
                      return renderLineContent(activeKineticLine, activeKineticIdx, true, true);
                    }
                    const rawWords = displayText.trim().split(/\s+/).filter(Boolean);
                    if (rawWords.length <= 1) {
                      return renderLineContent(activeKineticLine, activeKineticIdx, true, true);
                    }
                    // Pick the most prominent emphasis word (longest word >= 4 chars, preferring later cadence)
                    let emphasisIdx = -1;
                    let bestScore = 0;
                    rawWords.forEach((w, i) => {
                      const cleanLen = w.replace(/[^a-zA-Z0-9]/g, "").length;
                      const score = cleanLen + (i === rawWords.length - 1 ? 1.4 : 0);
                      if (cleanLen >= 4 && score >= bestScore) {
                        bestScore = score;
                        emphasisIdx = i;
                      }
                    });
                    const wordsData =
                      activeKineticLine.words && activeKineticLine.words.length > 0
                        ? activeKineticLine.words
                        : synthesizedWordsMap.get(activeKineticIdx);
                    const tokens = wordsData && wordsData.length === rawWords.length
                      ? wordsData.map((w) => w.text)
                      : rawWords;

                    return (
                      <span className="lyrics-kinetic__choreo">
                        {tokens.map((wordText, wIdx) => {
                          const isEmphasis = wIdx === emphasisIdx;
                          const isWideAccent = !isEmphasis && wIdx === 0 && tokens.length >= 4;
                          const wordClass = [
                            "lyrics-kinetic__word",
                            isEmphasis ? "lyrics-kinetic__word--editorial" : "",
                            isWideAccent ? "lyrics-kinetic__word--wide" : "",
                            wordsData ? "lyrics-word" : "",
                          ]
                            .filter(Boolean)
                            .join(" ");
                          return (
                            <motion.span
                              key={`${activeKineticLine.id}-kw-${wIdx}`}
                              ref={(el) => {
                                const key = `${activeKineticIdx}:${wIdx}`;
                                if (el) wordRefs.current.set(key, el);
                                else wordRefs.current.delete(key);
                              }}
                              className={wordClass}
                              initial={
                                expressiveMotion
                                  ? {
                                      opacity: 0,
                                      y: isEmphasis ? 38 : 26,
                                      rotateX: -32,
                                      scale: isEmphasis ? 0.84 : 0.92,
                                    }
                                  : false
                              }
                              animate={{
                                opacity: 1,
                                y: 0,
                                rotateX: 0,
                                scale: 1,
                              }}
                              transition={
                                expressiveMotion
                                  ? {
                                      type: "spring",
                                      stiffness: isEmphasis ? 310 : 360,
                                      damping: isEmphasis ? 22 : 26,
                                      delay: Math.min(wIdx * 0.036, 0.34),
                                    }
                                  : { duration: 0 }
                              }
                            >
                              {wordText}
                            </motion.span>
                          );
                        })}
                        {showTranslated &&
                          !isSameAsTargetLang &&
                          activeKineticLine.translations?.[targetLang] && (
                            <span className="lyrics-kinetic__translation">
                              {activeKineticLine.translations[targetLang]}
                            </span>
                          )}
                      </span>
                    );
                  })()}
                </motion.button>
              )}
            </AnimatePresence>
          </div>

          {/* Upcoming preview whisper line */}
          <div className="lyrics-kinetic__whisper lyrics-kinetic__whisper--next">
            {nextKineticLine && !nextKineticLine.isInterlude && (
              <span>
                {useRomanizedWords && nextKineticLine.romanized
                  ? nextKineticLine.romanized
                  : nextKineticLine.text}
              </span>
            )}
          </div>
        </div>
      ) : (
        /* ── Compact Strip (2–3 line focused stage with fluid spring glide) ── */
        <div className="lyrics-strip" aria-live="off">
          <AnimatePresence mode="popLayout" initial={false}>
            {stripIndices.map(({ idx, role }) => {
              const line = lines[idx];
              if (!line) return null;
              const isActive = role === "active";

              if (line.isInterlude) {
                return (
                  <motion.div
                    key={line.id}
                    layout={expressiveMotion ? "position" : false}
                    initial={expressiveMotion ? { opacity: 0, scale: 0.9 } : false}
                    animate={{ opacity: isActive ? 1 : 0.35, scale: 1 }}
                    exit={expressiveMotion ? { opacity: 0, scale: 0.9 } : { opacity: 0 }}
                    transition={{ duration: expressiveMotion ? 0.32 : 0, ease: [0.22, 1, 0.36, 1] }}
                    className={`lyrics-strip__interlude${isActive ? " lyrics-interlude--active" : ""}`}
                  >
                    {renderInterludeDots(idx, isActive)}
                  </motion.div>
                );
              }

              const accessibleText =
                showRomanized && hasNonLatin && line.romanized
                  ? line.romanized
                  : line.text;

              return (
                <motion.button
                  key={line.id}
                  layout={expressiveMotion ? "position" : false}
                  type="button"
                  disabled={!canSeek}
                  initial={
                    expressiveMotion
                      ? {
                          opacity: 0,
                          y: role === "prev" ? -12 : 14,
                          scale: 0.96,
                        }
                      : false
                  }
                  animate={{
                    opacity: isActive ? 1 : role === "prev" ? 0.76 : 0.86,
                    y: 0,
                    scale: 1,
                  }}
                  exit={
                    expressiveMotion
                      ? {
                          opacity: 0,
                          y: role === "prev" ? -14 : 12,
                          scale: 0.96,
                        }
                      : { opacity: 0 }
                  }
                  transition={
                    expressiveMotion
                      ? {
                          layout: { type: "spring", stiffness: 260, damping: 28 },
                          opacity: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
                          y: { duration: 0.42, ease: [0.22, 1, 0.36, 1] },
                          scale: { duration: 0.36, ease: [0.22, 1, 0.36, 1] },
                        }
                      : { duration: 0 }
                  }
                  className={[
                    "lyrics-strip__line",
                    `lyrics-strip__line--${role}`,
                    line.isBackground ? "lyrics-line--background" : "",
                    canSeek ? "lyrics-line--seekable" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  aria-current={isActive ? "true" : undefined}
                  aria-label={
                    `${canSeek ? `Seek to ${formatTimestampMs(line.startMs)}: ` : ""}${accessibleText}${
                      showTranslated && !isSameAsTargetLang && line.translations?.[targetLang]
                        ? `. ${targetLangLabel}: ${line.translations[targetLang]}`
                        : ""
                    }`
                  }
                  onClick={(event) => handleLineClick(line, event)}
                >
                  {renderLineContent(line, idx, isActive, true)}
                </motion.button>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* ── Ghostly Utility Strip (fades out on Lean-Back idle) ── */}
      {showUtilityBar && (
        <div
          className={`lyrics-utility${isIdle ? " lyrics-utility--hidden" : ""}`}
          role="toolbar"
          aria-label="Lyrics controls"
        >
          <div className="lyrics-utility__group" role="group" aria-label="Lyrics layout">
            <Tooltip side="top">
              <TooltipTrigger>
                <button
                  type="button"
                  className={`lyrics-utility__btn${layout === "split" ? " lyrics-utility__btn--active" : ""}`}
                  aria-pressed={layout === "split"}
                  onClick={() => onLayoutChange("split")}
                >
                  Split
                </button>
              </TooltipTrigger>
              <TooltipContent>
                Split View <Kbd>K</Kbd>
              </TooltipContent>
            </Tooltip>

            <Tooltip side="top">
              <TooltipTrigger>
                <button
                  type="button"
                  className={`lyrics-utility__btn${layout === "strip" ? " lyrics-utility__btn--active" : ""}`}
                  aria-pressed={layout === "strip"}
                  onClick={() => onLayoutChange("strip")}
                >
                  Strip
                </button>
              </TooltipTrigger>
              <TooltipContent>
                Compact Strip <Kbd>K</Kbd>
              </TooltipContent>
            </Tooltip>

            <Tooltip side="top">
              <TooltipTrigger>
                <button
                  type="button"
                  className={`lyrics-utility__btn${layout === "kinetic" ? " lyrics-utility__btn--active" : ""}`}
                  aria-pressed={layout === "kinetic"}
                  onClick={() => onLayoutChange("kinetic")}
                >
                  Kinetic
                </button>
              </TooltipTrigger>
              <TooltipContent>
                Kinetic Poster <Kbd>K</Kbd>
              </TooltipContent>
            </Tooltip>
          </div>

          {isTimed && (
            <>
              <span className="lyrics-utility__sep" aria-hidden="true">
                ·
              </span>
              <div
                className="lyrics-utility__group"
                role="group"
                aria-label="Lyrics language aids"
              >
                <Tooltip side="top">
                  <TooltipTrigger>
                    <button
                      type="button"
                      className={[
                        "lyrics-utility__btn",
                        showRomanized && hasNonLatin
                          ? "lyrics-utility__btn--active"
                          : "",
                        !hasNonLatin ? "lyrics-utility__btn--muted" : "",
                        isEnriching && showRomanized && hasNonLatin
                          ? "lyrics-utility__btn--loading"
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      aria-pressed={showRomanized}
                      aria-label={romTooltipText}
                      onClick={onToggleRomanized}
                    >
                      Rom
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {romTooltipText} {hasNonLatin ? <Kbd>R</Kbd> : null}
                  </TooltipContent>
                </Tooltip>

                <Tooltip side="top">
                  <TooltipTrigger>
                    <button
                      type="button"
                      className={[
                        "lyrics-utility__btn",
                        showTranslated && !isSameAsTargetLang
                          ? "lyrics-utility__btn--active"
                          : "",
                        isSameAsTargetLang ? "lyrics-utility__btn--muted" : "",
                        isEnriching && showTranslated && !isSameAsTargetLang
                          ? "lyrics-utility__btn--loading"
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      aria-pressed={showTranslated}
                      aria-label={trTooltipText}
                      onClick={onToggleTranslated}
                    >
                      Tr
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {trTooltipText}{" "}
                    {!isSameAsTargetLang ? <Kbd>Shift T</Kbd> : null}
                  </TooltipContent>
                </Tooltip>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
