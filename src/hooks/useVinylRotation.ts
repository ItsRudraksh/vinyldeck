// src/hooks/useVinylRotation.ts
// Material-coupled physical rotation engine:
// Reads the active PhysicalDiscProfile (mass, inertia, spin-up torque, coast-down,
// skip impulse scale, and wobble signature) so heavy 950g Veined Marble feels weighty
// while a 16g Holographic CD-R snaps to speed.

import { useEffect, useRef } from "react";
import type { TrackChangeDirection } from "../lib/trackTransition/types";
import type { VinylPressing } from "../lib/vinyl/pressingEngine";
import { getAppliedVinylPressing } from "../lib/themes/applier";

const REFERENCE_FRAME_MS = 1000 / 60;
const ECO_FRAME_INTERVAL_MS = 30;
const MAX_FRAME_DELTA_MS = 50;
const SKIP_DECAY_PER_FRAME = 0.88;
const VELOCITY_EPSILON = 0.0001;
const SKIP_EPSILON = 0.0005;

function isEcoQuality(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.getAttribute("data-quality") === "eco"
  );
}

function readCurrentTimeMs(animation: Animation): number {
  const raw = animation.currentTime;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (raw && typeof raw === "object" && "value" in raw) {
    const value = Number((raw as { value: unknown }).value);
    return Number.isFinite(value) ? value : 0;
  }
  return 0;
}

interface ActiveWaapiSpin {
  anim: Animation;
  disc: HTMLElement;
  startAngle: number;
  durationMs: number;
  degreesPerMs: number;
}

export interface VinylRotationFrame {
  rotation: number;
  velocity: number;
  deltaMs: number;
}

interface UseVinylRotationOptions {
  isPlaying: boolean;
  rpm?: number;
  skipDirection?: TrackChangeDirection;
  skipNonce?: number;
  onFrame?: (frame: VinylRotationFrame) => void;
}

