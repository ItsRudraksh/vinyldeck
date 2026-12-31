# User Guide (v2.6.0)

This guide covers using VinylDeck as a desktop companion for music playing on Windows.

## Starting The App

Run VinylDeck in desktop mode (or launch the installed Windows app):

```powershell
npm run tauri dev
```

Start playback in any Windows media app such as Spotify, a browser, or VLC. VinylDeck listens to the active Windows media session (SMTC) and renders the track as a live WebGL2 PBR turntable.

Browser-only development mode uses mock playback:

```powershell
npm run dev
```

## Vinyl Crafts & Curated Ambient Shaders

- **16 Physical Vinyl Crafts**: In **Auto** mode (default), VinylDeck extracts salient colors from the album cover in Oklab space and automatically picks across all 16 PBR crafts — **Classic Black**, **Veined Marble**, **Liquid-Filled**, **Brushed Dubplate**, **Stoneware Ceramic**, **Frosted Glass**, **Holographic CD-R**, **Kintsugi Gold**, **Dichroic Crystal**, **Clear**, **Smoke**, **Splatter**, **Split**, **Core**, **Galaxy**, and **Pinwheel**. Press `V` to cycle crafts manually or `Shift+V` to flip between `Auto` and your last manual craft.
- **Curated GPU Ambient Modes**: Ambient defaults to **Auto**, which automatically pairs each vinyl craft with its matching GPU background shader and crossfades smoothly over 450 ms:
  - **Liquid-Filled / Clear** → **Caustics** (organic wave-interference refraction)
  - **Holographic CD-R / Dichroic Crystal / Galaxy** → **Aurora** (full-bleed iridescent curtains)
  - **Classic Black / Brushed Dubplate / Smoke** → **Shafts** (volumetric studio rays & fine dust)
  - **Veined Marble / Splatter / Split / Pinwheel / Frosted Glass** → **Kawarp** (domain-warped fluid)
  - **Kintsugi Gold / Stoneware Ceramic / Core** → **Beam** (feathered light wash)
  - Press `A` to toggle Ambient (`Auto` / `Off`) or `Shift+A` to cycle all 7 modes manually.
- **Visual Shells**: Switch between **Noir** (OLED velvet room) and **Glass** (high-key liquid display case) with `T`.
- **Audio Reactivity**: Real-time Windows WASAPI loopback audio gently modulates atmospheric sheen and vocal presence without jarring on-beat zoom or thump. Toggle anytime in **Settings -> Vinyl**.

## Copy a Pressing Card

Right-click Main or Fullscreen while a track is loaded and choose **Copy pressing card**. Paste the 1080 × 1080 PNG into an editor or chat. The card contains the track, artist, and an original graphic of your current pressing — album artwork, lyrics, audio, and desktop pixels stay out of the image.

## Realtime Lyrics

VinylDeck fetches word-by-word and line-synced lyrics across LyricsPlus, KuGou KRC, BetterLyrics TTML, and LRCLIB (synthesizing smooth word timing when only line-synced lyrics exist):

- **Split View (`L` / `Shift+L` / `K`)**: Places the vinyl alongside a damped-spring scrolling lyrics column (**Lyrics Right** or **Lyrics Left** in **Settings -> Lyrics**), locked to the turntable's optical center axis during Lean-Back idle.
- **Compact Strip (`Shift+L` / `K`)**: Keeps the vinyl centered with a calm 3-line focus window beneath the disc.
- **Instrumental gap dots (`• • •`)**: Three glowing dots fill sequentially during intro silences and musical breaks.
- **Background vocals & click-to-seek**: Backing vocals tuck beneath lead lines; click any timed line to seek when your media app supports seeking.
- **Auto-hide on instrumentals**: Tracks with no vocals collapse smoothly back to Pure Vinyl without turning off your lyrics toggle.
- **Romanized (`R`) & Translated (`Shift+T`)**: `Rom` replaces non-Latin scripts in-place while preserving karaoke sweep (instant offline support for Korean Hangul, Japanese Kana, Punjabi Gurmukhi, and Hindi Devanagari, plus backend enrichment for Kanji, Chinese, Arabic, Cyrillic, etc.). `Tr` stacks translated subtitles in 12 languages using free GTX translation or optional BYOK AI literary translation (**Gemini 2.5 Flash** or **OpenAI GPT-4o Mini**) in **Settings -> Lyrics**.

