use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::RwLock;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_store::StoreExt;
use tokio::sync::Mutex;

use crate::window::{self, MINI_LABEL};

pub const SETTINGS_CHANGED_EVENT: &str = "settings-changed";

const STORE_FILE: &str = "settings.json";
const STORE_KEY: &str = "settings";
const VERSION: u8 = 2;

const SHELL_THEMES: &[&str] = &["noir", "glass"];
const LEGACY_THEMES: &[&str] = &["noir", "glass", "aurora", "vapor", "paper"];
const PRESSINGS: &[&str] = &[
    "auto", "black", "clear", "smoke", "marble", "splatter", "split", "core", "galaxy", "pinwheel",
    "liquid", "dubplate", "ceramic", "frosted", "cdr", "kintsugi", "dichroic",
];
const RENDER_QUALITY: &[&str] = &["auto", "eco", "full"];
const GPU_PREFERENCES: &[&str] = &["auto", "dgpu", "igpu"];
const WINDOW_MODES: &[&str] = &["main", "fullscreen", "mini"];
const MINI_WIDGET_CONTENTS: &[&str] = &["vinyl", "lyrics"];
const LYRICS_LAYOUTS: &[&str] = &["split", "strip", "kinetic"];
const LYRICS_FONT_FAMILIES: &[&str] = &[
    "display", "sans", "serif", "mono", "kinetic", "editorial", "wide",
];
const LYRICS_FONT_SIZES: &[&str] = &["sm", "md", "lg", "xl"];
const LYRICS_SIDES: &[&str] = &["right", "left"];
const LYRICS_TARGET_LANGS: &[&str] = &[
    "en", "es", "fr", "de", "hi", "pa", "ja", "ko", "zh", "pt", "ar", "ru",
];

fn default_lyrics_enabled() -> bool {
    true
}

fn default_lyrics_layout() -> String {
    "split".to_string()
}

fn default_lyrics_target_lang() -> String {
    "en".to_string()
}

fn default_lyrics_auto_romanize() -> bool {
    true
}

fn default_lyrics_font_family() -> String {
    "display".to_string()
}

fn default_lyrics_font_size() -> String {
    "md".to_string()
}

fn default_lyrics_side() -> String {
    "right".to_string()
}

fn default_gpu_preference() -> String {
    "auto".to_string()
}

fn default_audio_reactive() -> bool {
    true
}

