---
name: vinyldeck-visual-qa
description: Verify VinylDeck record materials, lyrics, responsive layouts, or native Windows Mini changes. Use when visual acceptance depends on a real WebView, transparent pixels, physical monitor coordinates, or a repeatable mock playback fixture.
---

Read AGENTS.md and docs/listening-experience.md. Choose the checks relevant to the changed surfaces. Save temporary captures outside the repo.

## Browser fixtures

Use npm run dev with the browser MockSource. For repeatable screenshots pause the mock source, set leanBackMode false and change only the browser store. Apply the matching shell tokens with applyVisualMode. Wait for the label image to decode, the expected html data-vinyl-recipe, and transition completion.

- Compare all nine manual pressings on one cover, then Auto across neutral, vivid and missing artwork. Check computed texture backgrounds and the stationary tonearm separately from disc rotation.
- At 700 × 560, 900 × 700 and portrait 700 × 900, inspect Split, Strip, no lyrics, keyboard browsing and Settings scroll reachability. Include long joined scripts and translation. Confirm data-motion switches to calm for reduced motion and Eco.
- For a browser-only Mini fixture, intercept the development window module in the test and override getCurrentRenderWindowMode to return mini. Keep isTauri false. Inspect 160 square, 280 square, 500 × 190 and tall. Cycle surfaces using right-click, then move the pointer outside and check idle alpha with a transparent screenshot. Tab must reveal the controls. Test menu removal while focused.

## Native verification

Use npm run tauri dev. Record original preferences and placement. Restore any temporary changes. Avoid altering playback in the live media source.

- WebView captures show page alpha. Check desktop blur using a composited window over a controlled patterned background. Try active and inactive Acrylic, then Widget. Check the rectangle for shadow or tint.
- Drag to a single edge and a corner, pausing mid-drag. Snap happens on WM_EXITSIZEMOVE. Expected inset equals 8 logical pixels scaled for that monitor. Lock blocks drag and resize while preserving right-click. Reopen and compare monitor, bounds and settings.
- Record which tests ran on real hardware. Synthetic negative origins and DPI tests do not establish a physical multi-monitor pass. For performance, compare matching release scenarios including WebView2 child processes.