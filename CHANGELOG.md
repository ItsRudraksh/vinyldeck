# Changelog

All notable changes to VinylDeck are documented in this file.

## [Unreleased]

### Changed
- Redesigned the Windows launch page and four guides with current app captures, accessible mobile navigation, an interactive record preview, and unsigned installer and SHA-256 guidance before download.

### Removed
- Retired the Android project and removed obsolete development branches.

## [2.6.0] - 2026-12-31

### Added
- **Desktop Background Updater**: Checks GitHub Releases over HTTPS for stable `latest.json` (with installer format keys matching NSIS EXE vs. MSI) roughly 10 seconds after startup and every 24 hours while running.
- **Non-Disruptive Signed Downloads & Deferred Install**: Downloads signed updater packages in the background so VinylDeck stays available during playback. Staged updates install automatically on **full quit** (with no reopen) or immediately on demand from **Settings → App → About** via apply & restart. Close-to-tray alone does **not** apply a pending update.
- **Repeatable Windows Release Pipeline**: Added documented tag-driven release process (`vX.Y.Z` from `main`) backed by `.github/workflows/windows-release.yml` using `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repository Actions secrets (with optional local Windows release builds when the signing key is provided). Publishes EXE, MSI, `latest.json`, `SHA256SUMS`, and updater signature files (`.sig`).

### Notes
- **One-Time Manual Upgrade**: Users on `v2.5.0` or earlier must perform a one-time manual upgrade to `v2.6.0` by downloading the **same installer type** (EXE or MSI) they already have installed.
- **Signing Distinction**: Tauri updater package signatures verify update integrity and authenticity inside the app; they are distinct from Windows Authenticode code signing.
- [Windows release (v2.6.0)](https://github.com/ItsRudraksh/vinyldeck/releases/tag/v2.6.0)

## [2.5.0] - 2026-12-31

### Added
- **Frameless Lyrics Widget**: Added **Lyrics Widget** as a fourth Mini surface sharing the same frameless native Mini window (`160`–`600` px per axis). Open Mini with `M`, select it under **Settings → App → Advanced → Mini Surface**, or cycle **Standard**, **Acrylic**, **Vinyl Widget**, and **Lyrics Widget** with `B` or the Mini right-click menu. Uses `LyricsStage` (`widget` presentation, `strip` layout) and shares font family/size, romanization, translation, and calm-motion settings while Main keeps its own Show Lyrics toggle.
- **Mini Surface Setting (`miniWidgetContent`)**: Added `miniWidgetContent` (`"vinyl"` default, `"lyrics"`) to Rust-owned `settings.json` v2 so existing widget configs stay on Vinyl Widget; shared surface cycling logic lives in `src/lib/settings/miniSurface.ts`.

### Fixed
- **Live Mini Acrylic**: Restored single-tint native Windows Acrylic (`accent_flags = 0`, transparent WebView background) so background colors remain visible through blur in Noir and Glass, including when Mini loses focus.
- **Frameless Widget Chrome**: `sync_mini_surface` clears the native backdrop, DWM border, and corner rounding (`DWMWA_COLOR_NONE`, `DWMWCP_DONOTROUND`) when opening Widget directly or switching via `B` or the Mini context menu.

### Notes
- Windows x64 EXE and MSI installers are available from GitHub. [Windows release](https://github.com/ItsRudraksh/vinyldeck/releases/tag/v2.5.0)

## [2.4.0] - 2026-12-30

### Added
- **WebGL2 PBR Vinyl Renderer & 16 Physical Crafts**: Replaced the legacy CSS-only disc with a procedural WebGL2 physically based vinyl shader (`VinylPbrCanvas.tsx`, `pbrDisc.glsl.ts`) supporting `Auto` plus 16 selectable crafts: **Classic Black**, **Veined Marble**, **Liquid-Filled**, **Brushed Dubplate**, **Stoneware Ceramic**, **Frosted Glass**, **Holographic CD-R**, **Kintsugi Gold**, **Dichroic Crystal**, **Clear**, **Smoke**, **Splatter**, **Split**, **Core**, **Galaxy**, and **Pinwheel**. All 16 crafts are now eligible in `Auto` mode.
- **Procedural GPU Ambient Shaders & Curated Auto-Pairing**: Added WebGL2 full-bleed atmospheric shaders (`AmbientShaderCanvas.tsx`) with 7 modes — **Auto** (default), **Kawarp** (domain-warped fluid), **Caustics** (multi-octave wave-interference refraction), **Shafts** (volumetric studio rays with fine dust motes), **Beam** (feathered light wash), **Aurora** (iridescent full-bleed curtains), and **Off** — paired automatically to each vinyl craft via `getPairedAmbientMode()` with smooth 450 ms GPU crossfades and dedicated Noir + high-key Glass palettes.
- **Real-Time WASAPI Loopback Audio Reactivity**: Added a 60 Hz Windows WASAPI loopback FFT engine (`src-tauri/src/audio/mod.rs`) streaming 32-byte little-endian `AudioTelemetryFrame` packets (Sub-Bass, Bass, Vocals, Air, RMS, Spectral Flux, Beat Onset, Vocal Onset) over a Tauri `Channel` into `src/lib/audio/audioReactor.ts` (`audioReactive` setting).
- **DXGI GPU Adapter Profiling**: Added `src-tauri/src/gpu.rs` (`cmd_gpu_profile`) and the `gpuPreference` setting (`auto` / `dgpu` / `igpu`) so hybrid laptops can inspect adapters and control WebView2 GPU selection.
- **KuGou KRC Lyrics & Prosodic Timing Synthesizer**: Added KuGou KRC word/syllable-timed lyrics to the Rust fetch cascade (`cmd_lyrics_fetch`) and `src/lib/lyrics/timingSynthesizer.ts` to synthesize smooth word-level sweep timing when only line-synced lyrics are available.
- **Optional BYOK AI Literary Translation**: Added optional stanza-aware AI lyric translation (**Gemini 2.5 Flash** or **OpenAI GPT-4o Mini**) in `src-tauri/src/lyrics/mod.rs` and **Settings -> Lyrics**, falling back automatically to free zero-key GTX translation.
- **Windows 11 Persistent Frosted Acrylic & Mini Window Placement**: Added dynamic `SetWindowCompositionAttribute` acrylic (`src-tauri/src/window/backdrop.rs`), resizable `160`–`600` px Mini player (`miniWidget`, `miniTransparentMode`, `miniLocked`, `miniSnap`), monitor-relative placement persistence in `mini-placement.json` (`src-tauri/src/window/placement.rs`), and a Mini right-click context menu.
- **1080 × 1080 Pressing Card Export**: Right-click Main or Fullscreen to copy an original 1080 × 1080 PNG pressing card (`src/lib/pressingCard.ts`) to the clipboard without including copyrighted artwork, lyrics, or desktop pixels.
- **Expanded Keyboard Shortcuts**: Added `V` (cycle vinyl pressing), `Shift+V` (toggle `Auto` ↔ last manual pressing), `Shift+A` (cycle ambient mode), `K` (cycle lyrics layout), and Mini-mode `B` (cycle surface), `L` (lock/unlock), and `G` (toggle edge snap).
- **Render Quality & Kinetic Motion Controls**: Added `renderQuality` (`auto`, `eco`, `full`) via `useRenderQuality` and `lyricMotion` with automatic calm fallback under Eco quality or Windows reduced motion.

### Changed
- **Salient Oklab Album-Art Palette Extraction**: Replaced `fast-average-color` with a built-in Oklab quantizer (`src/lib/vinyl/artworkPalette.ts`) featuring border cropping, center vignette weighting, YCbCr skin-tone attenuation, 30° excited-hue clustering, 0.8% neon accent gating, and warm-amber hue-shifting for darkened yellows so gold/yellow covers never muddy into olive-green.
- **Calm, Non-Looming Audio Motion**: Removed all on-beat zoom/thump scaling and bass width-stretching from lyrics (`useLyricsSync.ts`, `LyricsStage.css`), Kawarp ambient shaders (`AmbientShaderCanvas.tsx`), and PBR disc key-light flashes (`pbrDisc.glsl.ts`) in favor of smooth vocal-driven sheen and atmospheric flow.
- **Feathered Kinetic Word Sweep & Minimalist Settings**: Refined active-word karaoke sweep feathering, Gurmukhi/Hindi/Hangul/Kana offline romanization accuracy (`src/lib/lyrics/romanize.ts`), and reorganized the Settings modal.
- **Serialized Persistence & Code Splitting**: Serialized settings updates and on-disk lyrics cache writes, eliminated tray artwork cloning per refresh, and split Main, Mini, and pressing-card rendering into separate chunks.

### Fixed
- **Polar `atan` 9-o'clock Seam**: Eliminated the radial branch-cut seam on **Dichroic Crystal**, **Brushed Dubplate**, and **Holographic CD-R** PBR shaders by replacing raw `atan()` noise inputs with periodic `sin`/`cos` phase functions.
- **Frosted Glass & Kintsugi Color Fidelity**: Prevented warm album covers from cooling into icy blue on Frosted Glass and boosted Kintsugi stone chroma so dark covers retain rich lacquer tone.
- **Organic Underwater Caustics & Full-Bleed Aurora**: Replaced polygonal Voronoi caustics with multi-octave wave interference, expanded Noir Aurora to full-bleed framing, and refined Light Shafts dust particles.
- **Version Sync**: Aligned `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/lyrics/mod.rs`, and the Settings About panel to `2.4.0`.

## [2.3.2] - 2026-11-24

### Fixed
- **Zero Cover Art Flicker on Playback Controls**: `src-tauri/src/media/commands.rs` now preserves cached `artwork_data_url` from `MediaState` on same-track Play/Pause/Seek actions and fetches fresh artwork immediately on Next/Previous skips; `src/lib/playback/store.ts` adds a matching frontend guard so the vinyl label never flashes blank.
- **Translation Language Dropdown Alignment**: Added `box-sizing: border-box` to base `button` and `.settings-custom-select__trigger` (fixing `all: unset` reverting to `content-box` and poking past the card border).
- **Nested TTML Background Vocals (v2.3.1)**: Replaced regex span matching with a depth-aware stack parser and stacked tucked background vocals cleanly underneath lead lines.

### Performance & Release Polish
- **65% Smaller Startup Font Payload**: Pruned 7 unused Google Font families from `src/styles/global.css`.
- **Zero Background GPU/CPU Rotation**: Cached `#vinyl-disc` DOM ref, switched to GPU `rotate3d`, and automatically paused the 60fps rotation RAF loop whenever the window is hidden or minimized to tray.
- **Version Sync**: Bumped `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and Settings About panel to `2.3.2`.

## [2.3.0] - 2026-11-24

### Added
- **On-Disk Rust LRU Lyrics Cache (`lyrics_cache_v1.json`)**: `src-tauri/src/lyrics/mod.rs` now persists up to 250 fetched tracks and 250 enrichment records atomically inside Tauri's `app_data_dir()` so previously played songs load lyrics in 0ms across app restarts. Includes a new `cmd_lyrics_clear_cache` Tauri command.
- **Subtle Depth-of-Field Blur on Distant Split-View Lyrics**: Lines at `data-distance="2..4"` soften gently (`0.8px`–`1.8px`) so the active line pops cleanly, clearing immediately on hover, manual scroll, or `prefers-reduced-motion`.

### Fixed
- **Zero-Shift Karaoke Line Activation**: Mounted consistent word spans on both active and inactive lines (with `.lyrics-word__fill` mounted exclusively on the active line) and preserved exact source reading order in `finalizeWords()` for overlapping background vocals, eliminating horizontal reflow jumps on line transitions.
- **Unified System Tray & SMTC**: Wired `src-tauri/src/tray.rs` directly to `media::commands::smtc_*` and live `MediaState`, removing the legacy `MockMediaAuthority` and `cmd_media_*` commands so tray Play/Pause/Previous/Next and tooltips always reflect the live Windows media session.

## [2.2.0] - 2026-11-20

### Added
- **Free Zero-Key Romanization & Translation (`Rom` / `Tr`)**: Instant offline romanization for Korean Hangul, Japanese Kana, Punjabi Gurmukhi, and Hindi Devanagari, native Apple Music TTML syllable-timed transliterations, and bounded-concurrency per-line Rust enrichment (`cmd_lyrics_enrich`) with 12 translation target languages.
- **Lyrics Customization & Auto-Romanize**: Dedicated `LYRICS` settings tab with Split View side (`Right`/`Left`), 4 font styles (`Display`, `Clean Sans`, `Editorial`, `Studio Mono`), 4 font sizes (`sm`–`xl`), and opt-in `Auto-Romanize`.

## [0.1.1] - 2026-06-20

### Added
- Native Windows Acrylic transparency mode for Mini player (`miniTransparentMode`).
- Resizable Mini player bounds and release build fixes.

## [0.1.0] - 2026-06-14

### Added
- Initial Windows desktop release with Tauri v2, Rust SMTC media integration, Noir & Glass visual shells, Settings authority, system tray lifecycle, and MSI/NSIS installers.
