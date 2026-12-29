# VinylDeck Architecture

VinylDeck is split into a platform-neutral React visual engine and a Windows-specific Tauri backend. The central rule is simple: React renders; Rust owns native integration, CORS-free network resolution, durable settings, and real system media access.

## System Overview

```mermaid
flowchart TB
  subgraph Windows["Windows Runtime"]
    Player["Spotify / Browser / VLC"]
    SMTC["GlobalSystemMediaTransportControls"]
  end

  subgraph Backend["Tauri Rust Backend"]
    Poller["SMTC poller\n500ms light poll"]
    Cache["Metadata/artwork cache"]
    Commands["cmd_smtc_* commands"]
    Lyrics["Lyrics fetch & enrich\ncmd_lyrics_* + cache"]
    Settings["Settings authority"]
    Window["Window/tray lifecycle"]
  end

  subgraph Frontend["React Frontend"]
    Source["PlaybackSource\nMockSource or TauriSource"]
    Store["Zustand cache"]
    Views["MainView / MiniView"]
    Components["Vinyl, LyricsStage, controls, settings, shells"]
  end

  Player --> SMTC
  SMTC --> Poller
  Poller --> Cache
  Poller -->|"media-state-changed"| Source
  Commands --> SMTC
  Source --> Store
  Store --> Views
  Views --> Components
  Components -->|"control intent"| Source
  Source --> Commands
  Components -->|"lyrics fetch/enrich"| Lyrics
  Components -->|"settings intent"| Settings
  Settings -->|"settings-changed"| Store
  Window --> Views
```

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

The poller emits semantic changes immediately and position resyncs periodically. Artwork is cached by source, track, artist, album, and duration so it is not decoded every poll.

## Realtime Lyrics & Enrichment Pipeline

```mermaid
flowchart LR
  Track["Active track metadata"] --> Fetch["cmd_lyrics_fetch\n(LyricsPlus -> BetterLyrics TTML -> LRCLIB)"]
  Fetch --> Parse["Pure parser + offline romanizer\n(word/line/plain/instrumental + Hangul/Kana/Gurmukhi/Devanagari)"]
  Parse --> Stage["LyricsStage\n2-layer 60fps sweep + 3-dot interludes + spring scroll"]
  Parse -->|"Kanji/CJK/other Rom or Tr enabled"| Enrich["cmd_lyrics_enrich\n(per-line bounded-concurrency GTX + dedup cache)"]
  Enrich -->|"in-place Rom + stacked Tr"| Stage
```

- **DOM-Ref Sync Hot Path**: `useLyricsSync` updates React state only when `activeLineIndex` changes. Active-word karaoke fill (`--word-progress` and `data-word-state`) and 3-dot interlude fills (`--dot-0`, `--dot-1`, `--dot-2`) mutate DOM refs directly inside `requestAnimationFrame`. Words render with a dim `.lyrics-word__base` layer and an alpha-masked `.lyrics-word__fill` overlay.
- **Kinetic Lyrics & Calm Motion**: `LyricsStage` reads `settings.lyricMotion`, `prefers-reduced-motion: reduce`, and `html[data-quality="eco"]`. When any calm trigger applies, `data-motion` becomes `calm`, Split View scrolls directly without spring physics, and Compact Strip disables spring entry and layout transitions.
- Steady Full playback uses a single linear Web Animations transform on the disc. The controller reads elapsed animation time before cancelling, preserving the angle when braking, skipping or switching quality. Frame callbacks drive inertia, Eco and the fallback for unavailable Web Animations. Hidden documents stop both paths.
- **Render Quality & Color Extraction**: `useRenderQuality` resolves `settings.renderQuality` (`auto`, `eco`, `full`) using hardware hints (`hardwareConcurrency <= 4` or `deviceMemory <= 4`) and one bounded RAF frame probe while visible and playing. Artwork color extraction runs in `src/lib/vinyl/artworkPalette.ts` with a built-in Oklab pixel quantizer cached across up to 8 covers on a `72x72` canvas.
- **Offline + Per-Line Romanization & Translation**: `src/lib/lyrics/romanize.ts` provides instant, zero-dependency romanization for Korean Hangul, Japanese Kana, Punjabi Gurmukhi, and Hindi Devanagari plus proportional word alignment so enabling `Rom` replaces primary lyrics while keeping karaoke sweep intact. For Kanji/Chinese/Arabic/Cyrillic and translations, `cmd_lyrics_enrich` queries per unique line with bounded concurrency (`5` concurrent requests) to guarantee 1:1 line alignment without newline collapse.
- **Damped-Spring Scroll & Unified Axis**: Split View uses a continuous spring integrator targeting exact `getBoundingClientRect()` deltas with `50%` top/bottom spacers and a `ResizeObserver`. Collapsing the transport chrome dock on Lean-Back idle locks the vinyl platter and active lyric line onto one unified `50vh` horizontal center axis.
- **Auto-Hide**: Tracks resolving as `instrumental` or `not_found` collapse smoothly back to Pure Vinyl without altering `settings.lyricsEnabled`.

