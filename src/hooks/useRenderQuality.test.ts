import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyRenderQuality,
  createAutoQualityProbe,
  isLowEndHardware,
  isSustainedSlowFrames,
  MAX_AUTO_PROBE_CALLBACKS,
  MAX_AUTO_PROBE_SAMPLES,
  resolveEffectiveRenderQuality,
} from "./useRenderQuality";
import type { EffectiveRenderQuality } from "./useRenderQuality";

function createFakeRaf() {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  const cancelled: number[] = [];

  return {
    callbacks,
    cancelled,
    requestFrame(cb: FrameRequestCallback): number {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    },
    cancelFrame(id: number): void {
      cancelled.push(id);
      callbacks.delete(id);
    },
    step(timestamp: number): boolean {
      const entry = callbacks.entries().next();
      if (entry.done) return false;
      const [id, cb] = entry.value;
      callbacks.delete(id);
      cb(timestamp);
      return true;
    },
    pendingCount(): number {
      return callbacks.size;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("render quality hardware hints and overrides", () => {
  it("flags low hardware concurrency or low device memory as low-end", () => {
    expect(
      isLowEndHardware({ hardwareConcurrency: 4, deviceMemory: 8 }),
    ).toBe(true);
    expect(
      isLowEndHardware({ hardwareConcurrency: 8, deviceMemory: 4 }),
    ).toBe(true);
    expect(
      isLowEndHardware({ hardwareConcurrency: 2, deviceMemory: undefined }),
    ).toBe(true);
    expect(
      isLowEndHardware({ hardwareConcurrency: 8, deviceMemory: 16 }),
    ).toBe(false);
    expect(isLowEndHardware({})).toBe(false);
  });

  it("ignores invalid, zero, or non-finite hardware hints", () => {
    expect(
      isLowEndHardware({
        hardwareConcurrency: 0,
        deviceMemory: Number.NaN,
      }),
    ).toBe(false);
    expect(
      isLowEndHardware({
        hardwareConcurrency: -1,
        deviceMemory: Number.POSITIVE_INFINITY,
      }),
    ).toBe(false);
  });

  it("lets explicit user eco/full settings override hardware hints and samples", () => {
    const lowEnd = { hardwareConcurrency: 2, deviceMemory: 2 };
    const highEnd = { hardwareConcurrency: 16, deviceMemory: 32 };

    expect(resolveEffectiveRenderQuality("full", lowEnd, "eco")).toBe("full");
    expect(resolveEffectiveRenderQuality("eco", highEnd, "full")).toBe("eco");
    expect(resolveEffectiveRenderQuality("auto", lowEnd, "full")).toBe("eco");
    expect(resolveEffectiveRenderQuality("auto", highEnd, "eco")).toBe("eco");
    expect(resolveEffectiveRenderQuality("auto", highEnd, null)).toBe("full");
  });

  it("applies data-quality attribute to documentElement", () => {
    const setAttribute = vi.fn();
    vi.stubGlobal("document", { documentElement: { setAttribute } });

    applyRenderQuality("eco");
    applyRenderQuality("full");

    expect(setAttribute).toHaveBeenNthCalledWith(1, "data-quality", "eco");
    expect(setAttribute).toHaveBeenNthCalledWith(2, "data-quality", "full");
  });
});

describe("sustained slow frame detection", () => {
  it("does not trigger on fewer than minimum samples or brief spikes", () => {
    expect(isSustainedSlowFrames([40, 40, 40, 40, 40, 40, 40, 40])).toBe(false);
    expect(
      isSustainedSlowFrames([
        16.7, 16.7, 45, 16.7, 16.7, 35, 16.7, 16.7, 16.7, 16.7, 16.7, 16.7,
      ]),
    ).toBe(false);
  });

  it("triggers on sustained slow streak or sustained slow ratio", () => {
    expect(
      isSustainedSlowFrames([
        16.7, 16.7, 16.7, 16.7, 34, 34, 34, 34, 34, 34, 34, 34,
      ]),
    ).toBe(true);
    expect(
      isSustainedSlowFrames([
        32, 16.7, 32, 16.7, 32, 32, 32, 16.7, 32, 32, 16.7, 32,
      ]),
    ).toBe(true);
  });
});

describe("bounded auto quality probe", () => {
  it("completes as full after bounded healthy samples with no remaining RAF", () => {
    const raf = createFakeRaf();
    const results: EffectiveRenderQuality[] = [];
    const probe = createAutoQualityProbe({
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => false,
      onComplete: (result) => results.push(result),
    });

    probe.start();
    let t = 0;
    for (let i = 0; i < MAX_AUTO_PROBE_SAMPLES + 10; i++) {
      if (!raf.step(t)) break;
      t += 16.7;
    }

    expect(results).toEqual(["full"]);
    expect(probe.isDone()).toBe(true);
    expect(probe.isRunning()).toBe(false);
    expect(probe.getSampleCount()).toBe(MAX_AUTO_PROBE_SAMPLES);
    expect(raf.pendingCount()).toBe(0);

    // Must not restart once complete
    probe.start();
    expect(raf.pendingCount()).toBe(0);
  });

  it("completes as eco on sustained slow frames and stops immediately", () => {
    const raf = createFakeRaf();
    const results: EffectiveRenderQuality[] = [];
    const probe = createAutoQualityProbe({
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => false,
      onComplete: (result) => results.push(result),
    });

    probe.start();
    let t = 0;
    for (let i = 0; i < MAX_AUTO_PROBE_SAMPLES + 5; i++) {
      if (!raf.step(t)) break;
      t += 36;
    }

    expect(results).toEqual(["eco"]);
    expect(probe.isDone()).toBe(true);
    expect(probe.getSampleCount()).toBeLessThan(MAX_AUTO_PROBE_SAMPLES);
    expect(raf.pendingCount()).toBe(0);
  });

  it("bounds callbacks even when intervals are invalid outliers", () => {
    const raf = createFakeRaf();
    const results: EffectiveRenderQuality[] = [];
    const probe = createAutoQualityProbe({
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => false,
      onComplete: (result) => results.push(result),
    });

    probe.start();
    let t = 0;
    let steps = 0;
    while (raf.step(t) && steps < MAX_AUTO_PROBE_CALLBACKS + 10) {
      t += 500;
      steps += 1;
    }

    expect(results).toEqual(["full"]);
    expect(probe.isDone()).toBe(true);
    expect(probe.getSampleCount()).toBe(0);
    expect(raf.pendingCount()).toBe(0);
  });

  it("cancels pending callback when hidden or paused and resumes when visible", () => {
    const raf = createFakeRaf();
    const results: EffectiveRenderQuality[] = [];
    let hidden = true;
    const probe = createAutoQualityProbe({
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => hidden,
      onComplete: (result) => results.push(result),
    });

    // Does not start while hidden
    probe.start();
    expect(raf.pendingCount()).toBe(0);

    // Starts once visible
    hidden = false;
    probe.start();
    expect(raf.pendingCount()).toBe(1);
    raf.step(0);
    raf.step(16.7);
    expect(probe.getSampleCount()).toBe(1);

    // Pause cancels scheduled RAF and preserves progress
    hidden = true;
    probe.pause();
    expect(raf.pendingCount()).toBe(0);
    expect(raf.cancelled.length).toBeGreaterThan(0);
    expect(probe.isDone()).toBe(false);

    // Resumes cleanly when visible again and finishes
    hidden = false;
    probe.start();
    let t = 1000;
    while (raf.step(t)) {
      t += 16.7;
    }

    expect(results).toEqual(["full"]);
    expect(probe.isDone()).toBe(true);
    expect(raf.pendingCount()).toBe(0);
  });

  it("cancels permanently on unmount and never invokes onComplete", () => {
    const raf = createFakeRaf();
    const onComplete = vi.fn();
    const probe = createAutoQualityProbe({
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => false,
      onComplete,
    });

    probe.start();
    raf.step(0);
    expect(raf.pendingCount()).toBe(1);

    probe.cancel();
    expect(raf.pendingCount()).toBe(0);
    expect(raf.cancelled.length).toBe(1);

    // Cannot restart after cancel
    probe.start();
    expect(raf.pendingCount()).toBe(0);
    expect(onComplete).not.toHaveBeenCalled();
  });
});
