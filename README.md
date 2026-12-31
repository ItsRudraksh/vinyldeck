<h1 align="center">
  <img src="./app-screenshots/icon.png" width="100" alt="VinylDeck Icon" /><br>
  VinylDeck
</h1>

<p align="center">
  <strong>A cinematic WebGL2 vinyl experience for everything playing on your Windows desktop.</strong>
</p>

<p align="center">
  <a href="./docs/USER_GUIDE.md">User Guide</a>
  ·
  <a href="./docs/ARCHITECTURE.md">Architecture</a>
  ·
  <a href="./docs/DEVELOPMENT.md">Development</a>
  ·
  <a href="./docs/AGENT_HANDOFF.md">Agent Handoff</a>
  ·
  <a href="./CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-1f6feb">
  <img alt="Tauri" src="https://img.shields.io/badge/shell-Tauri%20v2-24c8db">
  <img alt="React" src="https://img.shields.io/badge/frontend-React%2019-61dafb">
  <img alt="Rust" src="https://img.shields.io/badge/backend-Rust-b7410e">
</p>

VinylDeck turns the track already playing on your system into a living turntable. Album art becomes the record label, salient Oklab color extraction crafts a bespoke WebGL2 PBR vinyl pressing and pairs it with a matching GPU ambient shader, the needle breathes with playback state, and realtime word-by-word lyrics glide alongside the platter.

Built with Tauri v2, Rust, React 19, WebGL2, and Windows SMTC + WASAPI loopback integration, VinylDeck is designed to feel native, lightweight, and quietly dramatic.

## Highlights

- **Works with any Windows media app** — reads system media sessions via Windows SMTC from Spotify, browsers, VLC, and more.
- **WebGL2 PBR vinyl & 16 physical crafts** — `Auto` analyzes album art in Oklab space and selects across all 16 crafts (Classic Black, Veined Marble, Liquid-Filled, Brushed Dubplate, Stoneware Ceramic, Frosted Glass, Holographic CD-R, Kintsugi Gold, Dichroic Crystal, Clear, Smoke, Splatter, Split, Core, Galaxy, Pinwheel), with manual override and Eco/Full quality modes.
- **Curated GPU ambient shaders** — 7 modes (`Auto`, `Kawarp`, `Caustics`, `Shafts`, `Beam`, `Aurora`, `Off`) that automatically pair to each vinyl pressing with smooth 450 ms GPU crossfades across Noir and high-key Glass shells.
- **Calm WASAPI audio reactivity** — 60 Hz Windows WASAPI loopback FFT drives subtle atmospheric sheen and vocal presence without jarring beat-zoom or thump.
- **Realtime synced lyrics** — multi-tier fetch (LyricsPlus, KuGou KRC, BetterLyrics TTML, LRCLIB) with prosodic word-timing synthesis, feathered karaoke sweep, 3-dot instrumental gap interludes, background vocals, damped-spring scrolling (Split View or Compact Strip), click-to-seek, automatic hide on instrumentals, offline romanization (Hangul, Kana, Gurmukhi, Devanagari), and optional BYOK AI literary translation (Gemini 2.5 Flash / OpenAI GPT-4o Mini) or free GTX translation in 12 languages.
- **Native Windows desktop feel** — Main, Fullscreen, and a shared frameless Mini window (`160`–`600` px per axis) with **Standard**, live Win11 frosted **Acrylic**, **Vinyl Widget**, and **Lyrics Widget** surfaces (**Settings → App → Advanced → Mini Surface** or press `M`, then cycle with `B`). Lyrics Widget shares your font, formatting, romanization, and translation settings independently of Main's Show Lyrics toggle. Includes saved monitor placement, edge snapping, position lock, Lean-Back idle choreography, DXGI GPU preference, and tray lifecycle.
- **Pressing card export** — right-click Main or Fullscreen to copy a 1080 × 1080 PNG pressing card to the clipboard.
- **Background desktop updater (v2.6.0)** — checks GitHub Releases over HTTPS (`latest.json` with installer format keys) roughly 10 seconds after startup and every 24 hours while running, downloads signed updater packages in the background without interrupting playback, and installs on full quit (no reopen) or manually from **Settings → App → About** (apply & restart). Close-to-tray alone does not apply updates. Upgrading from v2.5.0 or earlier requires a one-time manual EXE or MSI install matching your current installer type.

## Preview

VinylDeck is a desktop-first visual player, not a streaming service. Start music in your usual app, open VinylDeck, and the active system session becomes the deck.

<p align="center">
  <img src="./app-screenshots/05-glass-main-playing-full-ui.png" width="800" alt="VinylDeck Glass Theme" />
