// src-tauri/src/window/backdrop.rs
// True Windows Terminal-grade persistent frosted Acrylic backdrop.
//
// Loads SetWindowCompositionAttribute dynamically from user32.dll via
// GetModuleHandleA + GetProcAddress (because it is an undocumented runtime
// export not present in user32.lib).

use tauri::{
    window::{Effect, EffectsBuilder},
    WebviewWindow,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum MiniSurface {
    Standard,
    Acrylic,
    Widget,
}

pub(crate) fn sync_mini_surface(
    window: &WebviewWindow,
    surface: MiniSurface,
    is_dark: bool,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let win = window.clone();
        window
            .run_on_main_thread(move || {
                let want_shadow = !matches!(surface, MiniSurface::Widget);
                if let Err(error) = win.set_shadow(want_shadow) {
                    eprintln!("[VinylDeck backdrop] could not update Mini shadow: {error}");
                }

                match surface {
                    MiniSurface::Standard | MiniSurface::Widget => {
                        if let Err(error) = apply_swca_acrylic(&win, false, is_dark) {
                            eprintln!(
                                "[VinylDeck backdrop] could not clear SWCA Acrylic: {error}"
                            );
                        }
                        // Synchronous on the main thread (tauri-runtime-wry send_user_message).
                        let _ = win.set_effects(None);
                        apply_dwm_chrome(&win, surface);
                    }
                    MiniSurface::Acrylic => {
                        // Clear any prior Tauri effect synchronously before SWCA; never call
                        // global clear_effects after a successful SWCA application.
                        let _ = win.set_effects(None);

                        if let Err(error) = apply_swca_acrylic(&win, true, is_dark) {
                            eprintln!(
                                "[VinylDeck backdrop] SWCA frosted Acrylic unavailable ({error}); falling back to Tauri Acrylic"
                            );
                            // Fallback does not guarantee inactive/unfocused persistence on Win11.
                            if let Err(fallback_error) = apply_tauri_acrylic(&win) {
                                eprintln!(
                                    "[VinylDeck backdrop] Tauri Acrylic fallback failed: {fallback_error}"
                                );
                            }
                        }

                        apply_dwm_chrome(&win, surface);
                    }
                }
            })
            .map_err(|error| error.to_string())
    }

    #[cfg(not(windows))]
    {
        let _ = is_dark;
        let _ = window.set_shadow(!matches!(surface, MiniSurface::Widget));
        match surface {
            MiniSurface::Acrylic => apply_tauri_acrylic(window),
            MiniSurface::Standard | MiniSurface::Widget => {
                let _ = window.set_effects(None);
                Ok(())
            }
        }
    }
}

fn apply_tauri_acrylic(window: &WebviewWindow) -> Result<(), String> {
    let effect = EffectsBuilder::new().effect(Effect::Acrylic).build();
    window
        .set_effects(Some(effect))
        .map_err(|error| error.to_string())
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
    cb_data: u32,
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
fn apply_dwm_chrome(window: &WebviewWindow, surface: MiniSurface) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_DEFAULT, DWMWA_COLOR_NONE,
        DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DEFAULT, DWMWCP_DONOTROUND, DWMWCP_ROUND,
    };

    let raw_hwnd = match window.hwnd() {
        Ok(hwnd) => hwnd.0 as isize,
        Err(error) => {
            eprintln!("[VinylDeck backdrop] could not read Mini HWND for DWM chrome: {error}");
            return;
        }
    };
    let hwnd = HWND(raw_hwnd);

    let (border_color, corner_preference) = match surface {
        MiniSurface::Widget => (DWMWA_COLOR_NONE, DWMWCP_DONOTROUND),
        MiniSurface::Acrylic => (DWMWA_COLOR_DEFAULT, DWMWCP_ROUND),
        MiniSurface::Standard => (DWMWA_COLOR_DEFAULT, DWMWCP_DEFAULT),
    };

    unsafe {
        if let Err(error) = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR,
            &border_color as *const _ as *const _,
            std::mem::size_of_val(&border_color) as u32,
        ) {
            eprintln!("[VinylDeck backdrop] could not set DWMWA_BORDER_COLOR: {error}");
        }

        if let Err(error) = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &corner_preference as *const _ as *const _,
            std::mem::size_of_val(&corner_preference) as u32,
        ) {
            eprintln!("[VinylDeck backdrop] could not set DWMWA_WINDOW_CORNER_PREFERENCE: {error}");
        }
    }
}

#[cfg(windows)]
fn apply_swca_acrylic(window: &WebviewWindow, enabled: bool, is_dark: bool) -> Result<(), String> {
    use windows::Win32::Foundation::{BOOL, HWND};
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMSBT_NONE, DWMWA_SYSTEMBACKDROP_TYPE, DWMWA_USE_HOSTBACKDROPBRUSH,
    };

    const WCA_ACCENT_POLICY: u32 = 19;
    const ACCENT_DISABLED: u32 = 0;
    const ACCENT_ENABLE_ACRYLICBLURBEHIND: u32 = 4;

    const DARK_ACRYLIC_ABGR: u32 = 0x4D_18_13_11;
    const LIGHT_ACRYLIC_ABGR: u32 = 0x59_F5_F1_ED;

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
                accent_flags: 0,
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
            cb_data: std::mem::size_of::<AccentPolicy>() as u32,
        };

        let ok = set_wca(raw_hwnd, &mut data);
        if ok == 0 {
            return Err("SetWindowCompositionAttribute returned 0".to_string());
        }
    }

    Ok(())
}