export function useVinylRotation({
  isPlaying,
  rpm = 33.33,
  skipDirection = "unknown",
  skipNonce = 0,
  onFrame,
}: UseVinylRotationOptions): void {
  const rafRef = useRef<number | null>(null);
  const discElRef = useRef<HTMLElement | null>(null);
  const waapiRef = useRef<ActiveWaapiSpin | null>(null);
  const discObserverRef = useRef<MutationObserver | null>(null);
  const rotationRef = useRef<number>(0);
  const velocityRef = useRef<number>(0);
  const lastTimestampRef = useRef<number | null>(null);
  const targetVelocityRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const skipImpulseRef = useRef<number>(0);
  const lastSkipNonceRef = useRef<number>(skipNonce);
  const onFrameRef = useRef<typeof onFrame>(onFrame);

  // Material-coupled physics parameters (updated live on pressing change)
  const physicsRef = useRef({
    spinUpLerp: 0.064,
    coastDownLerp: 0.02,
    skipImpulseScale: 1.0,
  });

  const degreesPerMs =
    Number.isFinite(rpm) && rpm > 0 ? (rpm / 60) * (360 / 1000) : 0;
  const hasOnFrame = Boolean(onFrame);

  useEffect(() => {
    onFrameRef.current = onFrame;
  }, [onFrame]);

  useEffect(() => {
    const applyProfile = (pressing: VinylPressing | null) => {
      if (!pressing) return;
      physicsRef.current = {
        spinUpLerp: pressing.physics.spinUpLerp,
        coastDownLerp: pressing.physics.coastDownLerp,
        skipImpulseScale: pressing.physics.skipImpulseScale,
      };
    };

    applyProfile(getAppliedVinylPressing());

    const handlePressing = (event: Event) => {
      applyProfile((event as CustomEvent<VinylPressing | null>).detail);
    };

    window.addEventListener("vinyldeck:vinyl-pressing", handlePressing);
    return () =>
      window.removeEventListener("vinyldeck:vinyl-pressing", handlePressing);
  }, []);

  function getDiscElement(): HTMLElement | null {
    const cached = discElRef.current;
    if (cached && cached.isConnected) return cached;
    if (typeof document === "undefined") return null;
    const found = document.getElementById("vinyl-disc");
    discElRef.current = found;
    return found;
  }

  function disconnectDiscObserver() {
    if (discObserverRef.current) {
      discObserverRef.current.disconnect();
      discObserverRef.current = null;
    }
  }

  function observeDiscParent(disc: HTMLElement) {
    disconnectDiscObserver();
    if (typeof MutationObserver === "undefined") return;
    const parent = disc.parentElement;
    if (!parent) return;
    const observer = new MutationObserver(() => {
      syncDiscElement();
    });
    observer.observe(parent, { childList: true });
    discObserverRef.current = observer;
  }

  function cancelWaapi(preserveAngle: boolean) {
    const active = waapiRef.current;
    if (!active) return;
    waapiRef.current = null;
    disconnectDiscObserver();

    if (preserveAngle) {
      const currentTimeMs = readCurrentTimeMs(active.anim);
      const elapsedRevs =
        active.durationMs > 0 ? currentTimeMs / active.durationMs : 0;
      const nextAngle = (active.startAngle + elapsedRevs * 360) % 360;
      rotationRef.current = Number.isFinite(nextAngle) ? nextAngle : 0;
      velocityRef.current = active.degreesPerMs;

      if (active.disc.isConnected) {
        active.disc.style.transform = `rotate3d(0, 0, 1, ${rotationRef.current.toFixed(3)}deg)`;
      }
    }

    try {
      active.anim.cancel();
    } catch {
      // Ignore cancellation errors on detached elements.
    }
  }

  function stopLoop() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastTimestampRef.current = null;
  }

  function wakeLoop() {
    if (typeof document !== "undefined" && document.hidden) return;
    if (waapiRef.current) return;
    if (rafRef.current === null) {
      lastTimestampRef.current = null;
      rafRef.current = requestAnimationFrame(tick);
    }
  }

  function isSettledForWaapi(): boolean {
    if (!isPlayingRef.current) return false;
    if (isEcoQuality()) return false;
    if (onFrameRef.current) return false;
    if (typeof document !== "undefined" && document.hidden) return false;
    const target = targetVelocityRef.current;
    if (!Number.isFinite(target) || target <= 0) return false;
    if (skipImpulseRef.current !== 0) return false;
    const settleThreshold = Math.max(VELOCITY_EPSILON, target * 0.001);
    return Math.abs(velocityRef.current - target) <= settleThreshold;
  }

  function trySettleToWaapi(): boolean {
    if (waapiRef.current) return true;
    if (!isSettledForWaapi()) return false;

    const disc = getDiscElement();
    if (!disc || typeof disc.animate !== "function") return false;

    const target = targetVelocityRef.current;
    const durationMs = 360 / target;
    if (!Number.isFinite(durationMs) || durationMs <= 0) return false;

    const rawStart = Number(rotationRef.current.toFixed(3));
    const startAngle =
      Object.is(rawStart, -0) || !Number.isFinite(rawStart) ? 0 : rawStart;
    const endAngle = startAngle + 360;
    const startTransform = `rotate3d(0, 0, 1, ${startAngle.toFixed(3)}deg)`;
    const endTransform = `rotate3d(0, 0, 1, ${endAngle.toFixed(3)}deg)`;

    disc.style.transform = startTransform;

    let anim: Animation;
    try {
      anim = disc.animate(
        [{ transform: startTransform }, { transform: endTransform }],
        {
          duration: durationMs,
          iterations: Infinity,
          easing: "linear",
        },
      );
    } catch {
      return false;
    }

    if (!anim || typeof anim.cancel !== "function") {
      return false;
    }

    velocityRef.current = target;
    waapiRef.current = {
      anim,
      disc,
      startAngle,
      durationMs,
      degreesPerMs: target,
    };
    observeDiscParent(disc);
    stopLoop();
    return true;
  }

  function syncDiscElement() {
    const active = waapiRef.current;
    if (!active) {
      if (rafRef.current === null && rotationRef.current !== 0 && !onFrameRef.current) {
        const currentDisc = getDiscElement();
        if (currentDisc && !currentDisc.style.transform) {
          currentDisc.style.transform = `rotate3d(0, 0, 1, ${rotationRef.current.toFixed(3)}deg)`;
        }
      }
      return;
    }

    const currentDisc = getDiscElement();
    const state = active.anim.playState;
    const animStopped = state === "idle" || state === "finished";
    if (
      currentDisc === active.disc &&
      active.disc.isConnected &&
      !animStopped
    ) {
      return;
    }

    cancelWaapi(true);

    if (typeof document !== "undefined" && document.hidden) return;
    if (trySettleToWaapi()) return;

    if (
      isPlayingRef.current ||
      Math.abs(velocityRef.current) > VELOCITY_EPSILON ||
      Math.abs(skipImpulseRef.current) > SKIP_EPSILON
    ) {
      wakeLoop();
    }
  }

  function applyFrame(delta: number) {
    const frames = delta / REFERENCE_FRAME_MS;
    const target = targetVelocityRef.current;
    const current = velocityRef.current;
    const { spinUpLerp, coastDownLerp } = physicsRef.current;
    const baseLerp = target > current ? spinUpLerp : coastDownLerp;
    const lerpFactor = 1 - Math.pow(1 - baseLerp, frames);
    velocityRef.current = current + (target - current) * lerpFactor;
    skipImpulseRef.current *= Math.pow(SKIP_DECAY_PER_FRAME, frames);
    if (Math.abs(skipImpulseRef.current) < SKIP_EPSILON) {
      skipImpulseRef.current = 0;
    }
    rotationRef.current =
      (rotationRef.current +
        (velocityRef.current + skipImpulseRef.current) * delta) %
      360;

    // When WebGL2 PBR canvas is active, rotation happens inside the shader so
    // screen-space studio lighting & mouse reflections stay locked in world space!
    const disc = getDiscElement();
    if (disc) {
      if (onFrameRef.current) {
        if (disc.style.transform) disc.style.transform = "";
      } else {
        disc.style.transform = `rotate3d(0, 0, 1, ${rotationRef.current.toFixed(3)}deg)`;
      }
    }

    onFrameRef.current?.({
      rotation: rotationRef.current,
      velocity: velocityRef.current + skipImpulseRef.current,
      deltaMs: delta,
    });
  }

  function tick(timestamp: number) {
    rafRef.current = null;

    if (typeof document !== "undefined" && document.hidden) {
      lastTimestampRef.current = null;
      return;
    }

    if (lastTimestampRef.current === null) {
      lastTimestampRef.current = timestamp;
      applyFrame(0);
    } else {
      const elapsed = timestamp - lastTimestampRef.current;
      if (isEcoQuality() && elapsed >= 0 && elapsed < ECO_FRAME_INTERVAL_MS) {
        if (rafRef.current === null) {
          rafRef.current = requestAnimationFrame(tick);
        }
        return;
      }

      const delta = Math.min(Math.max(elapsed, 0), MAX_FRAME_DELTA_MS);
      lastTimestampRef.current = timestamp;
      applyFrame(delta);
    }

    if (trySettleToWaapi()) return;

    if (
      Math.abs(velocityRef.current) < VELOCITY_EPSILON &&
      Math.abs(skipImpulseRef.current) < SKIP_EPSILON &&
      !isPlayingRef.current
    ) {
      stopLoop();
      return;
    }

    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(tick);
    }
  }

  useEffect(() => {
    if (typeof document === "undefined") return;

    function handleVisibilityChange() {
      if (document.hidden) {
        cancelWaapi(true);
        stopLoop();
      } else if (trySettleToWaapi()) {
        return;
      } else if (
        isPlayingRef.current ||
        Math.abs(velocityRef.current) > VELOCITY_EPSILON ||
        Math.abs(skipImpulseRef.current) > SKIP_EPSILON
      ) {
        wakeLoop();
      }
    }

    function handleQualityChange() {
      if (isEcoQuality()) {
        if (waapiRef.current) {
          cancelWaapi(true);
          if (
            !document.hidden &&
            (isPlayingRef.current ||
              Math.abs(velocityRef.current) > VELOCITY_EPSILON ||
              Math.abs(skipImpulseRef.current) > SKIP_EPSILON)
          ) {
            wakeLoop();
          }
        }
        return;
      }

      if (trySettleToWaapi()) return;

      if (
        !document.hidden &&
        (isPlayingRef.current ||
          Math.abs(velocityRef.current) > VELOCITY_EPSILON ||
          Math.abs(skipImpulseRef.current) > SKIP_EPSILON)
      ) {
        wakeLoop();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    const qualityObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(handleQualityChange)
        : null;
    qualityObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-quality"],
    });

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      qualityObserver?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (hasOnFrame) {
      if (waapiRef.current) cancelWaapi(true);
      if (
        typeof document !== "undefined" &&
        !document.hidden &&
        (isPlayingRef.current ||
          Math.abs(velocityRef.current) > VELOCITY_EPSILON ||
          Math.abs(skipImpulseRef.current) > SKIP_EPSILON)
      ) {
        wakeLoop();
      }
    } else {
      trySettleToWaapi();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasOnFrame]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    targetVelocityRef.current = isPlaying ? degreesPerMs : 0;

    if (
      waapiRef.current &&
      (!isPlaying || waapiRef.current.degreesPerMs !== degreesPerMs)
    ) {
      cancelWaapi(true);
    }

    if (
      !waapiRef.current &&
      (isPlaying || Math.abs(velocityRef.current) > VELOCITY_EPSILON)
    ) {
      wakeLoop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, degreesPerMs]);

  useEffect(() => {
    if (skipNonce === lastSkipNonceRef.current) return;
    lastSkipNonceRef.current = skipNonce;
    const scale = physicsRef.current.skipImpulseScale;
    if (skipDirection === "next") {
      skipImpulseRef.current += degreesPerMs * 1.65 * scale;
    } else if (skipDirection === "previous") {
      skipImpulseRef.current -= degreesPerMs * 2.15 * scale;
    }
    if (Math.abs(skipImpulseRef.current) > 0) {
      if (waapiRef.current) cancelWaapi(true);
      wakeLoop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skipDirection, skipNonce, degreesPerMs]);

  useEffect(() => {
    syncDiscElement();
  });

  useEffect(() => {
    return () => {
      cancelWaapi(true);
      stopLoop();
      disconnectDiscObserver();
      discElRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
