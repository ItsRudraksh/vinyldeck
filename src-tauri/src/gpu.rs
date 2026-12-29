// src-tauri/src/gpu.rs
// Hybrid GPU detection (DXGI) and WebView2 dGPU hardware-acceleration routing.
// On hybrid laptops (e.g. AMD Radeon iGPU + NVIDIA RTX 3050 dGPU), Chromium/WebView2
// defaults to the low-power iGPU unless `--force_high_performance_gpu` is passed via
// WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS before the WebView2 environment initializes.

use serde::Serialize;
use tauri::State;

/// Exported symbols honored by NVIDIA Optimus and AMD Switchable Graphics drivers
/// for Rust's own process (and any native wgpu / rust-glass surfaces).
#[cfg(windows)]
#[no_mangle]
pub static NvOptimusEnablement: u32 = 1;

#[cfg(windows)]
#[no_mangle]
pub static AmdPowerXpressRequestHighPerformance: u32 = 1;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuAdapterInfo {
    pub name: String,
    pub vendor_id: u32,
    pub dedicated_video_memory_mb: u64,
    pub is_discrete: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuProfile {
    pub has_discrete_gpu: bool,
    pub discrete_gpu_name: Option<String>,
    pub integrated_gpu_name: Option<String>,
    pub active_policy: String,
    pub webview_dgpu_forced: bool,
    pub adapters: Vec<GpuAdapterInfo>,
}

pub struct GpuState {
    profile: std::sync::RwLock<GpuProfile>,
}

impl GpuState {
    pub fn new(profile: GpuProfile) -> Self {
        Self {
            profile: std::sync::RwLock::new(profile),
        }
    }

    pub fn snapshot(&self) -> GpuProfile {
        self.profile
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }
}

#[tauri::command]
pub fn cmd_gpu_profile(state: State<'_, GpuState>) -> GpuProfile {
    state.snapshot()
}

/// Detects hardware GPUs and configures `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`
/// BEFORE Tauri builds the WebView2 environment.
pub fn initialize_gpu_acceleration(preferred_policy: &str) -> GpuProfile {
    let mut profile = detect_gpu_profile();
    let policy = match preferred_policy {
        "dgpu" | "igpu" | "auto" => preferred_policy,
        _ => "auto",
    };
    profile.active_policy = policy.to_string();

    // Only force high-performance GPU when explicitly requested OR in auto mode on a
    // verified switchable-GPU laptop (avoids single-iGPU WebView2 Runtime 156 freeze bugs).
    let should_force_dgpu = match policy {
        "dgpu" => true,
        "igpu" => false,
        _ => profile.has_discrete_gpu,
    };

    if should_force_dgpu {
        apply_webview2_dgpu_args();
        profile.webview_dgpu_forced = true;
    } else {
        profile.webview_dgpu_forced = false;
    }

    profile
}

#[cfg(windows)]
fn apply_webview2_dgpu_args() {
    const KEY: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
    const FLAG: &str = "--force_high_performance_gpu";

    let existing = std::env::var(KEY).unwrap_or_default();
    if existing.contains(FLAG) || existing.contains("--force-high-performance-gpu") {
        return;
    }
    let next = if existing.trim().is_empty() {
        FLAG.to_string()
    } else {
        format!("{existing} {FLAG}")
    };
    std::env::set_var(KEY, next);
}

#[cfg(not(windows))]
fn apply_webview2_dgpu_args() {}

#[cfg(windows)]
fn detect_gpu_profile() -> GpuProfile {
    use windows::Win32::Graphics::Dxgi::{
        CreateDXGIFactory1, IDXGIFactory1, DXGI_ADAPTER_DESC1, DXGI_ADAPTER_FLAG_SOFTWARE,
    };

    let mut adapters = Vec::new();
    let factory: Result<IDXGIFactory1, _> = unsafe { CreateDXGIFactory1() };
    if let Ok(factory) = factory {
        let mut index = 0u32;
        while let Ok(adapter) = unsafe { factory.EnumAdapters1(index) } {
            index += 1;
            let mut desc = DXGI_ADAPTER_DESC1::default();
            if unsafe { adapter.GetDesc1(&mut desc) }.is_ok() {
                // Skip Microsoft Basic Render Driver / software adapters
                if (desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32) != 0 {
                    continue;
                }
                let raw_name: Vec<u16> = desc
                    .Description
                    .iter()
                    .copied()
                    .take_while(|&c| c != 0)
                    .collect();
                let name = String::from_utf16_lossy(&raw_name).trim().to_string();
                let vram_mb = (desc.DedicatedVideoMemory as u64) / (1024 * 1024);
                let is_discrete = classify_discrete_gpu(desc.VendorId, &name, vram_mb);
                adapters.push(GpuAdapterInfo {
                    name,
                    vendor_id: desc.VendorId,
                    dedicated_video_memory_mb: vram_mb,
                    is_discrete,
                });
            }
        }
    }

    let discrete_gpu_name = adapters
        .iter()
        .filter(|a| a.is_discrete)
        .max_by_key(|a| a.dedicated_video_memory_mb)
        .map(|a| a.name.clone());

    let integrated_gpu_name = adapters
        .iter()
        .find(|a| !a.is_discrete)
        .map(|a| a.name.clone());

    GpuProfile {
        has_discrete_gpu: discrete_gpu_name.is_some(),
        discrete_gpu_name,
        integrated_gpu_name,
        active_policy: "auto".to_string(),
        webview_dgpu_forced: false,
        adapters,
    }
}

#[cfg(windows)]
fn classify_discrete_gpu(vendor_id: u32, name: &str, vram_mb: u64) -> bool {
    let lower = name.to_ascii_lowercase();
    // NVIDIA (0x10DE) is discrete on laptops/desktops
    if vendor_id == 0x10DE {
        return true;
    }
    // Intel Arc discrete GPUs
    if vendor_id == 0x8086 && lower.contains("arc") && vram_mb >= 2048 {
        return true;
    }
    // AMD discrete RX / Radeon Pro cards typically expose >= 2 GB dedicated VRAM
    if vendor_id == 0x1002 && (lower.contains("rx ") || vram_mb >= 2048) {
        return true;
    }
    vram_mb >= 2048
}

#[cfg(not(windows))]
fn detect_gpu_profile() -> GpuProfile {
    GpuProfile {
        has_discrete_gpu: false,
        discrete_gpu_name: None,
        integrated_gpu_name: None,
        active_policy: "auto".to_string(),
        webview_dgpu_forced: false,
        adapters: Vec::new(),
    }
}

/// Reads the persisted `gpuPreference` directly from `settings.json` in the app
/// config directory before Tauri's WebView2 environment is constructed.
pub fn read_boot_gpu_preference() -> String {
    #[cfg(windows)]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let path = std::path::PathBuf::from(appdata)
                .join("com.vinyldeck.app")
                .join("settings.json");
            if let Ok(raw) = std::fs::read_to_string(path) {
                if let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(pref) = json
                        .get("settings")
                        .and_then(|s| s.get("gpuPreference"))
                        .and_then(|v| v.as_str())
                    {
                        if matches!(pref, "auto" | "dgpu" | "igpu") {
                            return pref.to_string();
                        }
                    }
                }
            }
        }
    }
    "auto".to_string()
}
