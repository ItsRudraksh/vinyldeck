// src/lib/gpu/index.ts
// Frontend bridge for DXGI hybrid GPU detection & dGPU status display.

import { invoke, isTauri } from "@tauri-apps/api/core";

export interface GpuAdapterInfo {
  name: string;
  vendorId: number;
  dedicatedVideoMemoryMb: number;
  isDiscrete: boolean;
}

export interface GpuProfile {
  hasDiscreteGpu: boolean;
  discreteGpuName: string | null;
  integratedGpuName: string | null;
  activePolicy: string;
  webviewDgpuForced: boolean;
  adapters: GpuAdapterInfo[];
}

const FALLBACK_PROFILE: GpuProfile = {
  hasDiscreteGpu: false,
  discreteGpuName: null,
  integratedGpuName: null,
  activePolicy: "auto",
  webviewDgpuForced: false,
  adapters: [],
};

export async function fetchGpuProfile(): Promise<GpuProfile> {
  if (!isTauri()) return FALLBACK_PROFILE;
  try {
    return await invoke<GpuProfile>("cmd_gpu_profile");
  } catch (error) {
    console.warn("[GPU] Could not query DXGI profile:", error);
    return FALLBACK_PROFILE;
  }
}