fn default_mini_widget_content() -> String {
    "vinyl".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PersistedSettings {
    pub version: u8,
    pub theme: String,
    pub ambient_mode: String,
    /// Legacy compatibility. Derived from ambient_mode but kept in payloads so
    /// older frontend callers/tests do not fail abruptly during migration.
    pub art_ambient: bool,
    pub vinyl_wobble: bool,
    pub film_grain: bool,
    pub lean_back_mode: bool,
    pub cursor_hide: bool,
    pub idle_timeout_seconds: u8,
    pub always_on_top: bool,
    pub keyboard_shortcuts_enabled: bool,
    pub quit_to_tray: bool,
    pub start_with_windows: bool,
    pub window_mode: String,
    /// Mini-only: applies a persistent native Windows Acrylic blur-through effect.
    pub mini_transparent_mode: bool,
    pub mini_widget: bool,
    #[serde(default = "default_mini_widget_content")]
    pub mini_widget_content: String,
    pub mini_locked: bool,
    pub mini_snap: bool,
    pub vinyl_pressing: String,
    pub lyric_motion: bool,
    pub render_quality: String,
    #[serde(default = "default_gpu_preference")]
    pub gpu_preference: String,
    #[serde(default = "default_audio_reactive")]
    pub audio_reactive: bool,
    #[serde(default = "default_lyrics_enabled")]
    pub lyrics_enabled: bool,
    #[serde(default = "default_lyrics_layout")]
    pub lyrics_layout: String,
    #[serde(default)]
    pub lyrics_romanized: bool,
    #[serde(default)]
    pub lyrics_translated: bool,
    #[serde(default = "default_lyrics_auto_romanize")]
    pub lyrics_auto_romanize: bool,
    #[serde(default = "default_lyrics_target_lang")]
    pub lyrics_target_lang: String,
    #[serde(default = "default_lyrics_font_family")]
    pub lyrics_font_family: String,
    #[serde(default = "default_lyrics_font_size")]
    pub lyrics_font_size: String,
    #[serde(default = "default_lyrics_side")]
    pub lyrics_side: String,
}

impl Default for PersistedSettings {
    fn default() -> Self {
        Self {
            version: VERSION,
            theme: "noir".to_string(),
            ambient_mode: "auto".to_string(),
            art_ambient: true,
            vinyl_wobble: true,
            film_grain: true,
            lean_back_mode: true,
            cursor_hide: true,
            idle_timeout_seconds: 3,
            always_on_top: false,
            keyboard_shortcuts_enabled: true,
            quit_to_tray: true,
            start_with_windows: false,
            window_mode: "main".to_string(),
            mini_transparent_mode: false,
            mini_widget: false,
            mini_widget_content: default_mini_widget_content(),
            mini_locked: false,
            mini_snap: true,
            vinyl_pressing: "auto".to_string(),
            lyric_motion: true,
            render_quality: "auto".to_string(),
            gpu_preference: default_gpu_preference(),
            audio_reactive: default_audio_reactive(),
            lyrics_enabled: true,
            lyrics_layout: "split".to_string(),
            lyrics_romanized: false,
            lyrics_auto_romanize: true,
            lyrics_translated: false,
            lyrics_target_lang: "en".to_string(),
            lyrics_font_family: "display".to_string(),
            lyrics_font_size: "md".to_string(),
            lyrics_side: "right".to_string(),
        }
    }
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub theme: Option<String>,
    pub ambient_mode: Option<String>,
    pub art_ambient: Option<bool>,
    pub vinyl_wobble: Option<bool>,
    pub film_grain: Option<bool>,
    pub lean_back_mode: Option<bool>,
    pub cursor_hide: Option<bool>,
    pub idle_timeout_seconds: Option<u8>,
    pub always_on_top: Option<bool>,
    pub keyboard_shortcuts_enabled: Option<bool>,
    pub quit_to_tray: Option<bool>,
    pub start_with_windows: Option<bool>,
    pub window_mode: Option<String>,
    pub mini_transparent_mode: Option<bool>,
    pub mini_widget: Option<bool>,
    pub mini_widget_content: Option<String>,
    pub mini_locked: Option<bool>,
    pub mini_snap: Option<bool>,
    pub vinyl_pressing: Option<String>,
    pub lyric_motion: Option<bool>,
    pub render_quality: Option<String>,
    pub gpu_preference: Option<String>,
    pub audio_reactive: Option<bool>,
    pub lyrics_enabled: Option<bool>,
    pub lyrics_layout: Option<String>,
    pub lyrics_romanized: Option<bool>,
    pub lyrics_translated: Option<bool>,
    pub lyrics_auto_romanize: Option<bool>,
    pub lyrics_target_lang: Option<String>,
    pub lyrics_font_family: Option<String>,
    pub lyrics_font_size: Option<String>,
    pub lyrics_side: Option<String>,
}

pub struct SettingsState {
    settings: RwLock<PersistedSettings>,
    writer: Mutex<()>,
}

impl SettingsState {
    pub fn new() -> Self {
        Self {
            settings: RwLock::new(PersistedSettings::default()),
            writer: Mutex::new(()),
        }
    }

    pub fn snapshot(&self) -> PersistedSettings {
        self.settings
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    fn replace(&self, settings: PersistedSettings) {
        *self.settings.write().unwrap_or_else(|e| e.into_inner()) = settings;
    }
}

pub async fn initialize_settings(app: AppHandle) -> Result<(), String> {
    let store = app
        .store_builder(STORE_FILE)
        .disable_auto_save()
        .build()
        .map_err(|e| e.to_string())?;
    let settings = validate_settings(store.get(STORE_KEY));
    if let Err(error) = sync_start_with_windows(&app, settings.start_with_windows) {
        eprintln!("[VinylDeck settings] Failed to restore autostart: {error}");
    }
    app.state::<SettingsState>().replace(settings.clone());
    save_settings(&app, &settings)?;
    Ok(())
}

#[tauri::command]
pub async fn cmd_settings_snapshot(
    state: State<'_, SettingsState>,
) -> Result<PersistedSettings, String> {
    Ok(state.snapshot())
}

#[tauri::command]
pub async fn cmd_settings_update(
    app: AppHandle,
    state: State<'_, SettingsState>,
    patch: SettingsPatch,
) -> Result<PersistedSettings, String> {
    let _writer = state.writer.lock().await;
    let current = state.snapshot();
    let next = apply_patch(&current, patch);
    commit_settings(&app, &state, current, next)
}

#[tauri::command]
pub async fn cmd_settings_reset(
    app: AppHandle,
    state: State<'_, SettingsState>,
) -> Result<PersistedSettings, String> {
    let _writer = state.writer.lock().await;
    commit_settings(&app, &state, state.snapshot(), PersistedSettings::default())
}

fn commit_settings(
    app: &AppHandle,
    state: &SettingsState,
    current: PersistedSettings,
    next: PersistedSettings,
) -> Result<PersistedSettings, String> {
    if next == current {
        return Ok(current);
    }
    let autostart_changed = next.start_with_windows != current.start_with_windows;
    if autostart_changed {
        sync_start_with_windows(app, next.start_with_windows)?;
    }
    if let Err(error) = save_settings(app, &next) {
        if autostart_changed {
            let _ = sync_start_with_windows(app, current.start_with_windows);
        }
        return Err(error);
    }
    state.replace(next.clone());
    if let Some(mini) = app.get_webview_window(MINI_LABEL) {
        window::sync_mini_preferences(&mini, &next, &current);
    }
    emit_settings_changed(app, &next);
    Ok(next)
}

fn save_settings(app: &AppHandle, settings: &PersistedSettings) -> Result<(), String> {
    let store = app.store(STORE_FILE).map_err(|error| error.to_string())?;
    let value = serde_json::to_value(settings).map_err(|error| error.to_string())?;
    let previous = store.get(STORE_KEY);
    if previous.as_ref() == Some(&value) {
        return Ok(());
    }
    store.set(STORE_KEY, value);
    if let Err(error) = store.save() {
        match previous {
            Some(value) => store.set(STORE_KEY, value),
            None => {
                store.delete(STORE_KEY);
            }
        }
        return Err(error.to_string());
    }
    Ok(())
}

fn emit_settings_changed(app: &AppHandle, settings: &PersistedSettings) {
    let _ = app.emit(SETTINGS_CHANGED_EVENT, settings);
}

fn validate_settings(value: Option<Value>) -> PersistedSettings {
    let Some(Value::Object(raw)) = value else {
        return PersistedSettings::default();
    };

    let defaults = PersistedSettings::default();
    let legacy_theme = read_string_choice(raw.get("theme"), LEGACY_THEMES)
        .unwrap_or_else(|| defaults.theme.clone());
    let theme = if SHELL_THEMES.contains(&legacy_theme.as_str()) {
        legacy_theme.clone()
    } else {
        shell_from_legacy_theme(&legacy_theme).to_string()
    };
    let art_ambient = read_bool(raw.get("artAmbient"), false);
    let ambient_mode = normalize_ambient_mode(raw.get("ambientMode"))
        .unwrap_or_else(|| ambient_from_legacy_theme(&legacy_theme, art_ambient).to_string());
    let window_mode = read_string_choice(raw.get("windowMode"), WINDOW_MODES)
        .unwrap_or_else(|| defaults.window_mode.clone());
    let mini_widget_content =
        read_string_choice(raw.get("miniWidgetContent"), MINI_WIDGET_CONTENTS)
            .unwrap_or_else(|| defaults.mini_widget_content.clone());
    let lyrics_layout = read_string_choice(raw.get("lyricsLayout"), LYRICS_LAYOUTS)
        .unwrap_or_else(|| defaults.lyrics_layout.clone());
    let lyrics_target_lang = read_string_choice(raw.get("lyricsTargetLang"), LYRICS_TARGET_LANGS)
        .unwrap_or_else(|| defaults.lyrics_target_lang.clone());
    let lyrics_font_family = read_string_choice(raw.get("lyricsFontFamily"), LYRICS_FONT_FAMILIES)
        .unwrap_or_else(|| defaults.lyrics_font_family.clone());
    let lyrics_font_size = read_string_choice(raw.get("lyricsFontSize"), LYRICS_FONT_SIZES)
        .unwrap_or_else(|| defaults.lyrics_font_size.clone());
    let lyrics_side = read_string_choice(raw.get("lyricsSide"), LYRICS_SIDES)
        .unwrap_or_else(|| defaults.lyrics_side.clone());

    PersistedSettings {
        version: VERSION,
        theme,
        art_ambient: ambient_mode != "off",
        ambient_mode,
        vinyl_wobble: read_bool(raw.get("vinylWobble"), defaults.vinyl_wobble),
        film_grain: read_bool(raw.get("filmGrain"), defaults.film_grain),
        lean_back_mode: read_bool(raw.get("leanBackMode"), defaults.lean_back_mode),
        cursor_hide: read_bool(raw.get("cursorHide"), defaults.cursor_hide),
        idle_timeout_seconds: read_idle_timeout(raw.get("idleTimeoutSeconds")),
        always_on_top: read_bool(raw.get("alwaysOnTop"), defaults.always_on_top),
        keyboard_shortcuts_enabled: read_bool(
            raw.get("keyboardShortcutsEnabled"),
            defaults.keyboard_shortcuts_enabled,
        ),
        quit_to_tray: read_bool(raw.get("quitToTray"), defaults.quit_to_tray),
        start_with_windows: read_bool(raw.get("startWithWindows"), defaults.start_with_windows),
        window_mode,
        mini_transparent_mode: read_bool(
            raw.get("miniTransparentMode"),
            defaults.mini_transparent_mode,
        ),
        mini_widget: read_bool(raw.get("miniWidget"), defaults.mini_widget),
        mini_widget_content,
        mini_locked: read_bool(raw.get("miniLocked"), defaults.mini_locked),
        mini_snap: read_bool(raw.get("miniSnap"), defaults.mini_snap),
        vinyl_pressing: read_string_choice(raw.get("vinylPressing"), PRESSINGS)
            .unwrap_or(defaults.vinyl_pressing),
        lyric_motion: read_bool(raw.get("lyricMotion"), defaults.lyric_motion),
        render_quality: read_string_choice(raw.get("renderQuality"), RENDER_QUALITY)
            .unwrap_or(defaults.render_quality),
        gpu_preference: read_string_choice(raw.get("gpuPreference"), GPU_PREFERENCES)
            .unwrap_or(defaults.gpu_preference),
        audio_reactive: read_bool(raw.get("audioReactive"), defaults.audio_reactive),
        lyrics_enabled: read_bool(raw.get("lyricsEnabled"), defaults.lyrics_enabled),
        lyrics_layout,
        lyrics_romanized: read_bool(raw.get("lyricsRomanized"), defaults.lyrics_romanized),
        lyrics_auto_romanize: read_bool(
            raw.get("lyricsAutoRomanize"),
            defaults.lyrics_auto_romanize,
        ),
        lyrics_translated: read_bool(raw.get("lyricsTranslated"), defaults.lyrics_translated),
        lyrics_target_lang,
        lyrics_font_family,
        lyrics_font_size,
        lyrics_side,
    }
}

fn apply_patch(current: &PersistedSettings, patch: SettingsPatch) -> PersistedSettings {
    let mut next = current.clone();

    if let Some(theme) = patch
        .theme
        .filter(|value| SHELL_THEMES.contains(&value.as_str()))
    {
        next.theme = theme;
    }
    if let Some(mode) = patch
        .ambient_mode
        .and_then(|value| normalize_ambient_mode_string(&value))
    {
        next.ambient_mode = mode;
    } else if let Some(value) = patch.art_ambient {
        next.ambient_mode = if value { "auto" } else { "off" }.to_string();
    }
    if let Some(value) = patch.vinyl_wobble {
        next.vinyl_wobble = value;
    }
    if let Some(value) = patch.film_grain {
        next.film_grain = value;
    }
    if let Some(value) = patch.lean_back_mode {
        next.lean_back_mode = value;
    }
    if let Some(value) = patch.cursor_hide {
        next.cursor_hide = value;
    }
    if let Some(value) = patch.idle_timeout_seconds {
        next.idle_timeout_seconds = value.clamp(1, 5);
    }
    if let Some(value) = patch.always_on_top {
        next.always_on_top = value;
    }
    if let Some(value) = patch.keyboard_shortcuts_enabled {
        next.keyboard_shortcuts_enabled = value;
    }
    if let Some(value) = patch.quit_to_tray {
        next.quit_to_tray = value;
    }
    if let Some(value) = patch.start_with_windows {
        next.start_with_windows = value;
    }
    if let Some(window_mode) = patch
        .window_mode
        .filter(|value| WINDOW_MODES.contains(&value.as_str()))
    {
        if window_mode != "mini" {
            next.window_mode = window_mode;
        }
    }
    if let Some(value) = patch.mini_transparent_mode {
        next.mini_transparent_mode = value;
    }
    if let Some(value) = patch.mini_widget {
        next.mini_widget = value;
    }
    if let Some(value) = patch
        .mini_widget_content
        .filter(|v| MINI_WIDGET_CONTENTS.contains(&v.as_str()))
    {
        next.mini_widget_content = value;
    }
    if let Some(value) = patch.mini_locked {
        next.mini_locked = value;
    }
    if let Some(value) = patch.mini_snap {
        next.mini_snap = value;
    }
    if let Some(value) = patch
        .vinyl_pressing
        .filter(|v| PRESSINGS.contains(&v.as_str()))
    {
        next.vinyl_pressing = value;
    }
    if let Some(value) = patch.lyric_motion {
        next.lyric_motion = value;
    }
    if let Some(value) = patch
        .render_quality
        .filter(|v| RENDER_QUALITY.contains(&v.as_str()))
    {
        next.render_quality = value;
    }
    if let Some(value) = patch
        .gpu_preference
        .filter(|v| GPU_PREFERENCES.contains(&v.as_str()))
    {
        next.gpu_preference = value;
    }
    if let Some(value) = patch.audio_reactive {
        next.audio_reactive = value;
    }
    if let Some(value) = patch.lyrics_enabled {
        next.lyrics_enabled = value;
    }
    if let Some(layout) = patch
        .lyrics_layout
        .filter(|value| LYRICS_LAYOUTS.contains(&value.as_str()))
    {
        next.lyrics_layout = layout;
    }
    if let Some(value) = patch.lyrics_romanized {
        next.lyrics_romanized = value;
    }
    if let Some(value) = patch.lyrics_translated {
        next.lyrics_translated = value;
    }
    if let Some(value) = patch.lyrics_auto_romanize {
        next.lyrics_auto_romanize = value;
    }
    if let Some(lang) = patch
        .lyrics_target_lang
        .filter(|value| LYRICS_TARGET_LANGS.contains(&value.as_str()))
    {
        next.lyrics_target_lang = lang;
    }
    if let Some(font) = patch
        .lyrics_font_family
        .filter(|value| LYRICS_FONT_FAMILIES.contains(&value.as_str()))
    {
        next.lyrics_font_family = font;
    }
    if let Some(size) = patch
        .lyrics_font_size
        .filter(|value| LYRICS_FONT_SIZES.contains(&value.as_str()))
    {
        next.lyrics_font_size = size;
    }
    if let Some(side) = patch
        .lyrics_side
        .filter(|value| LYRICS_SIDES.contains(&value.as_str()))
    {
        next.lyrics_side = side;
    }

    next.art_ambient = next.ambient_mode != "off";
    next.version = VERSION;
    next
}

fn sync_start_with_windows(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let autostart = app.autolaunch();
    if autostart.is_enabled().map_err(|error| error.to_string())? == enabled {
        return Ok(());
    }
    if enabled {
        autostart.enable()
    } else {
        autostart.disable()
    }
    .map_err(|error| error.to_string())
}

fn shell_from_legacy_theme(theme: &str) -> &'static str {
    match theme {
        "glass" | "paper" => "glass",
        _ => "noir",
    }
}

fn ambient_from_legacy_theme(theme: &str, art_ambient: bool) -> &'static str {
    match theme {
        "aurora" | "vapor" => "auto",
        "noir" if art_ambient => "auto",
        _ => "off",
    }
}

