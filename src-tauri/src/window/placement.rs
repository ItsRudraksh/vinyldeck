use serde::{Deserialize, Serialize};
use tauri::{Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow};
use tauri_plugin_store::StoreExt;

use super::{MAIN_LABEL, MINI_MAX, MINI_MIN};
use crate::settings::SettingsState;

const PLACEMENT_FILE: &str = "mini-placement.json";
const PLACEMENT_KEY: &str = "placement";
const SNAP_MARGIN_DIP: f64 = 8.0;
const SNAP_DISTANCE_DIP: f64 = 28.0;

/// Fraction of available travel keeps a docked edge reachable if work area,
/// taskbar, monitor resolution, or display scale changes between launches.
#[derive(Deserialize, Serialize)]
struct Placement {
    monitor: Option<String>,
    width: f64,
    height: f64,
    x_fraction: f64,
    y_fraction: f64,
}

#[derive(Clone, Copy)]
struct Axis {
    start: i32,
    travel: i32,
}

impl Axis {
    fn new(start: i32, extent: u32, size: u32) -> Self {
        Self {
            start,
            travel: extent.saturating_sub(size).min(i32::MAX as u32) as i32,
        }
    }

    fn fraction(self, position: i32) -> f64 {
        let offset = position.saturating_sub(self.start).clamp(0, self.travel);
        f64::from(offset) / f64::from(self.travel.max(1))
    }

    fn position(self, fraction: f64) -> i32 {
        self.start
            .saturating_add((fraction.clamp(0.0, 1.0) * f64::from(self.travel)).round() as i32)
    }

    fn snapped(self, position: i32, scale: f64) -> i32 {
        let margin = ((SNAP_MARGIN_DIP * scale).round() as i32).min(self.travel / 2);
        let near = self.start.saturating_add(margin);
        let far = self.start.saturating_add(self.travel - margin);
        let candidate = if position.abs_diff(near) <= position.abs_diff(far) {
            near
        } else {
            far
        };
        if candidate.abs_diff(position) <= (SNAP_DISTANCE_DIP * scale).round() as u32 {
            candidate
        } else {
            position
        }
    }
}

fn axes(monitor: &Monitor, outer: PhysicalSize<u32>) -> (Axis, Axis) {
    let work = monitor.work_area();
    (
        Axis::new(work.position.x, work.size.width, outer.width),
        Axis::new(work.position.y, work.size.height, outer.height),
    )
}

pub(super) async fn initialize(window: &WebviewWindow) -> Result<(), String> {
    let (done, result) = tokio::sync::oneshot::channel();
    let mini = window.clone();
    window
        .run_on_main_thread(move || {
            let result = (|| -> anyhow::Result<()> {
                #[cfg(windows)]
                native::install(&mini)?;
                restore(&mini)
            })();
            let _ = done.send(result.map_err(|e| e.to_string()));
        })
        .map_err(|e| e.to_string())?;
    result.await.map_err(|e| e.to_string())?
}

fn restore(window: &WebviewWindow) -> anyhow::Result<()> {
    let store = window
        .store_builder(PLACEMENT_FILE)
        .disable_auto_save()
        .build()?;
    let Some(saved) = store
        .get(PLACEMENT_KEY)
        .and_then(|v| serde_json::from_value::<Placement>(v).ok())
    else {
        return Ok(());
    };
    let monitors = window.available_monitors()?;
    let preferred = saved
        .monitor
        .as_ref()
        .and_then(|name| monitors.into_iter().find(|m| m.name() == Some(name)));
    let fallback = || {
        window
            .get_webview_window(MAIN_LABEL)
            .and_then(|main| main.current_monitor().ok().flatten())
    };
    let Some(monitor) = preferred.or_else(fallback).or(window.primary_monitor()?) else {
        return Ok(());
    };
    let scale = monitor.scale_factor();
    let work = monitor.work_area();
    let size = PhysicalSize::new(
        ((saved.width.clamp(MINI_MIN, MINI_MAX) * scale).round() as u32).min(work.size.width),
        ((saved.height.clamp(MINI_MIN, MINI_MAX) * scale).round() as u32).min(work.size.height),
    );
    // Move onto the target display first so Windows applies its DPI before sizing.
    window.set_position(work.position)?;
    window.set_size(size)?;
    let (x, y) = axes(&monitor, window.outer_size()?);
    window.set_position(PhysicalPosition::new(
        x.position(saved.x_fraction),
        y.position(saved.y_fraction),
    ))?;
    Ok(())
}

