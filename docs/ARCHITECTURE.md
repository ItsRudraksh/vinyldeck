# VinylDeck Architecture

VinylDeck is split into a platform-neutral React + WebGL2 visual engine and a Windows-specific Tauri v2 Rust backend. React renders the turntable, shaders, and lyrics stage; Rust owns Windows SMTC media access, WASAPI loopback FFT, DXGI GPU profiling, Win11 acrylic backdrops, CORS-free lyrics fetching/enrichment, durable settings, and window/tray lifecycle.

## System Overview

```mermaid
flowchart TB
  subgraph Windows["Windows Runtime"]
    Player["Spotify / Browser / VLC"]
    SMTC["GlobalSystemMediaTransportControls"]
    WASAPI["WASAPI Loopback Audio"]
    DXGI["DXGI GPU Adapters"]
  end

  subgraph Backend["Tauri v2 Rust Backend"]
    Poller["SMTC poller (500ms)"]
    Audio["WASAPI FFT thread (60Hz Channel)"]
    GPU["DXGI GPU profiler"]
    Lyrics["Lyrics fetch, AI/GTX enrich + LRU cache"]
    Settings["Settings authority (settings.json v2)"]
    Window["Window, Win11 Acrylic, Mini placement & tray"]
    Updater["Windows updater and installer handoff"]
  end

  subgraph Frontend["React + WebGL2 Frontend"]
    Source["PlaybackSource (TauriSource / MockSource)"]
    UpdateControls["Settings update controls"]
    Reactor["audioReactor (8-float telemetry)"]
    Store["Zustand state cache"]
    Palette["Oklab quantizer + 16-craft pressingEngine"]
    Disc["VinylPbrCanvas (WebGL2 PBR + CSS fallback)"]
    Ambient["AmbientShaderCanvas (WebGL2 450ms crossfade)"]
    Stage["LyricsStage (60fps DOM-ref sweep)"]
  end

  Player --> SMTC --> Poller -->|"media-state-changed"| Source --> Store
  WASAPI --> Audio -->|"32B/frame Channel"| Reactor --> Disc
  Reactor --> Ambient
  DXGI --> GPU --> Store
  Store --> Palette --> Disc
  Palette -->|"getPairedAmbientMode()"| Ambient
  Store --> Stage
  Stage <-->|"cmd_lyrics_*"| Lyrics
  Store <-->|"cmd_settings_* / settings-changed"| Settings
  Window --> Store
  Releases["GitHub Releases"] -->|"HTTPS manifest and signed installer"| Updater
  Updater <-->|"cmd_update_* / update-status-changed"| UpdateControls
```

VinylDeck stages verified installers in memory. Tauri chooses the package for the installed format, verifies the package signature with the embedded public key, and checks that the signed version matches the manifest. The frontend displays status and requests checks or installation through Rust commands. The tray and window lifecycle apply a pending update on a full quit.

## Playback Flow

```mermaid
sequenceDiagram
  participant App as App.tsx
  participant Source as TauriSource
  participant Rust as Rust media commands
  participant Poller as SMTC poller
  participant UI as React views
  participant SMTC as Windows SMTC

  App->>Source: createPlaybackSource().start()
  Source->>Rust: cmd_smtc_snapshot()
  Rust->>SMTC: read current session
  Rust-->>Source: MediaSnapshot or null
  Source-->>UI: PlaybackState
  loop every 500ms
    Poller->>SMTC: read lightweight timeline/capabilities
    Poller->>SMTC: read metadata/artwork on semantic change
    Poller-->>Source: media-state-changed
    Source-->>UI: PlaybackState
  end
  UI->>Source: play/pause/next/previous/seek intent
  Source->>Rust: cmd_smtc_* command
  Rust->>SMTC: request action
```

The poller emits semantic changes immediately and position resyncs periodically. Artwork is cached by `source_id + track + artist + album + duration` so it is never decoded redundantly on every poll.

