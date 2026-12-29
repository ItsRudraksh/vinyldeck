// src-tauri/src/window/backdrop.rs
// True Windows Terminal-grade persistent frosted Acrylic backdrop.
//
// Loads SetWindowCompositionAttribute dynamically from user32.dll via
// GetModuleHandleA + GetProcAddress (because it is an undocumented runtime
// export not present in user32.lib).

use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{
    window::{Effect, EffectsBuilder},
    WebviewWindow,
};

#[derive(Default)]
pub(crate) struct BackdropState {
    active: Mutex<HashMap<String, bool>>,
}

pub(crate) fn sync_persistent_acrylic(
    window: &WebviewWindow,
    state: &BackdropState,
    enabled: bool,
    is_dark: bool,
) -> Result<(), String> {
    let label = window.label().to_string();

    if !enabled {
        {
            let mut map = state.active.lock().unwrap_or_else(|e| e.into_inner());
            map.remove(&label);
        }
        #[cfg(windows)]
        let _ = apply_swca_acrylic(window, false, is_dark);
        let _ = window.set_effects(None);
        return Ok(());
    }

    #[cfg(windows)]
    {
        {
            let map = state.active.lock().unwrap_or_else(|e| e.into_inner());
            if map.get(&label) == Some(&is_dark) {
                return Ok(());
            }
        }

        let _ = window.set_effects(None);

        match apply_swca_acrylic(window, true, is_dark) {
            Ok(()) => {
                let mut map = state.active.lock().unwrap_or_else(|e| e.into_inner());
                map.insert(label, is_dark);
                return Ok(());
            }
            Err(error) => {
                eprintln!(
                    "[VinylDeck backdrop] SWCA frosted Acrylic unavailable ({error}); falling back to Tauri Acrylic"
                );
            }
        }
    }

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
#[repr(C)]
struct AccentPolicy {
    accent_state: u32,
    accent_flags: u32,
    gradient_color: u32,
    animation_id: u32,
}

#[cfg(windows)]
#[repr(C)]
struct WindowCompositionAttribData {
    attrib: u32,
    pv_data: *mut std::ffi::c_void,
    cb_data: usize,
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn GetModuleHandleA(lp_module_name: *const u8) -> isize;
    fn GetProcAddress(h_module: isize, lp_proc_name: *const u8) -> *const std::ffi::c_void;
}

#[cfg(windows)]
type SetWindowCompositionAttributeFn =
    unsafe extern "system" fn(hwnd: isize, data: *mut WindowCompositionAttribData) -> i32;

#[cfg(windows)]
fn apply_swca_acrylic(
    window: &WebviewWindow,
    enabled: bool,
    is_dark: bool,
) -> Result<(), String> {
    use windows::Win32::Foundation::{BOOL, HWND};
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMSBT_NONE, DWMWA_SYSTEMBACKDROP_TYPE,
        DWMWA_USE_HOSTBACKDROPBRUSH, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
    };

    const WCA_ACCENT_POLICY: u32 = 19;
    const ACCENT_DISABLED: u32 = 0;
    const ACCENT_ENABLE_ACRYLICBLURBEHIND: u32 = 4;
    const ACCENT_FLAG_LUMINOSITY: u32 = 2;

    const DARK_ACRYLIC_ABGR: u32 = 0x9E_18_13_11;
    const LIGHT_ACRYLIC_ABGR: u32 = 0xA8_F5_F1_ED;

    let raw_hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let hwnd = HWND(raw_hwnd);

    unsafe {
        let none_backdrop = DWMSBT_NONE;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_SYSTEMBACKDROP_TYPE,
            &none_backdrop as *const _ as *const _,
            std::mem::size_of_val(&none_backdrop) as u32,
        );

        let host_false = BOOL::from(false);
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_HOSTBACKDROPBRUSH,
            &host_false as *const BOOL as *const _,
            std::mem::size_of::<BOOL>() as u32,
        );

        let corner = DWMWCP_ROUND;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &corner as *const _ as *const _,
            std::mem::size_of_val(&corner) as u32,
        );

        let user32 = GetModuleHandleA(b"user32.dll\0".as_ptr());
        if user32 == 0 {
            return Err("user32.dll handle unavailable".to_string());
        }
        let proc_ptr = GetProcAddress(user32, b"SetWindowCompositionAttribute\0".as_ptr());
        if proc_ptr.is_null() {
            return Err("SetWindowCompositionAttribute export unavailable".to_string());
        }
        let set_wca: SetWindowCompositionAttributeFn = std::mem::transmute(proc_ptr);

        let mut policy = if enabled {
            AccentPolicy {
                accent_state: ACCENT_ENABLE_ACRYLICBLURBEHIND,
                accent_flags: ACCENT_FLAG_LUMINOSITY,
                gradient_color: if is_dark {
                    DARK_ACRYLIC_ABGR
                } else {
                    LIGHT_ACRYLIC_ABGR
                },
                animation_id: 0,
            }
        } else {
            AccentPolicy {
                accent_state: ACCENT_DISABLED,
                accent_flags: 0,
                gradient_color: 0,
                animation_id: 0,
            }
        };

        let mut data = WindowCompositionAttribData {
            attrib: WCA_ACCENT_POLICY,
            pv_data: (&mut policy as *mut AccentPolicy).cast(),
            cb_data: std::mem::size_of::<AccentPolicy>(),
        };

        let ok = set_wca(raw_hwnd, &mut data);
        if ok == 0 {
            return Err("SetWindowCompositionAttribute returned 0".to_string());
        }
    }

    Ok(())
}
