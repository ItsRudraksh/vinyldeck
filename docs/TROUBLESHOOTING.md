# Troubleshooting (v2.6.0)

## No Track Appears

- Use desktop mode (`npm run tauri dev` or the installed app). Browser mode (`npm run dev`) always uses `MockSource`.
- Start playback in a media app (Spotify, Edge/Chrome, VLC) and verify it appears in Windows media controls.

## GPU Selection, WebGL2 Fallback Or Frame Drops

- On hybrid laptops (integrated + discrete GPU), open **Settings -> Other -> GPU Preference** (`Auto`, `Force Discrete GPU`, `Power Saver (iGPU)`) and restart VinylDeck. Check **Settings -> About** to see the active DXGI adapter profile.
- If a low-power GPU struggles with WebGL2 PBR discs or GPU ambient shaders, set **Settings -> Vinyl -> Render Quality** to **Eco** (or set Ambient to **Off**) for instant lightweight fallback.

## Audio Reactivity Is Quiet Or Inactive

- Confirm **Audio Reactivity** is enabled in **Settings -> Vinyl**.
- WASAPI loopback captures the Windows default audio output device. If you switched audio devices (e.g., speakers to Bluetooth headphones), toggle **Audio Reactivity** off/on or restart VinylDeck so the capture thread rebinds to the new endpoint.
- Audio reactivity is intentionally calm (subtle sheen and atmospheric flow without jarring on-beat zoom/thump).

## Lyrics Hide Automatically On Some Tracks

Expected for instrumental tracks or tracks with no indexed lyrics. VinylDeck collapses smoothly back to Pure Vinyl without turning off your lyrics toggle; the next vocal track reopens lyrics automatically. Hover the top-right lyrics icon to inspect status or click **Retry**.

## Romanized Or Translated Lyrics Do Not Appear

- **Romanized (`R`)**: Replaces primary lyrics in-place for non-Latin scripts while preserving karaoke sweep. Korean Hangul, Japanese Kana, Punjabi Gurmukhi, and Hindi Devanagari romanize instantly offline; Apple Music TTML tracks use embedded syllable transliterations; Kanji, Chinese, Arabic, and Cyrillic enrich per-line via the backend. Already-Latin tracks skip redundant romanization.
- **Translated (`Shift+T`)**: Stacks translated subtitles in your chosen **Translation Language** (12 languages). If BYOK AI translation (**Gemini 2.5 Flash** / **OpenAI GPT-4o Mini**) is configured and returns an error or quota limit, VinylDeck automatically falls back to free GTX translation.

## Clearing The On-Disk Lyrics Cache

VinylDeck persists up to 250 fetched lyric tracks and 250 enrichments in `%APPDATA%\com.vinyldeck.app\lyrics_cache_v1.json`. If upstream lyrics were fixed and you want a fresh fetch, click **Retry**, delete `lyrics_cache_v1.json`, or invoke `cmd_lyrics_clear_cache`.

## Controls Are Disabled Or Artwork Looks Stale

- VinylDeck mirrors capabilities reported by Windows SMTC; some players expose play/pause without seek or skip.
- If metadata or artwork looks stale, verify Windows media controls show the current track, restart playback in the source app, or restart VinylDeck.

## Mini Surface Does Not Blur, Drag, Or Snap

- Acrylic blur requires **Settings → App → Advanced → Mini Surface → Acrylic** on Windows 10/11 builds with transparency effects enabled. Live single-tint Acrylic stays translucent behind Noir and Glass even when Mini loses focus. **Vinyl Widget** and **Lyrics Widget** intentionally disable Acrylic, DWM border/rounding, and window shadow.
- If Mini will not drag or resize, unlock **Lock Mini** (`L` in Mini or via Mini right-click menu). Enable **Snap to edges** (`G` in Mini) to dock near screen edges/corners.
- Lyrics Widget uses Mini's shared frameless window independently of Main's Show Lyrics toggle and shares your font, formatting, romanization, and translation settings; click-to-seek is intentionally disabled in Mini.

## App Closes To Tray Instead Of Exiting

**Quit To Tray** is enabled by default. Use tray **Quit**, press `Ctrl+Q`, or disable **Quit To Tray** in **Settings -> Other**.

## Desktop Updater Does Not Apply An Update

- VinylDeck checks GitHub Releases over HTTPS (`latest.json` with installer format keys) roughly **10 seconds** after startup and every **24 hours** while running, downloading signed updater packages in the background.
- **Close-to-tray alone does not apply** a pending update. Use tray **Quit**, press `Ctrl+Q`, disable **Quit To Tray** and close, or use **Settings → App → About** to manually apply & restart. Full quit installs silently with no reopen.
- If you are on **v2.5.0 or earlier**, perform a one-time manual upgrade from [v2.6.0 Releases](https://github.com/ItsRudraksh/vinyldeck/releases/tag/v2.6.0), choosing the **same installer type** (EXE or MSI) you already installed.

## WebView2 Or Unsigned Installer Warnings

- VinylDeck requires the Microsoft WebView2 Runtime on Windows.
- Tauri updater package signatures are distinct from Windows Authenticode code signing. Unsigned installers may still display `Publisher: Unknown` in Windows UAC until signed with a trusted Authenticode certificate.