## State Ownership

| State                     | Authority                                      | Frontend role                                                            |
| ------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------ |
| Playback in browser dev   | `MockSource`                                   | Visual development only                                                  |
| Playback in Tauri         | Windows SMTC through Rust                      | Render cache and command intent                                          |
| Persisted settings        | Rust settings authority                        | Optimistic UI plus backend-approved snapshots                            |
| Lyrics fetch & enrichment | Rust `lyrics` module (browser fallback in dev) | Pure parsing, offline romanization, 60fps rAF sync, damped-spring scroll |
| Runtime QA flags          | Zustand                                        | Local only                                                               |
| Window mode and lifecycle | Rust window/tray modules                       | Request mode changes                                                     |
| Theme application         | CSS custom properties                          | Apply backend-approved setting                                           |

## Current Visual Surface

The current app exposes two active shells: Noir and Glass. Older Aurora, Vapor, and Paper values remain migration inputs only. Album art still drives the vinyl pressing material and optional Art Ambient glow.

The active vinyl renderer is the CSS/DOM renderer. WebGL vinyl code remains in the repo as a dormant experiment with its feature flag hardcoded off. The center spindle hole is intentionally absent so album artwork remains unobscured.

## Settings Flow

```mermaid
flowchart LR
  UI["Settings UI"] --> Adapter["frontend settings adapter"]
  Adapter --> Invoke["cmd_settings_update/reset"]
  Invoke --> Rust["Rust validation + migration"]
  Rust --> Store["tauri-plugin-store"]
  Rust --> Event["settings-changed"]
  Event --> Zustand["Zustand settings cache"]
  Zustand --> Theme["CSS theme application"]
```

Rust clamps and normalizes settings before persistence. Frontend validation is defensive only. WebViews act as views and controllers rather than durable storage authorities. Mini preferences (`miniTransparentMode`, `miniWidget`, `miniLocked`, `miniSnap`), vinyl preferences (`vinylPressing`, `renderQuality`), and lyrics preferences (`lyricMotion`, `lyricsEnabled`, `lyricsLayout`, `lyricsRomanized`, `lyricsAutoRomanize`, `lyricsTranslated`, `lyricsTargetLang`, `lyricsFontFamily`, `lyricsFontSize`, `lyricsSide`) share the same Rust-owned settings contract.

## Window And Lifecycle Model

```mermaid
stateDiagram-v2
  [*] --> Main
  Main --> Fullscreen: set_window_mode(fullscreen)
  Fullscreen --> Main: set_window_mode(main)
  Main --> Mini: set_window_mode(mini)
  Mini --> Main: set_window_mode(main)
  Main --> HiddenTray: close request
  Mini --> HiddenTray: close request
  HiddenTray --> Main: tray open / left click
  HiddenTray --> [*]: tray quit / Ctrl+Q
```

Main and fullscreen reuse the `main` window. Mini is a separate frameless, transparent-capable, always-on-top WebView window. It starts at `280x280`, resizes between `160` and `600` logical pixels per axis, and supports Standard, Acrylic, and Widget surfaces. `src-tauri/src/window/placement.rs` persists monitor name, logical size, and relative work-area fractions in `mini-placement.json`, restores onto the target display DPI before sizing, enforces `miniLocked` through Windows `SC_MOVE`/`SC_SIZE` filtering, and snaps edges independently on each axis when `miniSnap` is enabled. Returning to main or fullscreen destroys Mini. Close requests hide to tray. Explicit quit destroys windows and exits.

## Implementation Boundaries

- Real in-app and tray playback use SMTC through `src-tauri/src/media/commands.rs`.
- Browser mode remains mock-only by design.
- Shortcut editing UI and splash screen are not implemented.
- Public installer validation is tracked separately from architecture work.

## v2.3.0 Architecture Updates

- **On-Disk Rust LRU Lyrics Cache**: `LyricsState` (`src-tauri/src/lyrics/mod.rs`) loads and atomically persists up to 250 track lyric payloads and 250 enrichment payloads in `app_data_dir()/lyrics_cache_v1.json` via `tokio::task::spawn_blocking` (`*.tmp` + rename). Negative misses stay memory-only so transient offline failures recover automatically after restart.
- **Unified System Tray & SMTC**: `src-tauri/src/tray.rs` invokes `media::commands::smtc_toggle_play_pause`, `smtc_next`, and `smtc_previous` directly and reads the latest live SMTC snapshot from `MediaState` (`std::sync::Mutex<MediaSnapshot>`), updated by `media::poller` and SMTC commands. Legacy `MockMediaAuthority` and `cmd_media_*` commands have been removed.
- **Zero-Shift Karaoke Rendering & Depth-of-Field Focus**: `LyricsStage` renders consistent word-span structure for both inactive and active lines (mounting `.lyrics-word__fill` only on the active line) while `finalizeWords()` preserves source reading order for overlapping background vocals. Distant Split View lines apply distance-scaled blur (`0.8px`–`1.8px`) that clears immediately on hover or manual scroll.