## Visual Engine: Oklab Extraction, WebGL2 PBR Discs & GPU Ambient

- **Salient Oklab Palette Extraction (`src/lib/vinyl/artworkPalette.ts`)**: Samples album art onto a `72×72` canvas (bounded 8-cover cache), crops edge borders, applies center vignette weighting, attenuates skin tones in YCbCr space, clusters dominant hues in a 30° circular excited-hue window, gates neon accents at `>= 0.8%` coverage, and counts structural `hueFamilies` at `>= 2.5%`.
- **16-Craft Pressing Engine (`src/lib/vinyl/pressingEngine.ts`)**: Maps extracted Oklab palettes + deterministic artist/album seed to all 16 physical crafts (`black`, `marble`, `liquid`, `dubplate`, `ceramic`, `frosted`, `cdr`, `kintsugi`, `dichroic`, `clear`, `smoke`, `splatter`, `split`, `core`, `galaxy`, `pinwheel`). Darkened yellows (`75°–125°` OKLCH) rotate `-12°` to `-18°` toward warm amber so gold/yellow covers stay rich instead of turning olive.
- **WebGL2 PBR Vinyl Renderer (`VinylPbrCanvas.tsx`, `src/lib/vinyl/shaders/pbrDisc.glsl.ts`)**: Renders anisotropic groove speculars, subsurface transmission, interference iridescence, metallic brushing, and ceramic/stoneware roughness in WebGL2 (with CSS fallback under Eco/no-WebGL). Polar noise functions use periodic `sin`/`cos` phases to prevent 9-o'clock `atan` branch-cut seams. The center spindle hole is intentionally absent so label artwork stays unobstructed.
- **GPU Ambient Shaders & Curated Auto-Pairing (`AmbientShaderCanvas.tsx`)**: Renders `kawarp`, `caustics` (multi-octave wave interference), `shafts` (volumetric studio beams + fine dust motes), `beam`, `aurora` (full-bleed iridescent curtains), or `off`, with dedicated Noir and high-key Glass palettes and 450 ms GPU shader crossfades (`uPrevMode` / `uModeMix`). When `ambientMode` is `"auto"` (default), `getPairedAmbientMode()` pairs each resolved vinyl craft to its complementary shader.
- **WASAPI Loopback FFT & Calm Motion (`src-tauri/src/audio/mod.rs`, `src/lib/audio/audioReactor.ts`)**: Streams 32-byte `AudioTelemetryFrame` frames (`sub_bass`, `bass`, `vocals`, `air`, `rms`, `flux`, `beat_onset`, `vocal_onset`) at 60 Hz over a Tauri `Channel`. Motion stays calm and non-looming — no beat-synced zoom/thump scaling on the disc, lyrics, or backgrounds.

## Realtime Lyrics & Enrichment Pipeline

```mermaid
flowchart LR
  Track["Active track metadata"] --> Fetch["cmd_lyrics_fetch\n(LyricsPlus -> KuGou KRC -> BetterLyrics TTML -> LRCLIB)"]
  Fetch --> Parse["Pure parsers + timingSynthesizer + offline romanizer\n(word/line/plain/instrumental + Hangul/Kana/Gurmukhi/Devanagari)"]
  Parse --> Stage["LyricsStage\nfeathered 2-layer 60fps sweep + 3-dot interludes + spring scroll"]
  Parse -->|"Kanji/CJK/other Rom or Tr enabled"| Enrich["cmd_lyrics_enrich\n(BYOK AI Gemini/OpenAI or bounded-concurrency GTX + dedup cache)"]
  Enrich -->|"in-place Rom + stacked Tr"| Stage
```

