# VinylDeck Landing Page

Static Astro + React + Tailwind CSS v4 marketing site for VinylDeck.

## Run locally

```bash
npm install
npm run dev
```

## Verify and build

```bash
npm run check
npm run build
```

Production output is generated in `dist/`.

## Deploy

Configured for Netlify static hosting via `netlify.toml` (`base = "landing"`, `command = "npm run build"`, `publish = "dist"`, Node 24).

## Release metadata and media

- Update release version, tag, date, GitHub Release URLs, installer sizes, SHA-256 checksums, and OG image URL in `src/data/release.ts`.
- Page titles, hardware specs, and FAQ entries derive version and installer sizes from `RELEASE` automatically.
- Keep `public/llms.txt` version and installer lines synced with `src/data/release.ts` on each release.
- Place live captures and posters in `public/media/` and OG images in `public/assets/meta/`.
- Older v2.4.0 MP4 clips remain in `public/media/` and are labeled as archival captures on the site.
