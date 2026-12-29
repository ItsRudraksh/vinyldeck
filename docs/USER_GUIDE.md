# User Guide

This guide covers using VinylDeck as a desktop companion for music already playing on Windows.

## Starting The App

Run VinylDeck in desktop mode:

```powershell
npm run tauri dev
```

Start playback in a Windows media app such as Spotify, a browser, or VLC. VinylDeck listens to the active system media session and renders the current track as a vinyl deck.

Browser development mode is available with mock playback:

```powershell
npm run dev
```

## Main Player

The main view combines:

- animated vinyl record with album art
- physical tonearm
- realtime synced lyrics (Split View or Compact Strip)
- track title, artist, and album
- progress ring and seek support when the source allows it
- play/pause, previous, and next controls
- shell picker
- source badge

Controls automatically disable when the active media source does not support that action. During Lean-Back idle, transport controls and corner chrome smoothly collapse and fade so the vinyl (and lyrics, when active) lock cleanly onto screen center.

## Copy a pressing card

Right-click Main or Fullscreen while a track is loaded and choose **Copy pressing card**. Paste the 1080 × 1080 PNG into an image editor or chat. The card includes the track, artist and an original drawing based on the current pressing. Album artwork, lyrics, audio and desktop pixels stay out of the image. VinylDeck only writes to the clipboard when you choose this action.

## Realtime Lyrics

VinylDeck streams word-by-word karaoke lyrics and line-synced lyrics in Main and Fullscreen modes:

- **Split View** (`L` / `Shift+L`): Places the vinyl alongside a damped-spring scrolling lyrics column (configurable to **Lyrics Right** or **Lyrics Left** in **Settings -> Lyrics**), aligned to the turntable's optical center axis.
- **Compact Strip** (`Shift+L`): Keeps the vinyl centered with a calm 3-line focus window directly beneath the disc.
- **Instrumental gap dots (`• • •`)**: During intro silences (`>= 1.2s`) and inter-line musical breaks (`>= 3.0s`), three glowing dots fill sequentially to pace the instrumental gap smoothly before vocals return.
- **Background vocals**: Secondary and background vocal ad-libs tuck cleanly beneath their lead line in smaller, crisp typography.
- **Click-to-seek**: Click any timed lyric line to jump straight to that moment when the active media source supports seeking.
- **Manual scroll & Recenter**: Scrolling manually pauses auto-follow briefly and shows a Recenter button so you can read ahead and return smoothly.
- **Auto-hide on instrumentals**: When a track is instrumental or has no lyrics available, the lyrics panel glides away back to Pure Vinyl without turning off your lyrics setting. Your next vocal track reopens lyrics automatically.
- **Kinetic motion and reduced motion**: Turn **Kinetic Motion** on or off in **Settings -> Lyrics**. When it is off, when Windows reduced motion is enabled, or when Render Quality resolves to Eco, lyrics switch to calm motion and scroll directly to the active line.
- **Romanized & Translated lyrics**: Toggle `Rom` (`R`) to **replace** non-Latin primary lyrics in-place with phonetic Latin script (instant offline support for Korean Hangul, Japanese Kana, Punjabi Gurmukhi, and Hindi Devanagari, plus per-line enrichment for Kanji, Chinese, Arabic, Cyrillic, and more—while preserving word-by-word karaoke sweep). Toggle `Tr` (`Shift+T`) to display translated subtitles stacked underneath in your chosen language (12 languages configurable in **Settings -> Lyrics**). Already-Latin tracks and tracks already in your target language automatically skip duplicates.

## Window Modes

| Mode | What it does |
| --- | --- |
| Main | Standard VinylDeck desktop window |
| Fullscreen | Immersive full-window player |
| Mini | Resizable always-on-top player |

<p align="center">
  <img src="../app-screenshots/16-glass-fullscreen-track2-idle.png" width="400" alt="Fullscreen Mode" />
  <img src="../app-screenshots/01-mini-noir-playing-controls-visible.png" width="400" alt="Mini Player Mode" />
</p>

Mini starts as a `280x280` always-on-top player. You can resize each axis between `160` and `600` logical pixels. Wide windows switch to a horizontal layout, medium windows stack the track and controls below the disc, and small windows keep a compact floating layout.

Choose a Mini surface in **Settings -> Display -> Mini Surface**.

