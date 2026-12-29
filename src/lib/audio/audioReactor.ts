// src/lib/audio/audioReactor.ts
// Zero-GC real-time audio telemetry bus.
// Subscribes to Rust WASAPI Loopback FFT via Tauri v2 Channel (32 bytes/frame @ 60 Hz).
// Falls back to a restrained, deterministic musical cadence when running in browser
// preview or before system audio is active.

import { Channel, invoke, isTauri } from "@tauri-apps/api/core";

export interface AudioFrame {
  subBass: number;    // 20-60 Hz (0..1)
  bass: number;       // 60-250 Hz (0..1)
  vocals: number;     // 250-2000 Hz (0..1)
  air: number;        // 2000-16000 Hz (0..1)
  rms: number;        // overall loudness (0..1)
  flux: number;       // spectral flux (0..1)
  beatOnset: number;  // transient beat impulse (0..1, decays per frame)
  vocalOnset: number; // transient vocal-band impulse (0..1, decays per frame)
  liveWasapi: boolean;
}

const currentFrame: AudioFrame = {
  subBass: 0,
  bass: 0,
  vocals: 0,
  air: 0,
  rms: 0,
  flux: 0,
  beatOnset: 0,
  vocalOnset: 0,
  liveWasapi: false,
};

let subscribed = false;
let enabled = true;
let lastWasapiTimestamp = 0;

export function setAudioReactiveEnabled(next: boolean): void {
  enabled = next;
  if (!next) {
    resetFrame();
  }
}

export function isAudioReactiveEnabled(): boolean {
  return enabled;
}

function resetFrame(): void {
  currentFrame.subBass = 0;
  currentFrame.bass = 0;
  currentFrame.vocals = 0;
  currentFrame.air = 0;
  currentFrame.rms = 0;
  currentFrame.flux = 0;
  currentFrame.beatOnset = 0;
  currentFrame.vocalOnset = 0;
  currentFrame.liveWasapi = false;
}

export async function startAudioReactor(): Promise<void> {
  if (subscribed || !isTauri()) return;
  subscribed = true;

  try {
    const channel = new Channel<ArrayBuffer | number[]>();
    channel.onmessage = (payload) => {
      if (!enabled) return;
      const bytes =
        payload instanceof ArrayBuffer
          ? new Uint8Array(payload)
          : Array.isArray(payload)
            ? new Uint8Array(payload)
            : null;
      if (!bytes || bytes.byteLength < 32) return;

      const view = new DataView(bytes.buffer, bytes.byteOffset, 32);
      currentFrame.subBass = view.getFloat32(0, true);
      currentFrame.bass = view.getFloat32(4, true);
      currentFrame.vocals = view.getFloat32(8, true);
      currentFrame.air = view.getFloat32(12, true);
      currentFrame.rms = view.getFloat32(16, true);
      currentFrame.flux = view.getFloat32(20, true);
      const beat = view.getFloat32(24, true);
      const vocal = view.getFloat32(28, true);
      currentFrame.beatOnset = Math.max(currentFrame.beatOnset * 0.78, beat);
      currentFrame.vocalOnset = Math.max(currentFrame.vocalOnset * 0.72, vocal);
      currentFrame.liveWasapi = true;
      lastWasapiTimestamp = performance.now();
    };

    await invoke("cmd_audio_subscribe", { onFrame: channel });
  } catch (error) {
    subscribed = false;
    console.warn("[AudioReactor] WASAPI loopback unavailable; using cadence fallback:", error);
  }
}

export async function stopAudioReactor(): Promise<void> {
  if (!subscribed || !isTauri()) return;
  subscribed = false;
  resetFrame();
  try {
    await invoke("cmd_audio_unsubscribe");
  } catch {
    // Ignore cleanup errors on shutdown.
  }
}

/**
 * Samples the latest audio telemetry frame (zero allocation).
 * When live WASAPI frames are flowing (< 350ms old), returns live hardware FFT bands.
 * Otherwise, if playing & audio-reactive is enabled, produces a subtle organic cadence
 * so browser dev previews and silent/muted sessions stay smoothly alive.
 */
export function sampleAudioFrame(isPlaying: boolean, nowMs = performance.now()): AudioFrame {
  if (!enabled || !isPlaying) {
    currentFrame.subBass *= 0.88;
    currentFrame.bass *= 0.88;
    currentFrame.vocals *= 0.88;
    currentFrame.air *= 0.88;
    currentFrame.rms *= 0.88;
    currentFrame.flux *= 0.85;
    currentFrame.beatOnset *= 0.75;
    currentFrame.vocalOnset *= 0.75;
    return currentFrame;
  }

  const wasapiFresh = currentFrame.liveWasapi && nowMs - lastWasapiTimestamp < 350;
  if (wasapiFresh) {
    // Decay pulse flags smoothly between 60 Hz IPC packets
    currentFrame.beatOnset *= 0.84;
    currentFrame.vocalOnset *= 0.80;
    return currentFrame;
  }

  // Subtle deterministic fallback cadence (~108 BPM musical envelope)
  const t = nowMs * 0.001;
  const beatPhase = (t * 1.8) % 1;
  const kick = Math.pow(Math.max(0, 1 - beatPhase * 3.2), 2.4);
  const vocalWave = 0.35 + 0.25 * Math.sin(t * 2.7) + 0.15 * Math.sin(t * 6.1);
  const airShimmer = 0.2 + 0.18 * Math.sin(t * 9.3 + 0.7);

  currentFrame.subBass = kick * 0.62;
  currentFrame.bass = kick * 0.55 + 0.15;
  currentFrame.vocals = Math.max(0, Math.min(1, vocalWave));
  currentFrame.air = Math.max(0, Math.min(1, airShimmer));
  currentFrame.rms = 0.32 + kick * 0.28;
  currentFrame.flux = kick * 0.45;
  currentFrame.beatOnset = beatPhase < 0.08 ? 0.85 : currentFrame.beatOnset * 0.78;
  currentFrame.vocalOnset = Math.sin(t * 4.2) > 0.92 ? 0.65 : currentFrame.vocalOnset * 0.75;
  currentFrame.liveWasapi = false;
  return currentFrame;
}
