# VinylDeck AI Agent Handoff (v2.6.0)

Fast technical onboarding blueprint so any AI agent can pick up VinylDeck immediately without scanning the repository from scratch.

## 1. Current Baseline
- **Windows release**: `v2.6.0` (desktop updater and tag-driven Windows releases). Previous release: `v2.5.0` (2026-12-31). [Windows release (v2.6.0)](https://github.com/ItsRudraksh/vinyldeck/releases/tag/v2.6.0)
- **Repository scope**: `main` contains the Windows desktop project.
- **Active Shells**: `noir` (OLED velvet room) and `glass` (high-key liquid display case). Legacy `aurora`, `vapor`, and `paper` exist only as migration inputs in `src/lib/themes/applier.ts` and `src-tauri/src/settings/mod.rs`.
- **Hard Scope Boundary**: **Never edit `landing/`** unless the user explicitly asks to modify the marketing website.
- **Marketing site**: See `landing/README.md`. The Astro site uses `landing/src/data/release.ts` for installer facts and generated `/llms.txt`, with silent v2.6 captures in `landing/public/media/v26/`. Run `npm run check` and `npm test` from `landing/` for site changes.

## 2. Subsystem Architecture & Entry Points

### A. Album-Art Color Extraction & Pressing Engine
- **`src/lib/vinyl/artworkPalette.ts`**: Built-in `72×72` Oklab pixel quantizer (cached across up to 8 covers). Crops outer border artifacts, applies center vignette weighting, attenuates skin tones in YCbCr space (`77 <= Cb <= 127 && 133 <= Cr <= 173`, `0.38×` when low-chroma), clusters hues in a 30° circular excited-hue window, gates neon accents at `>= 0.8%` pixel coverage, and counts structural `hueFamilies` at `>= 2.5%`.
- **`src/lib/vinyl/pressingEngine.ts`**: Maps extracted Oklab palettes + deterministic artist/album hash seed to one of **16 physical crafts** (all 16 eligible in `Auto`), plus `pigment()` warm-amber hue-shifting (`-12°` to `-18°` when darkening yellows in `75°–125°` OKLCH so dark gold never muddies into olive-green).
- **`src/hooks/useColorExtraction.ts`**: Orchestrates palette extraction, pressing resolution, CSS custom property updates, and ambient palette binding.

### B. WebGL2 PBR Vinyl Disc Renderer
- **`src/components/VinylRecord/VinylPbrCanvas.tsx`** + **`src/lib/vinyl/shaders/pbrDisc.glsl.ts`**: Active WebGL2 PBR disc renderer (with CSS fallback in Eco/no-WebGL environments).
- **16 Crafts (`uMaterialClass` / pressing IDs)**:
  `black`, `marble`, `liquid`, `dubplate`, `ceramic`, `frosted`, `cdr`, `kintsugi`, `dichroic`, `clear`, `smoke`, `splatter`, `split`, `core`, `galaxy`, `pinwheel`.
- **Shader Invariants**:
  - **No `atan` branch-cut seams**: Never feed raw `atan(p.y, p.x)` into non-periodic `vnoise()` or `fract()`. Use periodic `sin`/`cos` phase expressions (fixed on `dichroic`, `dubplate`, and `cdr` in v2.4.0).
  - **No center spindle hole**: Never restore `.vinyl-hole`; center artwork must remain unobscured.
  - **Warm-respecting Frosted Glass & vivid Kintsugi**: Frosted glass blends neutral glass with `uHighlight`/`uPrimary` (never hard-tinting warm covers icy blue); Kintsugi preserves stone chroma.
  - **Zero beat-zoom / flash**: Key-light modulation uses calm `uVocals` presence rather than jarring `uBeatOnset` strobes.

### C. Procedural GPU Ambient Shaders & Curated Auto-Pairing
- **`src/components/AmbientLayer/AmbientShaderCanvas.tsx`** + **`src/components/AmbientLayer/index.tsx`**: Full-bleed WebGL2 ambient shader supporting `auto | off | kawarp | caustics | shafts | beam | aurora` with **450 ms GPU crossfades** (`uPrevMode`, `uModeMix`) and dedicated Noir + high-key Glass palettes.
- **Curated Vinyl → Ambient Auto-Pairing (`getPairedAmbientMode()` in `src/lib/vinyl/pressingEngine.ts`)**:
  - `liquid-filled`, `clear-tint` → `caustics` (multi-octave wave-interference refraction, not Voronoi)
  - `holographic-cdr`, `dichroic-crystal`, `galaxy` → `aurora` (full-bleed iridescent curtains)
  - `audiophile-black`, `brushed-dubplate`, `smoke-clear` → `shafts` (volumetric studio rays + `48×28` fine dust motes)
  - `marble-blend`, `splatter`, `merge`, `pinwheel`, `frosted-glass` → `kawarp` (domain-warped fluid, zero bass zoom)
  - `kintsugi-marble`, `stoneware-ceramic`, `opaque-solid`, `color-in-color` → `beam` (feathered light wash)

### D. WASAPI Loopback FFT & DXGI GPU Profiling
- **`src-tauri/src/audio/mod.rs`** → **`src/lib/audio/audioReactor.ts`**: 60 Hz Windows WASAPI loopback FFT streaming 32-byte little-endian `AudioTelemetryFrame` (`8 × f32`: `sub_bass`, `bass`, `vocals`, `air`, `rms`, `flux`, `beat_onset`, `vocal_onset`) over Tauri `Channel` via `cmd_audio_subscribe` / `cmd_audio_unsubscribe`.
- **Hard Motion Rule**: **Never add on-beat zoom/thump scaling or bass `wdth` stretching** to vinyl, lyrics, or ambient backgrounds.
- **`src-tauri/src/gpu.rs`** → **`src/lib/gpu/index.ts`**: DXGI adapter enumeration (`cmd_gpu_profile`) and `gpuPreference` (`auto | dgpu | igpu`) restart policy.

### E. Realtime Lyrics, Timing Synthesis & Translation
- **`src-tauri/src/lyrics/mod.rs`**: Rust CORS-free fetch cascade (**LyricsPlus** → **KuGou KRC** → **BetterLyrics TTML** → **LRCLIB**) with atomic on-disk LRU cache (`app_data_dir()/lyrics_cache_v1.json`, 250 tracks + 250 enrichments).
- **`src/lib/lyrics/parsers.ts`** + **`timingSynthesizer.ts`** + **`romanize.ts`**: Pure parsers, prosodic word-timing synthesis for line-synced tracks, instant offline romanization (Hangul, Kana, Gurmukhi, Devanagari).
- **Enrichment (`cmd_lyrics_enrich`)**: Optional BYOK AI literary translation (**Gemini 2.5 Flash** or **OpenAI GPT-4o Mini**) with automatic free per-line GTX fallback (`5` concurrent workers, chorus-deduplicated).
- **`src/components/LyricsStage/`** + **`src/hooks/useLyricsSync.ts`**: DOM-ref 60 fps karaoke sweep (`--word-progress`), 3-dot interludes, damped-spring scroll, calm motion fallback under `lyricMotion=false`, `prefers-reduced-motion`, or Eco quality.
- Mini’s Lyrics Widget uses the `widget` presentation (`layout="strip"`) of `LyricsStage`. It follows the current track and shares font family/size, formatting, romanization, translation, and calm-motion preferences (with seeking disabled in Mini). The Main view keeps its own Show Lyrics toggle (`lyricsEnabled`).

### F. Windows SMTC, Settings, Window & Tray Authorities
- **`src-tauri/src/media/`**: 500 ms SMTC poller (`poller.rs`), bounded artwork decoder (`artwork.rs`), shared SMTC command helpers (`commands.rs`, `smtc.rs`) used by both UI and system tray (`tray.rs`).
- **`src-tauri/src/settings/mod.rs`** ↔ **`src/lib/settings/types.ts`**: Rust-owned persisted settings v2 (`settings.json`). Any new setting MUST be added to both TypeScript and Rust (`PersistedSettings`, `SettingsPatch`, `default()`, `sanitize()`, `apply_patch()`).
- `miniWidgetContent` (`"vinyl"` default, `"lyrics"`) selects Vinyl Widget or Lyrics Widget when `miniWidget` is enabled. Missing or invalid values default to `"vinyl"`. `src/lib/settings/miniSurface.ts` shares the surface cycle order (**Standard** → **Acrylic** → **Vinyl Widget** → **Lyrics Widget**) across **Settings → App → Advanced → Mini Surface**, `B` in Mini (press `M` to open Mini), and the Mini context menu. Both widget choices use the same frameless native Mini window.
- **`src-tauri/src/window/`** manages Main, Fullscreen, and Mini. `backdrop.rs` (`sync_mini_surface`) serializes Mini shadow, SWCA/Tauri Acrylic (`accent_flags = 0`), and DWM border/corner state (`DWMWA_COLOR_NONE` + `DWMWCP_DONOTROUND` for Widget, `DWMWA_COLOR_DEFAULT` + `DWMWCP_ROUND` for Acrylic, defaults for Standard) on the window thread. `MiniView.css` keeps Acrylic background transparent while preserving rims and text treatments. `placement.rs` stores monitor-relative Mini bounds in `mini-placement.json`, with a `160`–`600` px clamp, `miniLocked`, and `miniSnap`.

### G. Windows Desktop Updater (v2.6.0)
- **Schedule & source**: Checks GitHub Releases over HTTPS for stable `latest.json` (with format keys for NSIS EXE vs. MSI) roughly `10s` after startup and every `24h` while running.
- **Download & apply**: Downloads signed updater packages in the background so the app remains available. Installs on **full quit** (no reopen) or manually from **Settings → App → About** (apply & restart). **Close-to-tray alone does not apply** a pending update.
- **Upgrade & signing**: Upgrading from `v2.5.0` or earlier requires a one-time manual EXE/MSI upgrade matching the installed format. Tauri updater signatures are distinct from Windows Authenticode code signing.

## 3. Known Quirks & Verification Notes
- **Pre-existing Vitest 4 fake-timer quirk**: `src/lib/playback/store.test.ts` (`ignores stale pending seek after timeout`) may time out in `afterEach` (`vi.useRealTimers()`) under Vitest 4; all other frontend test suites run cleanly.
- **Repeatable Windows release process**: Tag `vX.Y.Z` from `main` to trigger `.github/workflows/windows-release.yml` using `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repository Actions secrets (optional local Windows release build when the key is provided). Publishes `.exe`, `.msi`, `latest.json`, `SHA256SUMS`, and updater `.sig` files. Keep the private signing key in offline recovery custody and **never commit** it to git.
- **Version Sync Checklist (6 files)** before every release tag:
  1. `package.json`
  2. `package-lock.json`
  3. `src-tauri/Cargo.toml`
  4. `src-tauri/tauri.conf.json`
  5. `src-tauri/src/lyrics/mod.rs` (`VinylDeck/X.Y.Z` User-Agent)
  6. `src/components/Settings/index.tsx` (`<span>VinylDeck X.Y.Z</span>`)

## 4. PowerShell Patching Convention (Windows)
When generating PowerShell commands for the user in `C:\Coding\vinyldeck`:
- Always set `$ErrorActionPreference = "Stop"`.
- Always resolve relative paths via `Join-Path (Get-Location).Path $RelPath` (because `[System.IO.File]::ReadAllText()` ignores PowerShell `cd`).
- Normalize CRLF to LF before `.Replace(...)` and write UTF-8 without BOM (`New-Object System.Text.UTF8Encoding($false)`).
