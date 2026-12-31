mod app_lifecycle;
mod audio;
mod gpu;
mod lyrics;
mod media;
mod settings;
mod tray;
mod updater;
mod window;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Must execute BEFORE Tauri constructs the WebView2 environment so
    // WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS (`--force_high_performance_gpu`) is honored.
    let boot_gpu_pref = gpu::read_boot_gpu_preference();
    let gpu_profile = gpu::initialize_gpu_acceleration(&boot_gpu_pref);

    tauri::Builder::default()
        .manage(gpu::GpuState::new(gpu_profile))
        .manage(audio::AudioState::new())
        .manage(window::WindowModeState::default())
        .manage(media::MediaState::new())
        .manage(settings::SettingsState::new())
        .manage(lyrics::LyricsState::new())
        .manage(updater::UpdaterRuntimeState::new())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_store::Builder::new().build())
        .on_window_event(tray::handle_window_close)
        .invoke_handler(tauri::generate_handler![
            gpu::cmd_gpu_profile,
            audio::cmd_audio_subscribe,
            audio::cmd_audio_unsubscribe,
            media::commands::cmd_smtc_snapshot,
            media::commands::cmd_smtc_play,
            media::commands::cmd_smtc_pause,
            media::commands::cmd_smtc_toggle_play_pause,
            media::commands::cmd_smtc_next,
            media::commands::cmd_smtc_previous,
            media::commands::cmd_smtc_seek,
            settings::cmd_settings_snapshot,
            settings::cmd_settings_update,
            settings::cmd_settings_reset,
            lyrics::cmd_lyrics_fetch,
            lyrics::cmd_lyrics_enrich,
            lyrics::cmd_lyrics_clear_cache,
            app_lifecycle::cmd_quit,
            updater::cmd_update_status,
            updater::cmd_update_check,
            updater::cmd_update_install,
            window::cmd_set_always_on_top,
            window::cmd_set_window_mode,
        ])
        .setup(|app| {
            let app_handle = app.handle().clone();
            tauri::async_runtime::block_on(settings::initialize_settings(app_handle.clone()))?;
            tauri::async_runtime::block_on(lyrics::initialize_lyrics_cache(app_handle));
            media::poller::start_smtc_poller(app.handle().clone());
            tray::setup_tray(app)?;
            updater::initialize(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
