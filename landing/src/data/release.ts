export interface InstallerArtifact {
  id: 'exe' | 'msi';
  label: string;
  shortLabel: string;
  filename: string;
  size: string;
  url: string;
  sha256: string;
  recommended?: boolean;
  notes: string;
}

export interface HeroPressingPreset {
  id: string;
  name: string;
  materialClass: number; // 0=classic, 1=kintsugi, 2=frosted, 3=cdr, 4=splatter
  primary: [number, number, number];
  secondary: [number, number, number];
  accent: [number, number, number];
  swatchHex: string;
  spec: string;
}

export const RELEASE = {
  version: '2.6.0',
  tag: 'v2.6.0',
  datePublished: '2026-12-31',
  os: 'Windows 10 & Windows 11 (x64)',
  license: 'MIT License',
  repoUrl: 'https://github.com/ItsRudraksh/vinyldeck',
  releasesUrl: 'https://github.com/ItsRudraksh/vinyldeck/releases',
  releaseTagUrl: 'https://github.com/ItsRudraksh/vinyldeck/releases/tag/v2.6.0',
  siteUrl: 'https://vinyldeck.netlify.app',
  ogImage: 'https://vinyldeck.netlify.app/assets/meta/og-vinyldeck-v2.6.jpg',
  checksumsUrl: 'https://github.com/ItsRudraksh/vinyldeck/releases/download/v2.6.0/SHA256SUMS',
  installers: [
    {
      id: 'exe',
      label: 'Download EXE',
      shortLabel: 'NSIS Setup (.exe)',
      filename: 'VinylDeck_2.6.0_x64-setup.exe',
      size: '4.32 MiB',
      url: 'https://github.com/ItsRudraksh/vinyldeck/releases/download/v2.6.0/VinylDeck_2.6.0_x64-setup.exe',
      sha256: 'ecad9dd4723fa51f06a158d386479978fbbd1ace2570541e34223e5af1e46fc2',
      recommended: true,
      notes: 'Recommended for a new installation.',
    },
    {
      id: 'msi',
      label: 'Download MSI',
      shortLabel: 'MSI Package (.msi)',
      filename: 'VinylDeck_2.6.0_x64_en-US.msi',
      size: '6.13 MiB',
      url: 'https://github.com/ItsRudraksh/vinyldeck/releases/download/v2.6.0/VinylDeck_2.6.0_x64_en-US.msi',
      sha256: 'd7e8fb38b23d9c13772d81c2d1345ad84101f614a29e6545626accf48e8fcfb8',
      notes: 'For managed PCs or an existing MSI install.',
    },
  ] satisfies InstallerArtifact[],
} as const;

export const HERO_PRESSINGS: HeroPressingPreset[] = [
  {
    id: 'kintsugi',
    name: 'Kintsugi Gold',
    materialClass: 1,
    primary: [0.11, 0.10, 0.11],
    secondary: [0.22, 0.19, 0.18],
    accent: [0.92, 0.72, 0.28],
    swatchHex: '#D8A94B',
    spec: 'Fine gold seams run through deep black lacquer.',
  },
  {
    id: 'classic',
    name: 'Classic 180g',
    materialClass: 0,
    primary: [0.06, 0.06, 0.07],
    secondary: [0.13, 0.13, 0.15],
    accent: [0.85, 0.87, 0.90],
    swatchHex: '#191B1F',
    spec: 'A ribbon of light moves across the dark grooves.',
  },
  {
    id: 'frosted',
    name: 'Frosted Glass',
    materialClass: 2,
    primary: [0.76, 0.80, 0.84],
    secondary: [0.90, 0.91, 0.92],
    accent: [0.96, 0.84, 0.68],
    swatchHex: '#CDD4DC',
    spec: 'Softly tinted glass with a translucent rim.',
  },
  {
    id: 'cdr',
    name: 'Holographic CD-R',
    materialClass: 3,
    primary: [0.76, 0.80, 0.85],
    secondary: [0.58, 0.64, 0.72],
    accent: [0.46, 0.84, 0.96],
    swatchHex: '#8AD0E8',
    spec: 'Move the pointer across the disc to shift the spectrum.',
  },
  {
    id: 'splatter',
    name: 'Amber Splatter',
    materialClass: 4,
    primary: [0.76, 0.34, 0.12],
    secondary: [0.94, 0.64, 0.24],
    accent: [0.98, 0.86, 0.56],
    swatchHex: '#D86A2B',
    spec: 'Cream flecks scattered across warm amber vinyl.',
  },
];

export const CRAFTS = [
  'Classic Black', 'Veined Marble', 'Liquid-Filled', 'Brushed Dubplate',
  'Stoneware Ceramic', 'Frosted Glass', 'Holographic CD-R', 'Kintsugi Gold',
  'Dichroic Crystal', 'Clear', 'Smoke', 'Splatter', 'Split', 'Core', 'Galaxy', 'Pinwheel',
];

export const EFFECTS = ['Kawarp Fluid', 'Optical Caustics', 'Light Shafts', 'Studio Beam', 'Aurora Ribbon'];

export const GUIDES = [
  { slug: 'spotify-lyrics-widget-windows', name: 'Spotify lyrics on Windows' },
  { slug: 'windows-11-floating-music-widget', name: 'Floating Mini player' },
  { slug: 'multilingual-romanized-lyrics', name: 'Romanization and translation' },
  { slug: 'vs/rainmeter-music-player', name: 'VinylDeck vs. Rainmeter' },
];

export const FAQ_ITEMS = [
  {
    q: 'Will it work with my music player?',
    a: 'Play a track and check the Windows media controls. If you see a title and artist there, VinylDeck can usually follow along. Your player or browser must publish a Windows media session (SMTC). Artwork, timing, seeking and playback controls depend on what it shares.',
  },
  {
    q: 'Do I need a subscription or a login?',
    a: 'VinylDeck is free and open source under the MIT license. It needs no VinylDeck account, streaming password or browser extension. You keep playing music in your own player, with its usual account or subscription requirements.',
  },
  {
    q: 'Why are lyrics missing or slightly off?',
    a: 'VinylDeck looks for a matching recording using track metadata. LyricsPlus, KuGou, BetterLyrics and LRCLIB may have different versions or no match. When only line timing is available, VinylDeck estimates the timing of individual words.',
  },
  {
    q: 'What data leaves my PC?',
    a: 'Playback comes from Windows. Lyrics lookups send track details to online providers and results are cached locally. Online romanization and translation can send lyric text to Google, or to Gemini or OpenAI with your own key. Google Translate can also serve as a fallback. Update checks contact GitHub.',
  },
  {
    q: 'Why might Windows warn me about the download?',
    a: 'These installers have no Windows Authenticode signature. SmartScreen may flag an unrecognized download. Check the release source and file hash before running anything. A matching hash confirms a file matches the published copy. It does not establish who signed it or guarantee safety.',
  },
  {
    q: 'How do I update VinylDeck?',
    a: 'From v2.5.0 or earlier, install this version once with the same installer type you used before. VinylDeck then checks GitHub shortly after launch and daily while running. It verifies signed update packages and installs on full quit or when you apply and restart in Settings → App → About. Closing to the tray keeps the app running.',
  },
];
