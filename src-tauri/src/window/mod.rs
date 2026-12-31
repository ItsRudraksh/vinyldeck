mod backdrop;
mod placement;

use std::str::FromStr;

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::settings::{PersistedSettings, SettingsState};

pub(crate) const MAIN_LABEL: &str = "main";
pub(crate) const MINI_LABEL: &str = "mini";

const MINI_MIN: f64 = 160.0;
const MINI_MAX: f64 = 600.0;

#[derive(Default)]
pub(crate) struct WindowModeState(tokio::sync::Mutex<()>);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WindowMode {
    Main,
    Fullscreen,
    Mini,
}

impl FromStr for WindowMode {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "main" => Ok(Self::Main),
            "fullscreen" => Ok(Self::Fullscreen),
            "mini" => Ok(Self::Mini),
            other => Err(format!("Unknown window mode: {other}")),
        }
    }
}

#[tauri::command]
pub async fn cmd_set_window_mode(app: AppHandle, mode: String) -> Result<(), String> {
    window_debug_log(&format!("cmd_set_window_mode requested: {mode}"));
    set_window_mode(&app, WindowMode::from_str(&mode)?).await
}

#[tauri::command]
pub fn cmd_set_always_on_top(app: AppHandle, enabled: bool) -> Result<(), String> {
    for label in [MAIN_LABEL, MINI_LABEL] {
        if let Some(window) = app.get_webview_window(label) {
            window
                .set_always_on_top(enabled)
                .map_err(|error| error.to_string())?;
        }
    }

    Ok(())
}

pub(crate) async fn set_window_mode(app: &AppHandle, mode: WindowMode) -> Result<(), String> {
    let mode_state = app.state::<WindowModeState>();
    let _transition = mode_state.0.lock().await;
    match mode {
        WindowMode::Main => show_main(app),
        WindowMode::Fullscreen => show_fullscreen(app),
        WindowMode::Mini => show_mini(app).await,
    }
}

fn show_main(app: &AppHandle) -> Result<(), String> {
    let main = app
        .get_webview_window(MAIN_LABEL)
        .ok_or_else(|| "Main window not found".to_string())?;

    main.set_fullscreen(false)
        .map_err(|error| error.to_string())?;
    main.set_decorations(true)
        .map_err(|error| error.to_string())?;
    main.show().map_err(|error| error.to_string())?;
    main.set_focus().map_err(|error| error.to_string())?;

    if let Some(mini) = app.get_webview_window(MINI_LABEL) {
        mini.destroy().map_err(|error| error.to_string())?;
    }

    Ok(())
}

fn show_fullscreen(app: &AppHandle) -> Result<(), String> {
    let main = app
        .get_webview_window(MAIN_LABEL)
        .ok_or_else(|| "Main window not found".to_string())?;

    main.show().map_err(|error| error.to_string())?;
    main.set_decorations(false)
        .map_err(|error| error.to_string())?;
    main.set_fullscreen(true)
        .map_err(|error| error.to_string())?;
    main.set_focus().map_err(|error| error.to_string())?;

    if let Some(mini) = app.get_webview_window(MINI_LABEL) {
        mini.destroy().map_err(|error| error.to_string())?;
    }

    Ok(())
}

fn is_dark_theme(settings: &PersistedSettings) -> bool {
    settings.theme != "glass"
}

async fn show_mini(app: &AppHandle) -> Result<(), String> {
    let mini = match app.get_webview_window(MINI_LABEL) {
        Some(window) => window,
        None => {
            let settings = app.state::<SettingsState>().snapshot();
            let builder =
                WebviewWindowBuilder::new(app, MINI_LABEL, WebviewUrl::App("index.html".into()))
                    .title("VinylDeck Mini")
                    .visible(false)
                    .inner_size(280.0, 280.0)
                    .min_inner_size(MINI_MIN, MINI_MIN)
                    .max_inner_size(MINI_MAX, MINI_MAX)
                    .resizable(!settings.mini_locked)
                    .decorations(false)
                    .transparent(true)
                    .shadow(!settings.mini_widget)
                    .always_on_top(true)
                    .skip_taskbar(true);
            let window = builder.build().map_err(|e| e.to_string())?;

            if let Err(error) = backdrop::sync_mini_surface(
                &window,
                mini_surface(&settings),
                is_dark_theme(&settings),
            ) {
                eprintln!("[VinylDeck window] could not initialize Mini surface: {error}");
            }

            if let Err(error) = placement::initialize(&window).await {
                eprintln!("[VinylDeck window] could not initialize Mini placement: {error}");
            }
            // Preferences can change while WebView2 creates the window.
            sync_mini_preferences(&window, &app.state::<SettingsState>().snapshot(), &settings);
            window
        }
    };
    mini.show().map_err(|error| error.to_string())?;
    mini.set_focus().map_err(|error| error.to_string())?;
    if let Some(main) = app.get_webview_window(MAIN_LABEL) {
        main.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn mini_surface(settings: &PersistedSettings) -> backdrop::MiniSurface {
    if settings.mini_widget {
        backdrop::MiniSurface::Widget
    } else if settings.mini_transparent_mode {
        backdrop::MiniSurface::Acrylic
    } else {
        backdrop::MiniSurface::Standard
    }
}

pub(crate) fn sync_mini_preferences(
    window: &WebviewWindow,
    next: &PersistedSettings,
    previous: &PersistedSettings,
) {
    let next_surface = mini_surface(next);
    let previous_surface = mini_surface(previous);
    if next_surface != previous_surface
        || (next_surface == backdrop::MiniSurface::Acrylic
            && is_dark_theme(next) != is_dark_theme(previous))
    {
        if let Err(error) = backdrop::sync_mini_surface(window, next_surface, is_dark_theme(next)) {
            eprintln!("[VinylDeck window] could not update Mini surface: {error}");
        }
    }
    if next.mini_locked != previous.mini_locked {
        if let Err(error) = window.set_resizable(!next.mini_locked) {
            eprintln!("[VinylDeck window] could not update Mini resizing: {error}");
        }
    }
}

fn window_debug_log(_message: &str) {
    #[cfg(debug_assertions)]
    println!("[VinylDeck window] {_message}");
}

#[cfg(test)]
mod tests {
    use super::WindowMode;
    use std::str::FromStr;

    #[test]
    fn parses_valid_modes() {
        assert_eq!(WindowMode::from_str("main"), Ok(WindowMode::Main));
        assert_eq!(
            WindowMode::from_str("fullscreen"),
            Ok(WindowMode::Fullscreen)
        );
        assert_eq!(WindowMode::from_str("mini"), Ok(WindowMode::Mini));
    }

    #[test]
    fn rejects_invalid_modes() {
        assert_eq!(
            WindowMode::from_str("compact"),
            Err("Unknown window mode: compact".to_string())
        );
    }
}
