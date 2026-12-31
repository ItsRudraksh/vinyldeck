# Development Guide (v2.6.0)

Contributor setup, verification gates, and architecture rules for working on VinylDeck locally.

## Setup

```powershell
npm install
npm run tauri dev
```

Use browser mode for visual work that does not need Windows SMTC or WASAPI loopback:

```powershell
npm run dev
```

## Runtime Modes

| Runtime | Playback source |
| --- | --- |
| Browser / Vite | `MockSource` |
| Tauri dev / build | `TauriSource` over Rust SMTC + WASAPI loopback |
| Tauri with `VITE_FORCE_MOCK_SOURCE=true` | `MockSource` |

Set mock mode in PowerShell:

```powershell
$env:VITE_FORCE_MOCK_SOURCE='true'
npm run tauri dev
```

## Verification Gates

Run the smallest useful check for the files you touched, then run the full gate before committing:

```powershell
npm run build
npm run test:frontend
npm run fmt:rust
npm run clippy:rust
npm run test:rust
git diff --check
```

For Windows installer builds (`msi` + `nsis`):

```powershell
npm run tauri build
```

## Important Paths

| Path | Purpose |
| --- | --- |
| `src/App.tsx` | App boot, settings hydration, playback source setup, render-mode routing |
| `src/views/` | `MainView` and `MiniView` |
| `src/components/VinylRecord/` | `VinylPbrCanvas.tsx` (WebGL2 PBR), CSS fallback (`pressings.css`) |
| `src/components/AmbientLayer/` | `AmbientShaderCanvas.tsx` (WebGL2 GPU ambient + 450 ms crossfade) |
| `src/components/LyricsStage/` | Feathered karaoke sweep, 3-dot interludes, spring scroll |
| `src/lib/vinyl/` | `artworkPalette.ts` (Oklab quantizer), `pressingEngine.ts` (16 crafts + `getPairedAmbientMode`), `materialPhysics.ts`, `shaders/pbrDisc.glsl.ts` |
| `src/lib/audio/audioReactor.ts` | 60 Hz WASAPI FFT Channel consumer |
| `src/lib/gpu/index.ts` | DXGI GPU profile query |
| `src/lib/lyrics/` | Parsers (LyricsPlus, KuGou KRC, TTML, LRC), `timingSynthesizer.ts`, `romanize.ts`, `provider.ts` |
| `src/lib/playback/` | Playback contracts, Zustand store, `MockSource`, `TauriSource` |
| `src/lib/settings/` | Frontend settings types, backend adapter, and shared Mini surface cycling (`miniSurface.ts`) |
| `src/hooks/useRenderQuality.ts` | Effective render quality (`auto`, `eco`, `full`) and `data-quality` attributes |
| `src-tauri/src/audio/mod.rs` | 60 Hz Windows WASAPI loopback FFT thread |
| `src-tauri/src/gpu.rs` | DXGI GPU adapter profiling & WebView2 GPU policy |
| `src-tauri/src/lyrics/mod.rs` | Rust lyrics fetch cascade, BYOK AI / GTX enrichment, on-disk LRU cache |
| `src-tauri/src/media/` | SMTC model, artwork guard, commands, 500 ms poller |
| `src-tauri/src/settings/mod.rs` | Rust-owned settings v2 validation and persistence |
| `src-tauri/src/window/` | Window modes, Win11 `backdrop.rs`, Mini `placement.rs` |
| `src-tauri/src/tray.rs` | System tray menu and close/quit lifecycle |
| `docs/AGENT_HANDOFF.md` | Fast technical onboarding blueprint for AI agents |
| `.agents/memory/` | Internal project memory for future sessions |

## Architecture Rules

- Keep React platform-neutral. Components consume `PlaybackState`, `audioReactor`, and settings snapshots rather than calling Windows APIs directly.
- In Tauri, Rust commands/events are authoritative for playback, settings, lyrics cache, WASAPI audio, and window lifecycle.
- Active exposed shells are `noir` and `glass`. Legacy `aurora`, `vapor`, and `paper` exist only as migration inputs.
- WebGL2 PBR (`VinylPbrCanvas.tsx` + `pbrDisc.glsl.ts`) is the active vinyl renderer with CSS fallback under Eco/no-WebGL. Keep all polar noise inputs periodic (no raw `atan` seams).
- **Zero beat-synced zoom/thump**: Never add looming scale/zoom pulses or bass width-stretching to vinyl, lyrics, or ambient backgrounds.
- Do not restore the vinyl center spindle hole (`.vinyl-hole`).
- Never modify `landing/` unless explicitly requested.
- Mini mode stays a separate resizable (`160`–`600` px) frameless WebView shared by Standard, Acrylic, Vinyl Widget, and Lyrics Widget (`miniWidgetContent`), with placement saved in `mini-placement.json`. Android lives on the separate `android` branch.

## Windows Release Process

VinylDeck uses a repeatable tag-driven Windows release pipeline (`vX.Y.Z` tagged from `main`) targeting `.github/workflows/windows-release.yml`.

### Pre-Release Checklist
1. Sync the version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json`, the lyrics user-agent in `src-tauri/src/lyrics/mod.rs`, and the About panel in `src/components/Settings/index.tsx`.
2. Update `CHANGELOG.md`, `README.md`, `docs/USER_GUIDE.md`, `docs/DEVELOPMENT.md`, `docs/AGENT_HANDOFF.md`, `docs/API.md`, `docs/TROUBLESHOOTING.md`, `llms.txt`, and `.agents/memory/state.md`.
3. Run verification gates (`npm run build`, `npm run test:frontend`, `npm run fmt:rust`, `npm run clippy:rust`, `npm run test:rust`, `git diff --check`).
4. Merge cleanly to `main`, create an annotated tag (`git tag -a vX.Y.Z -m "VinylDeck vX.Y.Z"`), and push `main` and the tag.

### Automated Release Workflow (`.github/workflows/windows-release.yml`)
- Triggered by pushing a `vX.Y.Z` tag from `main`.
- To retry an unpublished tag with the current workflow, run `gh workflow run windows-release.yml --ref main -f tag=vX.Y.Z`.
- Reads `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` from GitHub repository Actions secrets.
- Builds and signs the Windows x64 installers and publishes all release assets to GitHub Releases:
  - NSIS installer (`.exe`) and updater signature (`.sig`)
  - MSI installer (`.msi`) and updater signature (`.sig`)
  - Stable updater manifest (`latest.json`) with format keys for EXE (NSIS) and MSI
  - `SHA256SUMS`

### Optional Local Windows Release
Build with `npm run tauri build -- --ci` after setting `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` in the build environment. Run `./scripts/prepare-release.ps1 -Tag vX.Y.Z -Mode prepare` to stage the assets. For a manual release, run the script with `-Mode upload-draft`, then `-Mode publish` to verify the uploaded assets and publish. Use the manual path after the GitHub Actions run has stopped.

### Signing Key Custody & Security
- **Never commit** the Tauri updater private key or password to git, artifacts, or release notes.
- Store the private key and password in secure offline/recovery custody in addition to repository Actions secrets.
- Losing the private key breaks seamless in-app upgrades for existing installs (requiring a manual reinstall to rotate the public key).
- Tauri updater signatures are **distinct from Windows Authenticode** code signing.
