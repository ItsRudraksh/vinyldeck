# Tauri API Reference (v2.6.0)

Internal command, Channel, and event contract between the React frontend and the Tauri v2 Rust backend (`src-tauri/src/lib.rs`).

## Playback Snapshot & Events

`MediaSnapshot` maps to the frontend `PlaybackState`.

| Field | Type | Notes |
| --- | --- | --- |
| `track` | `string` | Empty when no media or metadata missing |
| `artist` | `string` | Empty when unavailable |
| `album` | `string` | Empty when unavailable |
| `artworkDataUrl` | `string \| null` | PNG/JPEG data URL, bounded by backend artwork guard |
| `duration` | `number` | Seconds; may be `0` when unknown |
| `position` | `number` | Seconds |
| `isPlaying` | `boolean` | Current playback state |
| `sourceName` | `string` | Friendly source label when known |
| `sourceId` | `string` | Raw session/source identity |
| `canSeek` | `boolean` | Enables seek UI and shortcut paths |
| `canSkip` | `boolean` | Enables previous/next |
| `canControl` | `boolean` | Enables play/pause/control surface |

| Event | Payload | Meaning |
| --- | --- | --- |
| `media-state-changed` | `MediaSnapshot` | Semantic media change, capability change, periodic position resync, or clean empty state |

## SMTC Commands

Used by `TauriSource` in desktop mode (and shared with `src-tauri/src/tray.rs` via `media::commands`).

| Command | Args | Return |
| --- | --- | --- |
| `cmd_smtc_snapshot` | none | `MediaSnapshot \| null` |
| `cmd_smtc_play` | none | `MediaSnapshot \| null` |
| `cmd_smtc_pause` | none | `MediaSnapshot \| null` |
| `cmd_smtc_toggle_play_pause` | none | `MediaSnapshot \| null` |
| `cmd_smtc_next` | none | `MediaSnapshot \| null` |
| `cmd_smtc_previous` | none | `MediaSnapshot \| null` |
| `cmd_smtc_seek` | `seconds: number` | `MediaSnapshot \| null` |

Command responses are not the UI source of truth. The frontend sends intent and treats `media-state-changed` poller events as canonical state.

## Audio Reactivity Commands (WASAPI Loopback FFT)

Defined in `src-tauri/src/audio/mod.rs` and consumed by `src/lib/audio/audioReactor.ts`.

| Command | Args | Return | Meaning |
| --- | --- | --- | --- |
| `cmd_audio_subscribe` | `onFrame: Channel<InvokeResponseBody>` | `Result<(), String>` | Starts (or rebinds) the 60 Hz Windows WASAPI loopback FFT capture thread |
| `cmd_audio_unsubscribe` | none | `Result<(), String>` | Stops loopback capture and releases the channel |

Each Channel message is a raw 32-byte little-endian `AudioTelemetryFrame` (`8 × f32`):
- `[0]` `sub_bass` (20–60 Hz)
- `[1]` `bass` (60–250 Hz)
- `[2]` `vocals` (250–2000 Hz)
- `[3]` `air` (2000–16000 Hz)
- `[4]` `rms` (overall loudness `0..1`)
- `[5]` `flux` (half-wave rectified spectral flux `0..1`)
- `[6]` `beat_onset` (`0` or `1` pulse, 120 ms refractory)
- `[7]` `vocal_onset` (`0` or `1` pulse in 250–4000 Hz band, 95 ms refractory)

## GPU Profiling Command

Defined in `src-tauri/src/gpu.rs` and consumed by `src/lib/gpu/index.ts`.

| Command | Args | Return | Meaning |
| --- | --- | --- | --- |
| `cmd_gpu_profile` | none | `GpuProfile` | Returns DXGI adapter inventory (`hasDiscreteGpu`, `discreteGpuName`, `integratedGpuName`, `activePolicy`, `webviewDgpuForced`, `adapters`) |

## Lyrics Commands

Defined in `src-tauri/src/lyrics/mod.rs` with CORS-free HTTP fetching and atomic on-disk LRU caching (`app_data_dir()/lyrics_cache_v1.json`).

| Command | Args | Return | Meaning |
| --- | --- | --- | --- |
| `cmd_lyrics_fetch` | `query: { track, artist, album, duration, bypassCache }` | `RawLyricsResponse \| null` | Multi-tier fetch across LyricsPlus, KuGou KRC, BetterLyrics TTML, and LRCLIB |
| `cmd_lyrics_enrich` | `query: { trackKey, lines, targetLang, aiProvider?, aiApiKey? }` | `LyricsEnrichResponse \| null` | Stanza-aware BYOK AI literary translation (Gemini 2.5 Flash / OpenAI GPT-4o Mini) when configured, or bounded-concurrency (`5` workers, chorus-deduplicated) free GTX romanization & translation |
| `cmd_lyrics_clear_cache` | none | `void` | Clears `lyrics_cache_v1.json` and in-memory LRU caches |

