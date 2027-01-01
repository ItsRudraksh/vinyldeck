import { CRAFTS, EFFECTS, GUIDES, RELEASE } from '../data/release';

export function GET() {
  const { siteUrl, tag, installers, datePublished, releaseTagUrl, checksumsUrl, repoUrl } = RELEASE;
  return new Response(`# VinylDeck ${tag}

> Free, open-source vinyl visualizer and lyrics widget for Windows 10 and 11 (x64). Requires Microsoft WebView2. VinylDeck follows compatible Windows media sessions. Users play music in their own player.

## Release

- [Release ${tag}](${releaseTagUrl}) published ${datePublished}.
- [Source code](${repoUrl}) under the MIT license.
- [Installer and verification guide](${siteUrl}/#download). The Windows installers lack Authenticode signatures. Compare SHA-256 with [SHA256SUMS](${checksumsUrl}) before running a download.
${installers.map(file => `- [${file.filename}](${file.url}) (${file.size}). SHA-256 ${file.sha256}`).join('\n')}
- Upgrade once from v2.5.0 or earlier using the same installer format. Signed updates apply on full quit or through Settings → App → About.

## Features and limits

- Artwork and controls depend on the media session. No VinylDeck account is required.
- ${CRAFTS.length} finishes. Noir and Glass themes. Five ambient effects (${EFFECTS.join(', ')}), plus Auto pairing and Off.
- Lyrics providers receive track metadata. Matches and timing vary. Word timing may be estimated from line timing. Results are cached locally.
- Local romanization supports Hangul, kana, Gurmukhi and Devanagari. Other scripts and translations may send lyric text online. Optional AI translation uses a personal Gemini or OpenAI key. Google Translate may be used as a fallback.
- Mini views include Standard, Windows 11 Acrylic, Vinyl Widget and Lyrics Widget.

## Guides

${GUIDES.map(guide => `- [${guide.name}](${siteUrl}/${guide.slug}/)`).join('\n')}
`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
