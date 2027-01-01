# VinylDeck landing page

The static Astro site lives in this directory. Its only React island is the five-preset WebGL record, which loads near the viewport. The Windows app and its release pipeline are separate.

## Run and verify

Use Node 24 and npm from `landing/`.

```powershell
npm install
npm run dev
```

```powershell
npm run check
npm test
```

`npm run check` uses `@astrojs/check`. The browser suite builds the site, starts a temporary Astro preview and runs Playwright against it. It defaults to installed Chrome. Set `BROWSER_CHANNEL` or `BROWSER_PATH` for a different local Chromium browser. The suite checks desktop and narrow layouts, keyboard navigation, media, reduced motion, WebGL fallback, accessibility and the installer flow. Download requests receive local test responses. Check the actual release assets separately.

`npm run build` writes `dist/`. Netlify uses the settings in `netlify.toml`.

## Release checklist

- Verify the tag, publication date, exact asset URLs, sizes and SHA-256 values against the [GitHub releases](https://github.com/ItsRudraksh/vinyldeck/releases). Update `src/data/release.ts` and verify the signing language in `src/components/Download.astro`.
- `src/pages/llms.txt.ts` generates `/llms.txt` from the release data. The home page builds SoftwareApplication and FAQPage metadata from visible content. Verify those, the sitemap and the Open Graph image in the production build.
- Keep the installer notice and verification instructions available before either download, including without JavaScript. The in-app updater signature and Windows Authenticode are separate.
- Put new launches under a new media directory because Netlify caches media URLs immutably. Revise `src/data/previews.ts`, the tour and preview components together. Keep older public asset URLs available for existing links.

## Launch media

The owner confirmed marketing rights for the visible material in the supplied recordings and stills. The v2.6 derivatives in `public/media/v26/` contain no audio. The web clips are 30 fps H.264 MP4s with the index at the start of the file. The 24-second tour loads only when requested. Use the original sources for future edits.

| Source | Web use |
| --- | --- |
| 1080p60 launch master, MP4 remux | Amber and Glass hero loops, finishes, lighting, pairing and tour |
| Hero Selects v1, 1080p30 | Kinetic and romanized lyrics, tour |
| Hero Edit v2 Mini, 1080p30 | Mini recording, four desktop stills and tour |
| Launch screenshots | Noir and Glass layouts, playback controls, strip and 1200 × 630 social image |

Host Grotesk, Instrument Serif and IBM Plex Mono are served locally with their SIL Open Font Licenses in `public/fonts/`.