## Settings Commands & Events

Defined in `src-tauri/src/settings/mod.rs` (persisted in `settings.json`, schema `version: 2`).

| Command / Event | Args / Payload | Meaning |
| --- | --- | --- |
| `cmd_settings_snapshot` | none | Load sanitized persisted settings |
| `cmd_settings_update` | partial settings patch | Validate, persist, sync side effects (autostart, Mini lock/backdrop), and emit snapshot |
| `cmd_settings_reset` | none | Reset to defaults |
| `settings-changed` | `PersistedSettings` | Backend-approved settings snapshot broadcast to all windows |

Persisted fields (`src/lib/settings/types.ts`):
- **Appearance & Ambient**: `theme` (`"noir" | "glass"`), `ambientMode` (`"auto" | "off" | "kawarp" | "caustics" | "shafts" | "beam" | "aurora"`), `artAmbient` (legacy derived boolean), `filmGrain`.
- **Vinyl & Performance**: `vinylPressing` (`"auto"` + 16 crafts: `"black" | "marble" | "liquid" | "dubplate" | "ceramic" | "frosted" | "cdr" | "kintsugi" | "dichroic" | "clear" | "smoke" | "splatter" | "split" | "core" | "galaxy" | "pinwheel"`), `vinylWobble`, `renderQuality` (`"auto" | "eco" | "full"`), `gpuPreference` (`"auto" | "dgpu" | "igpu"`), `audioReactive`.
- **Lyrics**: `lyricsEnabled`, `lyricMotion`, `lyricsLayout` (`"split" | "strip"`), `lyricsRomanized`, `lyricsAutoRomanize`, `lyricsTranslated`, `lyricsTargetLang` (`"en" | "es" | "fr" | "de" | "hi" | "pa" | "ja" | "ko" | "zh" | "pt" | "ar" | "ru"`), `lyricsFontFamily` (`"display" | "sans" | "serif" | "mono"`), `lyricsFontSize` (`"sm" | "md" | "lg" | "xl"`), `lyricsSide` (`"right" | "left"`).
- **Window & System**: `windowMode` (`"main" | "fullscreen" | "mini"`), `alwaysOnTop`, `leanBackMode`, `cursorHide`, `idleTimeoutSeconds`, `miniTransparentMode`, `miniWidget`, `miniWidgetContent` (`"vinyl" | "lyrics"`, default `"vinyl"`), `miniLocked`, `miniSnap`, `keyboardShortcutsEnabled`, `quitToTray`, `startWithWindows`.

When `miniWidget` is `true`, `miniWidgetContent` selects **Vinyl Widget** (`"vinyl"`) or **Lyrics Widget** (`"lyrics"`). Missing or invalid `miniWidgetContent` values fall back to `"vinyl"` on load/validation/serde default so existing widget configs stay on Vinyl Widget. When `miniWidget` is `false`, `miniTransparentMode` selects **Acrylic** (`true`) or **Standard** (`false`). `src/lib/settings/miniSurface.ts` shares the cycle order across **Settings → App → Advanced → Mini Surface**, `B` in Mini, and the Mini right-click menu.

Legacy theme values (`aurora`, `vapor`, `paper`) migrate automatically into `noir` / `glass` + `ambientMode`.

## Window & Lifecycle Commands

Defined in `src-tauri/src/window/mod.rs` and `src-tauri/src/app_lifecycle.rs`.

| Command | Args | Meaning |
| --- | --- | --- |
| `cmd_set_window_mode` | `mode: "main" \| "fullscreen" \| "mini"` | Switch render/window mode and manage Mini WebView lifecycle |
| `cmd_set_always_on_top` | `enabled: boolean` | Apply native always-on-top |
| `cmd_quit` | none | Destroy windows cleanly and exit process |

Close requests hide to tray when `quitToTray` is `true` and exit when `false`. `startWithWindows` syncs directly with `tauri-plugin-autostart`. Mini placement persists monitor name, logical size (`160`–`600` px per axis), and work-area fractions in `mini-placement.json`.

## Desktop Updater Contract (v2.6.0)

- **Feed URL & format**: Fetches stable `latest.json` from GitHub Releases over HTTPS with format keys distinguishing NSIS EXE and MSI updater packages.
- **Check cadence**: Runs roughly `10s` after startup and every `24h` while the app remains running.
- **Download & install semantics**: Signed updater packages download in the background without interrupting playback or UI availability. Staged updates apply on **full quit** (no reopen) or via manual **Settings → App → About** apply & restart. Close-to-tray alone does **not** apply a pending update.
- **Signatures**: Updater package signatures (`.sig`) are verified by Tauri and are distinct from Windows Authenticode code signing.
- **Manual baseline**: Installs on `v2.5.0` or earlier require a one-time manual upgrade using the same installer type (EXE or MSI).