</p>
<p align="center">
  <img src="./app-screenshots/11-noir-main-playing-full-ui.png" width="800" alt="VinylDeck Noir Theme" />
</p>
<p align="center">
  <img src="./app-screenshots/03-mini-glass-playing.png" width="400" alt="VinylDeck Mini Player" />
  <img src="./landing/public/media/lyrics-widget-v2.5.webp" width="400" alt="VinylDeck Lyrics Widget" />
</p>
<p align="center">
  <img src="./app-screenshots/17-spotify-source-playing.png" width="400" alt="Spotify Integration" />
</p>

```mermaid
flowchart LR
  Music["Spotify / Browser / VLC"] --> Windows["Windows SMTC + WASAPI"]
  Windows --> VinylDeck["VinylDeck (Rust + Tauri v2)"]
  VinylDeck --> Scene["WebGL2 PBR vinyl + GPU ambient + realtime lyrics"]
```

## Quick Start

Requirements:

- Windows 10 or 11
- Microsoft WebView2 runtime
- Node.js + npm
- Rust toolchain

Run the desktop app:

```powershell
npm install
npm run tauri dev
```

Run browser-only visual development with mock playback:

```powershell
npm run dev
```

## Controls

| Action | Shortcut |
| --- | --- |
| Play / pause | `Space` |
| Previous / next | `Left` / `Right` |
| Show / hide lyrics | `L` (Main) |
| Switch lyrics layout (Split / Strip) | `Shift+L` or `K` |
| Toggle romanized lyrics | `R` |
| Toggle translated lyrics | `Shift+T` |
| Cycle vinyl pressing | `V` |
| Toggle Auto ↔ last manual pressing | `Shift+V` |
| Toggle Art Ambient (`Auto` / `Off`) | `A` |
| Cycle ambient shader mode | `Shift+A` |
| Cycle shell (`Noir` / `Glass`) | `T` |
| Fullscreen | `F` |
| Mini player | `M` |
| Mini surface (Standard / Acrylic / Vinyl Widget / Lyrics Widget) / lock / snap | `B` / `L` / `G` (Mini) |
| Settings | `S` |
| Close settings / leave fullscreen | `Escape` |
| Quit | `Ctrl+Q` |

Shortcuts can be turned off in **Settings -> Other**. `Escape` remains available for closing Settings or leaving fullscreen.

## Documentation

- [User Guide](./docs/USER_GUIDE.md) — controls, 16 vinyl crafts, 7 ambient modes, realtime lyrics, window modes, and settings.
- [Development Guide](./docs/DEVELOPMENT.md) — setup, commands, verification gates, and contribution workflow.
- [Architecture](./docs/ARCHITECTURE.md) — WebGL2 PBR engine, GPU ambient shaders, WASAPI FFT, lyrics pipeline, Rust backend, and state ownership.
- [Tauri API Reference](./docs/API.md) — command, Channel, and event contracts between frontend and backend.
- [Troubleshooting](./docs/TROUBLESHOOTING.md) — common runtime, GPU, audio, lyrics, and media-session issues.
- [Agent Handoff](./docs/AGENT_HANDOFF.md) — fast technical onboarding blueprint for AI agents continuing development.
- [Changelog](./CHANGELOG.md) — versioned release notes.

## Development Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite with mock playback |
| `npm run build` | Type-check and build frontend |
| `npm run test:frontend` | Run Vitest frontend tests |
| `npm run tauri dev` | Start desktop app with Tauri |
| `npm run tauri build` | Build Windows MSI and NSIS installers |
| `npm run check:rust` | Check Rust backend |
| `npm run fmt:rust` | Check Rust formatting |
| `npm run clippy:rust` | Run Rust lint gate |
| `npm run test:rust` | Run Rust tests |

## Tech Stack

- Tauri v2 desktop shell
- Rust backend for Windows SMTC, WASAPI loopback FFT, DXGI GPU profiling, Win11 acrylic, lyrics fetch/enrichment, settings, tray, and window lifecycle
- React 19 + TypeScript + WebGL2 PBR & ambient shaders
- Zustand v5 state cache
- `motion/react` v12 animation
- Built-in salient Oklab album-art color extraction

## Project Status

The v2.6.0 Windows release adds background desktop auto-updates with signed x64 EXE (NSIS) and MSI installers, a `latest.json` updater manifest, and SHA-256 checksums. Upgrading from v2.5.0 or earlier requires a one-time manual upgrade using the same installer type. Android development lives on the `android` branch. [Windows release (v2.6.0)](https://github.com/ItsRudraksh/vinyldeck/releases/tag/v2.6.0) · [Android branch](https://github.com/ItsRudraksh/vinyldeck/tree/android)

## License

No license file is currently published.