- **Standard** keeps the Noir or Glass shell behind the vinyl and controls.
- **Acrylic** applies native Windows Acrylic blur behind a transparent Mini background.
- **Widget** shows a floating frameless vinyl surface without window shadow or Acrylic.

You can lock Mini in place with **Lock Mini** to stop dragging and resizing. **Snap to edges** docks Mini near monitor work-area edges or corners independently on each axis. Mini saves its monitor, size, and relative position in `mini-placement.json` and restores it within the available screen area.

Closing app windows can keep VinylDeck in the tray when Quit To Tray is enabled. Use tray Quit or `Ctrl+Q` for explicit exit.

## Keyboard Shortcuts

Shortcuts work while a VinylDeck window is focused.

| Action | Shortcut |
| --- | --- |
| Play / pause | `Space` |
| Previous | `Left` |
| Next | `Right` |
| Show / hide lyrics | `L` |
| Switch lyrics layout (Split / Strip) | `Shift+L` |
| Toggle romanized lyrics | `R` |
| Toggle translated lyrics | `Shift+T` |
| Fullscreen | `F` |
| Mini player | `M` |
| Cycle shell | `T` |
| Settings | `S` |
| Toggle Art Ambient | `A` |
| Close settings / leave fullscreen | `Escape` |
| Quit | `Ctrl+Q` |

Disable shortcuts in Settings -> Other. Escape remains available for closing Settings and leaving fullscreen.

Start With Windows is opt-in. When enabled, VinylDeck launches automatically after sign-in so it can sit ready while you start music normally.

## Settings

Settings persist across app windows.

<p align="center">
  <img src="../app-screenshots/13-glass-settings-about.png" width="600" alt="Settings Dialog" />
</p>

| Section | Options |
| --- | --- |
| Look | Noir and Glass visual shells, Art Ambient |
| Vinyl | Pressing (Auto, Classic Black, Clear, Smoke, Marble, Splatter, Split, Core, Galaxy, Pinwheel), Render Quality (Auto, Eco, Full), Vinyl Wobble, Film Grain |
| Lyrics | Show Lyrics, Kinetic Motion, Stage Layout (Split View / Compact Strip), Lyrics Side (Right / Left), Font Style (Display / Clean Sans / Editorial / Studio Mono), Text Size (Small–Extra Large), Auto-Romanize Foreign Scripts, Romanized Lyrics, Translated Lyrics (manual only), Translation Language |
| Display | Window mode (Main/Fullscreen/Mini), Always On Top, Lean-Back Mode, Cursor Hide, Idle Timeout, Mini Surface (Standard / Acrylic / Widget), Lock Mini, Snap to edges |
| Other | Keyboard Shortcuts, Quit To Tray, Start With Windows |
| About | App identity and build information |

## Context Menu

Right-click the main player to open the slim VinylDeck command menu with playback (`Play/Pause`, `Previous`, `Next`), `Show/Hide Lyrics`, `Art Ambient`, `Fullscreen`, `Mini Player`, `Settings`, and `Quit`. Detailed lyrics controls live on the lyrics utility strip, keyboard shortcuts, and **Settings -> Lyrics**.

Right-click Mini mode to cycle between Standard, Acrylic, and Widget surfaces, lock or unlock position, enable or disable edge snapping, or return to the Main Window (`M`).

## Visual Behavior

- Noir and Glass are the current visual shells.
- Art Ambient uses album colors to tint the atmosphere.
- Track changes triggered inside VinylDeck animate directionally.
- The record stays visually anchored and receives an in-place skip impulse, with continuous spin across Pure Vinyl, Split View, and Compact Strip transitions.

## Troubleshooting

See [Troubleshooting](./TROUBLESHOOTING.md) for media-session detection, realtime lyrics, disabled controls, WebView2, tray, and shortcut issues.


### v2.3.0 Refinements
- **Depth-of-Field Lyric Focus**: Distant lines in Split View gently soften so the active line stands out. Hover the lyrics column or scroll manually to sharpen all lines immediately.
- **Cached Lyrics Reload**: Lyrics and language enrichments are cached locally on disk (up to 250 tracks) so previously played songs reload from local storage across app restarts.
- **Unified System Tray Controls**: Right-clicking the tray icon drives your active Windows SMTC media session directly and shows track and artist status in the tray tooltip.
