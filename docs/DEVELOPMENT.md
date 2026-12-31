# Development Guide (v2.5.0)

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

## Release Checklist

1. Sync version across all 6 files: `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/lyrics/mod.rs` user-agent, and `src/components/Settings/index.tsx` About version.
2. Update `CHANGELOG.md`, `README.md`, `docs/AGENT_HANDOFF.md`, and `.agents/memory/state.md`.
3. Run verification gates (`npm run build`, `npm run test:frontend`, Rust checks).
4. Merge cleanly to `main`, create annotated tag (`git tag -a vX.Y.Z -m "VinylDeck vX.Y.Z"`), and push `main` + tag.
5. Build local Windows installers (`npm run tauri build`) and attach the matching `X.Y.Z` `.msi` and `.exe` bundles to the GitHub Release.