fn normalize_ambient_mode(value: Option<&Value>) -> Option<String> {
    let value = value?.as_str()?;
    normalize_ambient_mode_string(value)
}

fn normalize_ambient_mode_string(value: &str) -> Option<String> {
    match value {
        "auto" => Some("auto".to_string()),
        "off" => Some("off".to_string()),
        "kawarp" => Some("kawarp".to_string()),
        "aurora" => Some("aurora".to_string()),
        "caustics" | "caustic" => Some("caustics".to_string()),
        "shafts" => Some("shafts".to_string()),
        "beam" => Some("beam".to_string()),
        _ => None,
    }
}

fn read_string_choice(value: Option<&Value>, choices: &[&str]) -> Option<String> {
    let value = value?.as_str()?;
    choices.contains(&value).then(|| value.to_string())
}

fn read_bool(value: Option<&Value>, fallback: bool) -> bool {
    value.and_then(Value::as_bool).unwrap_or(fallback)
}

fn read_idle_timeout(value: Option<&Value>) -> u8 {
    value
        .and_then(Value::as_u64)
        .map(|value| value.clamp(1, 5) as u8)
        .unwrap_or(PersistedSettings::default().idle_timeout_seconds)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn mini_widget_content_defaults_and_roundtrips_camel_case() {
        let defaults = PersistedSettings::default();
        assert_eq!(defaults.version, 2);
        assert!(!defaults.mini_widget);
        assert_eq!(defaults.mini_widget_content, "vinyl");

        let serialized = serde_json::to_value(&defaults).expect("serialize defaults");
        assert_eq!(serialized["miniWidgetContent"], json!("vinyl"));

        let mut with_lyrics = defaults;
        with_lyrics.mini_widget_content = "lyrics".to_string();
        let json = serde_json::to_value(&with_lyrics).expect("serialize lyrics");
        assert_eq!(json["miniWidgetContent"], json!("lyrics"));
        let decoded: PersistedSettings =
            serde_json::from_value(json).expect("deserialize roundtrip");
        assert_eq!(decoded, with_lyrics);
    }

    #[test]
    fn validate_and_serde_default_missing_or_invalid_mini_widget_content() {
        let legacy_v1 = json!({
            "version": 1,
            "theme": "noir",
            "miniWidget": true
        });
        let validated_v1 = validate_settings(Some(legacy_v1));
        assert_eq!(validated_v1.version, 2);
        assert!(validated_v1.mini_widget);
        assert_eq!(validated_v1.mini_widget_content, "vinyl");

        let mut v2_missing = serde_json::to_value(PersistedSettings::default()).unwrap();
        v2_missing
            .as_object_mut()
            .unwrap()
            .remove("miniWidgetContent");
        let deserialized: PersistedSettings =
            serde_json::from_value(v2_missing.clone()).expect("serde default missing field");
        assert_eq!(deserialized.mini_widget_content, "vinyl");
        assert_eq!(
            validate_settings(Some(v2_missing)).mini_widget_content,
            "vinyl"
        );

        let valid_lyrics = json!({
            "version": 2,
            "miniWidget": true,
            "miniWidgetContent": "lyrics"
        });
        assert_eq!(
            validate_settings(Some(valid_lyrics)).mini_widget_content,
            "lyrics"
        );

        for invalid in [json!("invalid"), json!("Lyrics"), json!(42), json!(null)] {
            let payload = json!({
                "version": 2,
                "miniWidgetContent": invalid
            });
            assert_eq!(
                validate_settings(Some(payload)).mini_widget_content,
                "vinyl"
            );
        }
    }

    #[test]
    fn apply_patch_validates_mini_widget_content_without_affecting_mini_widget() {
        let base = PersistedSettings::default();
        let patch_lyrics: SettingsPatch = serde_json::from_value(json!({
            "miniWidgetContent": "lyrics"
        }))
        .expect("deserialize patch");
        let next = apply_patch(&base, patch_lyrics);
        assert!(!next.mini_widget);
        assert_eq!(next.mini_widget_content, "lyrics");
        assert_eq!(next.version, 2);

        let patch_invalid: SettingsPatch = serde_json::from_value(json!({
            "miniWidgetContent": "unknown"
        }))
        .expect("deserialize invalid patch");
        let unchanged = apply_patch(&next, patch_invalid);
        assert_eq!(unchanged.mini_widget_content, "lyrics");

        let patch_toggle = SettingsPatch {
            mini_widget: Some(true),
            ..Default::default()
        };
        let toggled = apply_patch(&next, patch_toggle);
        assert!(toggled.mini_widget);
        assert_eq!(toggled.mini_widget_content, "lyrics");

        let patch_vinyl = SettingsPatch {
            mini_widget_content: Some("vinyl".to_string()),
            ..Default::default()
        };
        let back_to_vinyl = apply_patch(&toggled, patch_vinyl);
        assert!(back_to_vinyl.mini_widget);
        assert_eq!(back_to_vinyl.mini_widget_content, "vinyl");
    }
}
