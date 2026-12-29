# Tauri API Reference

This is the internal command/event contract between the React app and the Tauri backend.

## Playback Snapshot

`MediaSnapshot` maps to the frontend `PlaybackState`.

| Field            | Type             | Notes                                               |
| ---------------- | ---------------- | --------------------------------------------------- |
| `track`          | `string`         | Empty when no media or metadata missing             |
| `artist`         | `string`         | Empty when unavailable                              |
| `album`          | `string`         | Empty when unavailable                              |
| `artworkDataUrl` | `string \| null` | PNG/JPEG data URL, bounded by backend artwork guard |
| `duration`       | `number`         | Seconds; may be `0` when unknown                    |
| `position`       | `number`         | Seconds                                             |
| `isPlaying`      | `boolean`        | Current playback state                              |
| `sourceName`     | `string`         | Friendly source label when known                    |
| `sourceId`       | `string`         | Raw session/source identity                         |
| `canSeek`        | `boolean`        | Enables seek UI and shortcut paths                  |
| `canSkip`        | `boolean`        | Enables previous/next                               |
| `canControl`     | `boolean`        | Enables play/pause/control surface                  |

## Playback Events

| Event                 | Payload         | Meaning                                                                        |
| --------------------- | --------------- | ------------------------------------------------------------------------------ |
| `media-state-changed` | `MediaSnapshot` | Current media changed, controls changed, position resync, or clean empty state |

## SMTC Commands

These commands are used by `TauriSource` in desktop mode.

| Command                      | Args              | Return                  |
| ---------------------------- | ----------------- | ----------------------- |
| `cmd_smtc_snapshot`          | none              | `MediaSnapshot \| null` |
| `cmd_smtc_play`              | none              | `MediaSnapshot \| null` |
| `cmd_smtc_pause`             | none              | `MediaSnapshot \| null` |
| `cmd_smtc_toggle_play_pause` | none              | `MediaSnapshot \| null` |
| `cmd_smtc_next`              | none              | `MediaSnapshot \| null` |
| `cmd_smtc_previous`          | none              | `MediaSnapshot \| null` |
| `cmd_smtc_seek`              | `seconds: number` | `MediaSnapshot \| null` |

Command responses are not the UI source of truth. The frontend sends intent, then accepts poller events as canonical state.

## Tray Media Control Path

Both the in-app controls and the system tray menu invoke the SMTC helpers in `src-tauri/src/media/commands.rs` (`smtc_toggle_play_pause`, `smtc_previous`, `smtc_next`) and read live state from `MediaState`.

## Lyrics Commands

These commands run CORS-free HTTP fetches with persistent on-disk LRU caching inside `src-tauri/src/lyrics/mod.rs`.

| Command | Args | Return | Meaning |
| --- | --- | --- | --- |
| `cmd_lyrics_fetch` | `query: { track, artist, album, duration, bypassCache }` | `RawLyricsResponse \| null` | Resolves word/syllable or line-synced lyrics across LyricsPlus, BetterLyrics TTML, and LRCLIB |
| `cmd_lyrics_enrich` | `query: { trackKey, lines, targetLang }` | `LyricsEnrichResponse \| null` | Per-line bounded-concurrency (`5` workers, chorus-deduplicated) romanization and translation enrichment returning `{ sourceLang, romanizedLines, translatedLines }` |
| `cmd_lyrics_clear_cache` | none | `void` | Clears the persistent on-disk JSON LRU lyrics cache in `app_data_dir()/lyrics_cache_v1.json` |

## Settings Commands And Events

| Command/Event           | Args/Payload       | Meaning                              |
| ----------------------- | ------------------ | ------------------------------------ |
| `cmd_settings_snapshot` | none               | Load sanitized persisted settings    |
| `cmd_settings_update`   | partial settings   | Validate, persist, and emit settings |
| `cmd_settings_reset`    | none               | Reset to defaults                    |
| `settings-changed`      | persisted settings | Backend-approved settings snapshot   |

Current persisted settings fields include `theme`, `ambientMode`, `artAmbient`, `vinylWobble`, `filmGrain`, `leanBackMode`, `cursorHide`, `idleTimeoutSeconds`, `alwaysOnTop`, `keyboardShortcutsEnabled`, `quitToTray`, `startWithWindows`, `windowMode`, `miniTransparentMode`, `miniWidget`, `miniLocked`, `miniSnap`, `vinylPressing` (`"auto" | "black" | "clear" | "smoke" | "marble" | "splatter" | "split" | "core" | "galaxy" | "pinwheel"`), `renderQuality` (`"auto" | "eco" | "full"`), `lyricMotion`, `lyricsEnabled`, `lyricsLayout` (`"split" | "strip"`), `lyricsRomanized`, `lyricsAutoRomanize`, `lyricsTranslated`, `lyricsTargetLang` (`"en" | "es" | "fr" | "de" | "hi" | "pa" | "ja" | "ko" | "zh" | "pt" | "ar" | "ru"`), `lyricsFontFamily` (`"display" | "sans" | "serif" | "mono"`), `lyricsFontSize` (`"sm" | "md" | "lg" | "xl"`), and `lyricsSide` (`"right" | "left"`).

Mini surface selection derives from `miniWidget` and `miniTransparentMode`. Standard is both false. Acrylic enables `miniTransparentMode` with `miniWidget` false and applies Windows Acrylic to the Mini window. Widget enables `miniWidget`, disables window shadow, and overrides Acrylic. Main and fullscreen ignore these fields.

The active shell choices are `noir` and `glass`. Legacy theme values `aurora`, `vapor`, and `paper` are migrated into the current shell/ambient model rather than exposed as live choices.

## Window And Lifecycle Commands

| Command                       | Args                                     | Meaning                    |
| ----------------------------- | ---------------------------------------- | -------------------------- |
| `cmd_set_window_mode`         | `mode: "main" \| "fullscreen" \| "mini"` | Switch render/window mode  |
| `cmd_set_always_on_top`       | `enabled: boolean`                       | Apply native always-on-top |
| `cmd_get_current_window_mode` | none                                     | Return current render mode |
| `cmd_quit` | none | Explicit process quit |

Close button behavior is handled by Rust window events and hides app windows to tray.
When `quitToTray` is `false`, closing main/mini requests explicit app quit instead.
When `startWithWindows` changes, the backend syncs the desired state to the Tauri autostart plugin.
Mini mode creates a separate transparent-capable, frameless, always-on-top WebView window. It starts at `280x280`, resizes between `160` and `600` logical pixels per axis, and saves monitor name, size, and relative work-area fractions in `mini-placement.json`. Edge snapping applies independently on each axis when `miniSnap` is enabled and `miniLocked` is false. Returning to main or fullscreen destroys the Mini window.
