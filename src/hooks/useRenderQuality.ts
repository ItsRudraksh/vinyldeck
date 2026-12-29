// src/hooks/useRenderQuality.ts
// Resolves effective render quality ("eco" | "full") from settings.renderQuality,
// low-end hardware hints, and a single bounded RAF frame-interval probe while
// visible and playing. Applies data-quality and data-visibility to <html>.

import { useEffect, useMemo, useRef, useState } from "react";
import { selectIsPlaying, useVinylDeckStore } from "../lib/playback/store";
import type { RenderQuality } from "../lib/settings/types";

export type EffectiveRenderQuality = "eco" | "full";

export interface HardwareHints {
  hardwareConcurrency?: number | null;
  deviceMemory?: number | null;
}

export const LOW_HARDWARE_CONCURRENCY = 4;
export const LOW_DEVICE_MEMORY_GB = 4;
export const SLOW_FRAME_THRESHOLD_MS = 28;
export const MIN_SAMPLE_INTERVAL_MS = 4;
export const MAX_SAMPLE_INTERVAL_MS = 250;
export const MIN_DECISION_SAMPLES = 12;
export const MAX_AUTO_PROBE_SAMPLES = 24;
export const SUSTAINED_SLOW_STREAK = 8;
export const SUSTAINED_SLOW_RATIO = 0.6;
export const MAX_AUTO_PROBE_CALLBACKS = MAX_AUTO_PROBE_SAMPLES * 2;

export function readHardwareHints(): HardwareHints {
  if (typeof navigator === "undefined") return {};
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    hardwareConcurrency:
      typeof nav.hardwareConcurrency === "number"
        ? nav.hardwareConcurrency
        : undefined,
    deviceMemory:
      typeof nav.deviceMemory === "number" ? nav.deviceMemory : undefined,
  };
}

export function isLowEndHardware(
  hints: HardwareHints = readHardwareHints(),
): boolean {
  const { hardwareConcurrency, deviceMemory } = hints;
  if (
    typeof hardwareConcurrency === "number" &&
    Number.isFinite(hardwareConcurrency) &&
    hardwareConcurrency > 0 &&
    hardwareConcurrency <= LOW_HARDWARE_CONCURRENCY
  ) {
    return true;
  }
  if (
    typeof deviceMemory === "number" &&
    Number.isFinite(deviceMemory) &&
    deviceMemory > 0 &&
    deviceMemory <= LOW_DEVICE_MEMORY_GB
  ) {
    return true;
  }
  return false;
}

export function isSustainedSlowFrames(samples: readonly number[]): boolean {
  if (samples.length < MIN_DECISION_SAMPLES) return false;

  let slowCount = 0;
  let streak = 0;
  let maxStreak = 0;

  for (const dt of samples) {
    if (dt >= SLOW_FRAME_THRESHOLD_MS) {
      slowCount += 1;
      streak += 1;
      if (streak > maxStreak) maxStreak = streak;
    } else {
      streak = 0;
    }
  }

  if (maxStreak >= SUSTAINED_SLOW_STREAK) return true;
  return slowCount / samples.length >= SUSTAINED_SLOW_RATIO;
}

export function resolveEffectiveRenderQuality(
  setting: RenderQuality,
  hints: HardwareHints = readHardwareHints(),
  autoSampleResult: EffectiveRenderQuality | null = null,
): EffectiveRenderQuality {
  if (setting === "eco" || setting === "full") return setting;
  if (isLowEndHardware(hints)) return "eco";
  return autoSampleResult ?? "full";
}

export function applyRenderQuality(quality: EffectiveRenderQuality): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-quality", quality);
}

export interface AutoQualityProbeOptions {
  requestFrame?: (callback: FrameRequestCallback) => number;
  cancelFrame?: (handle: number) => void;
  isHidden?: () => boolean;
  onComplete: (result: EffectiveRenderQuality) => void;
}

export interface AutoQualityProbe {
  start: () => void;
  pause: () => void;
  cancel: () => void;
  isDone: () => boolean;
  isRunning: () => boolean;
  getSampleCount: () => number;
}

