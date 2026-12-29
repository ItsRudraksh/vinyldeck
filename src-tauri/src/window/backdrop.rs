// src-tauri/src/window/backdrop.rs
// Persistent Windows 11 Acrylic backdrop that stays translucent even when
// unfocused (solving the DWMWA_SYSTEMBACKDROP_TYPE WA_INACTIVE opaque fallback).
//
// Primary path on Windows 11:
//   DWMWA_USE_HOSTBACKDROPBRUSH (17) + Windows.UI.Composition.Compositor::CreateHostBackdropBrush()
//   mounted on a DesktopWindowTarget, clipped with DWMWCP_ROUND corners.
//   Stays blurred when unfocused (even with always_on_top) with zero SetWindowCompositionAttribute
//   drag/resize lag.

use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{
    window::{Effect, EffectsBuilder},
    WebviewWindow,
};

#[derive(Default)]
pub(crate) struct BackdropState {
    #[cfg(windows)]
    active: Mutex<HashMap<String, HostBackdropHandle>>,
    #[cfg(not(windows))]
    active: Mutex<HashMap<String, ()>>,
}

#[cfg(windows)]
struct HostBackdropHandle {
    // Keep WinRT composition objects alive for the lifetime of the backdrop.
    _controller: windows::System::DispatcherQueueController,
    _compositor: windows::UI::Composition::Compositor,
    _target: windows::UI::Composition::Desktop::DesktopWindowTarget,
    _visual: windows::UI::Composition::SpriteVisual,
}

// WinRT composition objects are created and dropped on the window thread / STA.
#[cfg(windows)]
unsafe impl Send for HostBackdropHandle {}

pub(crate) fn sync_persistent_acrylic(
    window: &WebviewWindow,
    state: &BackdropState,
    enabled: bool,
) -> Result<(), String> {
    let label = window.label().to_string();

    if !enabled {
        {
            let mut map = state.active.lock().unwrap_or_else(|e| e.into_inner());
            map.remove(&label);
        }
        #[cfg(windows)]
        let _ = set_host_backdrop_dwm_attribute(window, false);
        let _ = window.set_effects(None);
        return Ok(());
    }

    #[cfg(windows)]
    {
        // Avoid double-creating if already active for this window.
        {
            let map = state.active.lock().unwrap_or_else(|e| e.into_inner());
            if map.contains_key(&label) {
                return Ok(());
            }
        }

        // Clear Tauri's built-in DWMWA_SYSTEMBACKDROP_TYPE first so DWM does not
        // override our HostBackdropBrush with an opaque WA_INACTIVE fill.
        let _ = window.set_effects(None);

        match attach_host_backdrop_brush(window) {
            Ok(handle) => {
                let mut map = state.active.lock().unwrap_or_else(|e| e.into_inner());
                map.insert(label, handle);
                return Ok(());
            }
            Err(error) => {
                eprintln!(
                    "[VinylDeck backdrop] HostBackdropBrush unavailable ({error}); falling back to Tauri Acrylic"
                );
            }
        }
    }

    // Fallback for non-Windows or older Windows builds without HostBackdropBrush.
    let effect = EffectsBuilder::new().effect(Effect::Acrylic).build();
    window
        .set_effects(Some(effect))
        .map_err(|error| error.to_string())
}

pub(crate) fn release_backdrop(state: &BackdropState, label: &str) {
    let mut map = state.active.lock().unwrap_or_else(|e| e.into_inner());
    map.remove(label);
}

#[cfg(windows)]
fn set_host_backdrop_dwm_attribute(window: &WebviewWindow, enabled: bool) -> Result<(), String> {
    use windows::Win32::Foundation::{BOOL, HWND};
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_USE_HOSTBACKDROPBRUSH, DWMWA_WINDOW_CORNER_PREFERENCE,
        DWMWCP_ROUND,
    };

    let hwnd = HWND(window.hwnd().map_err(|e| e.to_string())?.0 as isize);
    let flag = BOOL::from(enabled);
    unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_HOSTBACKDROPBRUSH,
            &flag as *const BOOL as *const _,
            std::mem::size_of::<BOOL>() as u32,
        )
        .map_err(|e| e.to_string())?;

        if enabled {
            let corner = DWMWCP_ROUND;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner as *const _ as *const _,
                std::mem::size_of_val(&corner) as u32,
            );
        }
    }
    Ok(())
}

#[cfg(windows)]
fn attach_host_backdrop_brush(window: &WebviewWindow) -> Result<HostBackdropHandle, String> {
    use windows::core::Interface;
    use windows::Foundation::Numerics::Vector2;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::WinRT::Composition::ICompositorDesktopInterop;
    use windows::Win32::System::WinRT::{
        CreateDispatcherQueueController, DispatcherQueueOptions, DQTAT_COM_NONE,
        DQTYPE_THREAD_CURRENT,
    };
    use windows::UI::Composition::Compositor;

    set_host_backdrop_dwm_attribute(window, true)?;
    let hwnd = HWND(window.hwnd().map_err(|e| e.to_string())?.0 as isize);

    let options = DispatcherQueueOptions {
        dwSize: std::mem::size_of::<DispatcherQueueOptions>() as u32,
        threadType: DQTYPE_THREAD_CURRENT,
        apartmentType: DQTAT_COM_NONE,
    };

    let controller = unsafe {
        CreateDispatcherQueueController(options).map_err(|e| format!("DispatcherQueue: {e}"))?
    };

    let compositor = Compositor::new().map_err(|e| format!("Compositor::new: {e}"))?;
    let interop: ICompositorDesktopInterop = compositor
        .cast()
        .map_err(|e| format!("ICompositorDesktopInterop cast: {e}"))?;

    // `isTopmost = false` places the HostBackdropBrush *behind* WebView2's swapchain.
    let target = unsafe {
        interop
            .CreateDesktopWindowTarget(hwnd, false)
            .map_err(|e| format!("CreateDesktopWindowTarget: {e}"))?
    };

    let brush = compositor
        .CreateHostBackdropBrush()
        .map_err(|e| format!("CreateHostBackdropBrush: {e}"))?;

    let visual = compositor
        .CreateSpriteVisual()
        .map_err(|e| format!("CreateSpriteVisual: {e}"))?;
    visual
        .SetBrush(&brush)
        .map_err(|e| format!("SetBrush: {e}"))?;
    visual
        .SetRelativeSizeAdjustment(Vector2 { X: 1.0, Y: 1.0 })
        .map_err(|e| format!("SetRelativeSizeAdjustment: {e}"))?;

    target
        .SetRoot(&visual)
        .map_err(|e| format!("SetRoot: {e}"))?;

    Ok(HostBackdropHandle {
        _controller: controller,
        _compositor: compositor,
        _target: target,
        _visual: visual,
    })
}