## Window Modes

| Mode | What it does |
| --- | --- |
| Main | Standard VinylDeck desktop window |
| Fullscreen | Borderless immersive full-window player |
| Mini | Resizable always-on-top player (`160`–`600` px per axis) |

<p align="center">
  <img src="../app-screenshots/16-glass-fullscreen-track2-idle.png" width="400" alt="Fullscreen Mode" />
  <img src="../app-screenshots/01-mini-noir-playing-controls-visible.png" width="400" alt="Mini Player Mode" />
</p>

Press `M` to open or leave Mini. Choose a Mini surface in **Settings → App → Advanced → Mini Surface**, press `B` in Mini, or use the Mini right-click menu to cycle all four surfaces on the same frameless native Mini window:

- **Standard**: Noir or Glass shell behind the vinyl and controls.
- **Acrylic**: Live native Windows 11 frosted Acrylic blur behind a transparent Mini background in Noir and Glass, including when Mini loses focus.
- **Vinyl Widget**: Floating frameless vinyl surface without backdrop, DWM border/rounding, or window shadow.
- **Lyrics Widget**: Floating frameless synced lyrics surface (`LyricsStage` `widget` presentation, `strip` layout) without backdrop, DWM border/rounding, or window shadow. Shares font style, text size, formatting, romanization, translation, and calm-motion settings with Main while Main keeps its own Show Lyrics toggle (seeking is disabled in Mini).

Lock Mini position/size with **Lock Mini** (`L` in Mini) and dock to screen edges/corners with **Snap to edges** (`G` in Mini). Placement saves per monitor in `mini-placement.json`.

## Keyboard Shortcuts

Shortcuts work while a VinylDeck window is focused (disable in **Settings -> Other**; `Escape` always remains active).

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

## Updates

Starting with **v2.6.0**, VinylDeck includes a built-in Windows desktop updater:

- **Automatic checks**: Checks GitHub Releases over HTTPS for stable `latest.json` (using installer format keys for EXE/NSIS vs. MSI) roughly **10 seconds** after startup and every **24 hours** while running.
- **Background downloads**: Signed updater packages download in the background so playback and the app remain available.
- **How updates apply**:
  - **Full quit** VinylDeck (tray **Quit**, `Ctrl+Q`, or closing with Quit To Tray disabled) to install the staged update silently with **no reopen**.
  - Or open **Settings → App → About** to manually apply & restart right away.
  - **Close-to-tray alone does not apply** a pending update.
- **Upgrading from v2.5.0 or earlier**: Perform a one-time manual upgrade from the [v2.6.0 Windows release](https://github.com/ItsRudraksh/vinyldeck/releases/tag/v2.6.0). Choose the **same installer type** (EXE or MSI) you already have installed.
- **Signing note**: Updater package signatures are verified by Tauri and are distinct from Windows Authenticode code signing (so unsigned installers may still show `Publisher: Unknown` in Windows UAC).

## Settings Overview

| Section | Options |
| --- | --- |
| Look | Noir / Glass shells, Ambient mode (`Auto`, `Kawarp`, `Caustics`, `Shafts`, `Beam`, `Aurora`, `Off`), Film Grain |
| Vinyl | Pressing (`Auto` + 16 crafts), Render Quality (`Auto`, `Eco`, `Full`), Audio Reactivity, Vinyl Wobble |
| Lyrics | Show Lyrics, Kinetic Motion, Stage Layout, Lyrics Side, Font Style, Text Size, Auto-Romanize, Romanized, Translated, Translation Language, optional BYOK AI Translation |
| App (`Advanced`) | Window mode, Always On Top, Lean-Back Mode, Cursor Hide, Idle Timeout, Mini Surface (Standard, Acrylic, Vinyl Widget, Lyrics Widget), Lock Mini, Snap to edges |
| Other | GPU Preference (`Auto` / `dGPU` / `iGPU`), Keyboard Shortcuts, Quit To Tray, Start With Windows |
| Updates and About | Update status, **Check for updates**, **Apply and restart**, and the installed version |

## Troubleshooting

See [Troubleshooting](./TROUBLESHOOTING.md) for media-session detection, GPU/WebGL2, WASAPI audio, lyrics cache, Mini surface, updater, and shortcut issues.
