# Agent Instructions: VinylDeck

## Operating Mode
- Read this file first, then read `docs/AGENT_HANDOFF.md` and `.agents/memory/state.md` to get up to speed immediately without scanning the whole repo.
- Use `rg` and `fd` for targeted lookups rather than reading unrelated directories.
- Never touch `landing/` unless the user explicitly asks to change the marketing site.

## Source Of Truth (v2.6.0)
- **Fast AI onboarding**: `docs/AGENT_HANDOFF.md` (subsystem map, shader uniforms, invariants, release checklist)
- **Current product state**: `.agents/memory/state.md`
- **Architecture locks**: `.agents/memory/decisions.md`
- **Public & technical docs**: `README.md`, `CHANGELOG.md`, `llms.txt`, `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/USER_GUIDE.md`, `docs/DEVELOPMENT.md`, `docs/TROUBLESHOOTING.md`
- **Deprecated**: `raw/`, `docs/RELEASE_V1.md`, chat exports, root prompt files, root task lists, and `task.md`

## Fast Codebase Map
| Subsystem | Primary Files |
| --- | --- |
| WebGL2 PBR Vinyl Shaders | `src/components/VinylRecord/VinylPbrCanvas.tsx`, `src/lib/vinyl/shaders/pbrDisc.glsl.ts`, `src/lib/vinyl/materialPhysics.ts` |
| Oklab Palette & Pressing Recipes | `src/lib/vinyl/artworkPalette.ts`, `src/lib/vinyl/pressingEngine.ts`, `src/hooks/useColorExtraction.ts` |
| GPU Ambient Shaders & Auto-Pairing | `src/components/AmbientLayer/AmbientShaderCanvas.tsx`, `src/components/AmbientLayer/index.tsx`, `src/lib/themes/applier.ts` |
| WASAPI Loopback FFT | `src-tauri/src/audio/mod.rs`, `src/lib/audio/audioReactor.ts` |
| DXGI GPU Profiling | `src-tauri/src/gpu.rs`, `src/lib/gpu/index.ts`, `src/hooks/useRenderQuality.ts` |
| Realtime Lyrics & Romanization | `src-tauri/src/lyrics/mod.rs`, `src/lib/lyrics/parsers.ts`, `src/lib/lyrics/timingSynthesizer.ts`, `src/lib/lyrics/romanize.ts`, `src/components/LyricsStage/` |
| Windows SMTC & Playback Store | `src-tauri/src/media/`, `src/lib/playback/tauriSource.ts`, `src/lib/playback/store.ts` |
| Settings Authority | `src-tauri/src/settings/mod.rs`, `src/lib/settings/types.ts`, `src/lib/settings/miniSurface.ts`, `src/components/Settings/index.tsx` |
| Window, Acrylic & Mini Placement | `src-tauri/src/window/mod.rs`, `src-tauri/src/window/backdrop.rs`, `src-tauri/src/window/placement.rs`, `src-tauri/src/tray.rs` |
| Keyboard Shortcuts | `src/hooks/useKeyboardShortcuts.ts` |

## Package Manager & Commands
Use `npm` (never `pnpm` or `yarn`):
```powershell
npm install
npm run tauri dev
npm run tauri build
```

## Fast Verification
| Task | Command |
| --- | --- |
| Frontend build | `npm run build` |
| Frontend tests | `npm run test:frontend` |
| Rust check | `npm run check:rust` |
| Rust format check | `npm run fmt:rust` |
| Rust clippy | `npm run clippy:rust` |
| Rust tests | `npm run test:rust` |
| Whitespace | `git diff --check` |

## Current Architectural Locks (v2.6.0)
- **Active shells**: `noir` and `glass` only. Legacy `aurora`, `vapor`, and `paper` values migrate into Noir/Glass + `ambientMode`; do not re-expose them as shell choices.
- **Active vinyl renderer**: WebGL2 PBR (`VinylPbrCanvas.tsx` + `pbrDisc.glsl.ts`) with CSS fallback in Eco/no-WebGL environments. `Auto` selects across all 16 physical crafts (`black`, `marble`, `liquid`, `dubplate`, `ceramic`, `frosted`, `cdr`, `kintsugi`, `dichroic`, `clear`, `smoke`, `splatter`, `split`, `core`, `galaxy`, `pinwheel`).
- **Curated ambient auto-pairing**: `ambientMode` defaults to `"auto"`, pairing each resolved vinyl craft to its matching GPU shader (`kawarp`, `caustics`, `shafts`, `beam`, `aurora`) via `getPairedAmbientMode()` with 450 ms GPU crossfades.
- **Zero beat-synced zoom/thump**: Do NOT add beat-synced scale/zoom pumping, looming pulses, or bass width-stretching to the vinyl disc, lyrics, or ambient backgrounds. Audio reactivity must remain calm, atmospheric, and non-fatiguing.
- **No vinyl center spindle hole**: Keep album artwork unobscured; do not restore `.vinyl-hole`.
- **Rust-owned authorities**: Playback (SMTC), persisted settings (`settings.json` v2, including `miniWidgetContent` defaulting to `"vinyl"`), lyrics cache (`lyrics_cache_v1.json`), Mini placement (`mini-placement.json`), WASAPI FFT, and window lifecycle are owned by Rust. WebViews act as readers/controllers.
- **Shared Mini window & surfaces**: Standard, Acrylic, Vinyl Widget, and Lyrics Widget share the single frameless native Mini window (`Settings → App → Advanced → Mini Surface`, `M` to toggle Mini, `B` to cycle). Android is developed separately on the `android` branch.
- **Version sync on release**: Keep `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/lyrics/mod.rs` user-agent, and `src/components/Settings/index.tsx` About version identical before tagging.
- **Desktop updater & release process (v2.6.0)**: Checks GitHub HTTPS stable `latest.json` (with format keys) ~10s after startup and every 24h while running; signed background download keeps app available; applies on full quit (no reopen) or manual **Settings → App → About** apply & restart (close-to-tray alone does not apply). One-time manual EXE/MSI upgrade from v2.5.0/earlier matching installer type. Updater signatures are distinct from Authenticode. Releases tag `vX.Y.Z` from `main` via `.github/workflows/windows-release.yml` using `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repo Actions secrets (never commit private keys; keep offline recovery custody).
- **Windows PowerShell patches**: When giving PowerShell file patches to the user, always set `$ErrorActionPreference = "Stop"`, resolve paths with `Join-Path (Get-Location).Path $RelPath`, normalize CRLF to LF before `.Replace(...)`, and write UTF-8 without BOM (`New-Object System.Text.UTF8Encoding($false)`).

## Repo Hygiene
- Keep `.agents/memory/state.md`, `CHANGELOG.md`, and `docs/AGENT_HANDOFF.md` updated at the end of implementation milestones.
- Never use `--force` or destructive scaffold flags in `C:\Coding\vinyldeck`.
- Keep local scratch scripts (`apply-*.ps1`, `tree.txt`, `fresh_session_prompt.md`, chat exports) out of git.

## Commit Attribution
AI commits MUST include:
```text
Co-Authored-By: (the agent model's name and attribution byline)
```