- **DOM-Ref Sync Hot Path**: `useLyricsSync` updates React state only when `activeLineIndex` changes. Active-word feathered karaoke fill (`--word-progress` and `data-word-state`) and 3-dot interlude fills (`--dot-0`, `--dot-1`, `--dot-2`) mutate DOM refs directly inside `requestAnimationFrame`.
- **Prosodic Word Timing Synthesis**: When a track only provides line-synced LRC timestamps, `src/lib/lyrics/timingSynthesizer.ts` synthesizes natural syllable-weighted word timing so feathered karaoke sweep works smoothly.
- **On-Disk Rust LRU Lyrics Cache**: `LyricsState` (`src-tauri/src/lyrics/mod.rs`) atomically persists up to 250 fetched track payloads and 250 enrichment records in `app_data_dir()/lyrics_cache_v1.json` (`*.tmp` + rename). Negative misses stay memory-only so offline failures recover automatically.
- **Kinetic Lyrics & Calm Motion**: `LyricsStage` respects `settings.lyricMotion`, `prefers-reduced-motion: reduce`, and `html[data-quality="eco"]`, switching to calm direct scrolling when any calm trigger is active.
- **Auto-Hide**: Tracks resolving as `instrumental` or `not_found` collapse smoothly back to Pure Vinyl without mutating `settings.lyricsEnabled`.

## State Ownership

| State | Authority | Frontend role |
| --- | --- | --- |
| Playback in browser dev | `MockSource` | Visual development only |
| Playback in Tauri | Windows SMTC through Rust | Render cache and command intent |
| Audio spectrum telemetry | Rust WASAPI loopback thread | 60 Hz Channel consumer (`audioReactor`) |
| GPU adapter profile | Rust DXGI profiler (`gpu.rs`) | Startup query + `gpuPreference` setting |
| Persisted settings | Rust settings authority (`settings.json` v2) | Optimistic UI + backend-approved snapshots |
| Lyrics fetch & enrichment | Rust `lyrics` module (browser fallback in dev) | Pure parsing, timing synthesis, offline romanization, 60 fps rAF sync |
| Window mode, acrylic & Mini bounds | Rust `window` / `tray` modules | Request mode/surface changes |
| Runtime QA flags | Zustand | Local only |

## Window And Lifecycle Model

```mermaid
stateDiagram-v2
  [*] --> Main
  Main --> Fullscreen: set_window_mode(fullscreen)
  Fullscreen --> Main: set_window_mode(main)
  Main --> Mini: set_window_mode(mini)
  Mini --> Main: set_window_mode(main)
  Main --> HiddenTray: close request (quitToTray=true)
  Mini --> HiddenTray: close request (quitToTray=true)
  HiddenTray --> Main: tray open / left click
  HiddenTray --> [*]: tray quit / Ctrl+Q
```

Main and Fullscreen reuse the `main` window (with Win11 persistent frosted acrylic via `src-tauri/src/window/backdrop.rs`). Mini (`M`) is a separate frameless, transparent-capable, always-on-top WebView window starting at `280×280`, resizable between `160` and `600` logical pixels per axis, shared across four surfaces (**Standard**, live single-tint **Acrylic**, **Vinyl Widget**, and **Lyrics Widget**) selected via **Settings → App → Advanced → Mini Surface**, `B`, or the Mini context menu (`src/lib/settings/miniSurface.ts`). `miniWidgetContent` (`"vinyl"` default, `"lyrics"`) selects the widget content when `miniWidget` is enabled; Lyrics Widget renders `LyricsStage` (`presentation="widget"`, `layout="strip"`) using shared font, formatting, romanization, translation, and calm-motion settings independently of Main's Show Lyrics toggle (with seeking disabled in Mini). `sync_mini_surface` in `backdrop.rs` serializes Acrylic (`accent_flags = 0`, transparent WebView background), DWM border/rounding removal (`DWMWA_COLOR_NONE`, `DWMWCP_DONOTROUND`), and shadow state on the window thread. `src-tauri/src/window/placement.rs` persists monitor name, logical size, and relative work-area fractions in `mini-placement.json`, enforces `miniLocked` via `SC_MOVE`/`SC_SIZE` filtering, and snaps edges independently on each axis when `miniSnap` is enabled. Returning to Main or Fullscreen destroys Mini.