export function createAutoQualityProbe({
  requestFrame = (callback) => window.requestAnimationFrame(callback),
  cancelFrame = (handle) => window.cancelAnimationFrame(handle),
  isHidden = () => typeof document !== "undefined" && document.hidden,
  onComplete,
}: AutoQualityProbeOptions): AutoQualityProbe {
  let rafId: number | null = null;
  let lastTimestamp: number | null = null;
  let done = false;
  let cancelled = false;
  let callbackCount = 0;
  const samples: number[] = [];

  function clearFrame() {
    if (rafId !== null) {
      cancelFrame(rafId);
      rafId = null;
    }
    lastTimestamp = null;
  }

  function finish(result: EffectiveRenderQuality) {
    if (done || cancelled) return;
    done = true;
    clearFrame();
    onComplete(result);
  }

  function tick(timestamp: number) {
    rafId = null;
    if (done || cancelled) return;
    if (isHidden()) {
      lastTimestamp = null;
      return;
    }

    if (lastTimestamp === null) {
      lastTimestamp = timestamp;
      rafId = requestFrame(tick);
      return;
    }

    const delta = timestamp - lastTimestamp;
    lastTimestamp = timestamp;
    callbackCount += 1;

    if (delta >= MIN_SAMPLE_INTERVAL_MS && delta <= MAX_SAMPLE_INTERVAL_MS) {
      samples.push(delta);

      if (
        samples.length >= MIN_DECISION_SAMPLES &&
        isSustainedSlowFrames(samples)
      ) {
        finish("eco");
        return;
      }

      if (samples.length >= MAX_AUTO_PROBE_SAMPLES) {
        finish(isSustainedSlowFrames(samples) ? "eco" : "full");
        return;
      }
    }

    if (callbackCount >= MAX_AUTO_PROBE_CALLBACKS) {
      finish(isSustainedSlowFrames(samples) ? "eco" : "full");
      return;
    }

    rafId = requestFrame(tick);
  }

  return {
    start() {
      if (done || cancelled || rafId !== null || isHidden()) return;
      lastTimestamp = null;
      rafId = requestFrame(tick);
    },
    pause() {
      clearFrame();
    },
    cancel() {
      cancelled = true;
      clearFrame();
    },
    isDone() {
      return done;
    },
    isRunning() {
      return rafId !== null;
    },
    getSampleCount() {
      return samples.length;
    },
  };
}

export function useRenderQuality(): EffectiveRenderQuality {
  const renderQuality = useVinylDeckStore(
    (s) => s.settings.renderQuality ?? "auto",
  );
  const isPlaying = useVinylDeckStore(selectIsPlaying);
  const lowEndHardware = useMemo(() => isLowEndHardware(), []);
  const [autoSampleQuality, setAutoSampleQuality] =
    useState<EffectiveRenderQuality | null>(null);
  const probeCompletedRef = useRef(false);

  const effectiveQuality: EffectiveRenderQuality =
    renderQuality === "eco" || renderQuality === "full"
      ? renderQuality
      : lowEndHardware
        ? "eco"
        : (autoSampleQuality ?? "full");

  useEffect(() => {
    applyRenderQuality(effectiveQuality);
  }, [effectiveQuality]);

  useEffect(() => {
    if (typeof document === "undefined") return;

    function syncVisibilityAttribute() {
      document.documentElement.setAttribute(
        "data-visibility",
        document.hidden ? "hidden" : "visible",
      );
    }

    syncVisibilityAttribute();
    document.addEventListener("visibilitychange", syncVisibilityAttribute);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibilityAttribute);
      document.documentElement.removeAttribute("data-visibility");
    };
  }, []);

  useEffect(() => {
    if (renderQuality !== "auto") {
      probeCompletedRef.current = false;
      setAutoSampleQuality(null);
      return;
    }

    if (lowEndHardware || probeCompletedRef.current || !isPlaying) {
      return;
    }

    if (typeof document === "undefined") return;

    const probe = createAutoQualityProbe({
      onComplete: (result) => {
        probeCompletedRef.current = true;
        setAutoSampleQuality(result);
      },
    });

    function handleVisibilityChange() {
      if (document.hidden) {
        probe.pause();
      } else {
        probe.start();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    if (!document.hidden) {
      probe.start();
    }

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      probe.cancel();
    };
  }, [renderQuality, lowEndHardware, isPlaying]);

  return effectiveQuality;
}