#[cfg(windows)]
fn finish_gesture(window: &WebviewWindow) -> anyhow::Result<()> {
    let Some(monitor) = window.current_monitor()? else {
        return Ok(());
    };
    let scale = monitor.scale_factor();
    let (x, y) = axes(&monitor, window.outer_size()?);
    let mut position = window.outer_position()?;
    let prefs = window.state::<SettingsState>().snapshot();
    if prefs.mini_snap && !prefs.mini_locked {
        let target =
            PhysicalPosition::new(x.snapped(position.x, scale), y.snapped(position.y, scale));
        if target != position {
            window.set_position(target)?;
            position = target;
        }
    }
    let size = window.inner_size()?.to_logical::<f64>(scale);
    let placement = Placement {
        monitor: monitor.name().cloned(),
        width: size.width,
        height: size.height,
        x_fraction: x.fraction(position.x),
        y_fraction: y.fraction(position.y),
    };
    let value = serde_json::to_value(placement)?;
    let store = window.store(PLACEMENT_FILE)?;
    if store.get(PLACEMENT_KEY).as_ref() != Some(&value) {
        store.set(PLACEMENT_KEY, value);
        store.save()?;
    }
    Ok(())
}

#[cfg(windows)]
mod native {
    use super::*;
    use windows::Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        UI::{
            Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
            WindowsAndMessaging::{SC_MOVE, SC_SIZE, WM_EXITSIZEMOVE, WM_NCDESTROY, WM_SYSCOMMAND},
        },
    };

    const SUBCLASS_ID: usize = 1;

    pub(super) fn install(window: &WebviewWindow) -> anyhow::Result<()> {
        let hwnd = HWND(window.hwnd()?.0 as isize);
        let data = Box::into_raw(Box::new(window.clone()));
        // Installed on the owning UI thread. This HWND owns the boxed handle
        // until WM_NCDESTROY. Failed registration never retains the pointer.
        if !unsafe { SetWindowSubclass(hwnd, Some(on_message), SUBCLASS_ID, data as usize) }
            .as_bool()
        {
            unsafe {
                drop(Box::from_raw(data));
            }
            anyhow::bail!("Windows declined Mini gesture notifications");
        }
        Ok(())
    }

    unsafe extern "system" fn on_message(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        id: usize,
        data: usize,
    ) -> LRESULT {
        let ptr = data as *mut WebviewWindow;
        match msg {
            WM_NCDESTROY => {
                // Remove the callback before freeing its context, including on a reentrant destroy.
                let _ = RemoveWindowSubclass(hwnd, Some(on_message), id);
                drop(Box::from_raw(ptr));
            }
            WM_EXITSIZEMOVE => {
                // Use an owned clone across calls that may reenter the window procedure.
                let window = (*ptr).clone();
                if let Err(error) = finish_gesture(&window) {
                    eprintln!("[VinylDeck window] could not settle Mini placement: {error}");
                }
            }
            WM_SYSCOMMAND
                if matches!(wparam.0 as u32 & 0xfff0, SC_MOVE | SC_SIZE)
                    && (*ptr).state::<SettingsState>().snapshot().mini_locked =>
            {
                return LRESULT(0);
            }
            _ => {}
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snaps_edges_independently_at_monitor_scale() {
        let x = Axis::new(-2560, 2560, 420);
        let y = Axis::new(60, 1320, 240);
        assert_eq!(x.snapped(-2510, 1.5), -2548);
        assert_eq!(y.snapped(410, 1.5), 410);
        assert_eq!(x.snapped(-431, 1.5), -432);
        assert_eq!(y.snapped(1125, 1.5), 1128);
    }

    #[test]
    fn restores_visible_position_after_monitor_reconfiguration() {
        let before = Axis::new(-1920, 1920, 280);
        let after = Axis::new(0, 1366, 320);
        assert_eq!(after.position(before.fraction(-280)), 1046);
        assert_eq!(after.position(before.fraction(-2000)), 0);
        assert_eq!(Axis::new(42, 140, 160).position(0.75), 42);
    }
}
