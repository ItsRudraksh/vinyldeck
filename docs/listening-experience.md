# VinylDeck listening experience

## What should feel different

Recognize the record before reading its title. Put variation in the material, color and room light. Keep the controls in familiar places. Each album should return to its own pressing across Main, Fullscreen and Mini. A quiet black record can carry a colorful room. A busy record needs space around it.

This applies a finding from [Hekkert, Snelders and van Wieringen](https://pubmed.ncbi.nlm.nih.gov/12648393/) about novelty and familiarity in product preference. It is a design hypothesis. Neither retention nor sharing has been measured in VinylDeck. Test whether listeners can recognize a returning album, reach playback controls without searching and read a whole phrase while the record turns.

## What drove the changes

| Baseline | Decision | Regression check |
| --- | --- | --- |
| Different pressing names shared the same visual treatment. Small bright details could dominate a mostly neutral cover. | Use a bounded thumbnail, perceptual color distances, area weighting and deterministic selection. Keep black and white meaningful. | Repeat identical art and seed. Compare a grey sleeve with a tiny red mark against an evenly divided red and blue sleeve. |
| Acrylic Mini still painted its own scene. Right-click was suppressed. Snap required two nearby edges. | Separate Standard, Acrylic and Widget. Place the disc directly on the desktop in Widget. Keep lock independent of playback and always-on-top. | Right-click a locked Mini, unlock it, drag along one edge, then into a corner. Reopen with the second monitor disconnected. |
| Continuous motion could compete with lyric reading. | Emphasize phrase arrivals. Use word synchronization only where timestamps exist. Keep the line readable during keyboard browsing. | Check translation, long lines, joined scripts, seeking, pause and reduced motion. |
| Progress polling, hidden filters and tray artwork copies spent work on invisible changes. | Suspend unnecessary visual work and let users override automatic quality. | Compare equal-length playing, paused, hidden and Mini runs including the WebView2 children. |

### Materials and color

[Physical pressing samples](https://www.gottagrooverecords.com/vinyl-colors/) and [Zenith's color processes](https://zenithrecords.org/services/coloured-vinyl/) suggest distinct geometries. A smaller pool inside another color, radial flecks and translucent clouds should read differently even with the same palette. Preserve an unobstructed label. See [Oklab](https://bottosson.github.io/posts/oklab/) and [Material Color Utilities](https://github.com/material-foundation/material-color-utilities/blob/main/concepts/color_extraction.md) for perceptual clustering and ranking.

### Platform decisions

Windows Terminal has its own [inactive-window behavior](https://learn.microsoft.com/windows/terminal/customize-settings/interaction). [Windows Acrylic](https://learn.microsoft.com/en-gb/windows/apps/design/style/acrylic) is subject to system settings and power policy. Compare both windows over the same high-detail backdrop while focused and unfocused. An opaque fallback must still have readable controls. Use native [window effects](https://github.com/tauri-apps/window-vibrancy) for desktop blur. An in-page filter cannot sample other applications. [Liquid Glass for AppKit](https://github.com/Stapxs/liquid-glass-rs) targets macOS. No alternate renderer is necessary for a clear Windows widget.

One [multi-monitor report](https://www.reddit.com/r/truespotify/comments/1svtla7/spotify_mini_player_keeps_moving_on_desktop_app/) illustrates why size and display matter as much as coordinates. Use [end of move or resize](https://learn.microsoft.com/en-us/windows/win32/winmsg/wm-exitsizemove) so pausing during a drag never pulls the window away.

### Cost and accessibility

Prefer [transform and opacity](https://web.dev/articles/animations-overview) over repeated painting. Respect [reduced motion](https://www.w3.org/WAI/WCAG21/Understanding/animation-from-interactions). No inferred audio beats or background audio capture. A local neural model would need to outperform palette rules in blinded comparisons and justify [startup and inference costs](https://onnxruntime.ai/docs/tutorials/web/performance-diagnosis.html) on integrated graphics.

## Development measurement

Compared the intermediate refresh before the last rendering pass with the optimized frontend in headless Chromium using the mock player, Full quality, expressive lyrics, 900 × 700 CSS pixels and 1.25 device scale. After 5.5 seconds of warmup, three four-second samples gave renderer CPU times of 70/70/70 and 33/30/34 percent of one core. The GPU process consumed 60/62/60 and 42/38/42 percent of one CPU core. These process counters cannot establish hardware GPU utilization, battery life or a speedup over the installed Windows release.

A separate browser check observed one continuous disc animation, about 102 degrees of travel in half a second and zero disc style mutations at settled Full speed. Check pause, resume, Eco, Full and both skip directions again under heavy contention. A two-frame skip sample exceeded 60 degrees during concurrent builds and passed in isolation. Record elapsed time alongside angle because two frames have no fixed duration.

## Next evaluation

Use a clean profile and an upgraded v2 profile. Try 160 square, 280 square, wide and tall Mini, then landscape and portrait Main. Check both shells and all three Mini surfaces against light and dark backgrounds. Record CPU time, private bytes, GPU load and missed frames separately in release builds. Repeat on an integrated GPU on battery before claiming a performance gain. The optional pressing card uses track and artist text plus a drawing made from the pressing colors. Check whether listeners can discover it in the right-click menu and paste it without help.
