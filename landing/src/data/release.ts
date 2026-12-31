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
  code: string;
  materialClass: number; // 0=classic, 1=kintsugi, 2=frosted, 3=cdr, 4=splatter
  track: string;
  artist: string;
  bpm: string;
  primary: [number, number, number];
  secondary: [number, number, number];
  accent: [number, number, number];
  swatchHex: string;
  ringHex: string;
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
  ogImage: 'https://vinyldeck.netlify.app/assets/meta/og-vinyldeck-v2.5.jpg',
  installers: [
    {
      id: 'exe',
      label: 'Download for Windows (.exe)',
      shortLabel: 'NSIS Setup (.exe)',
      filename: 'VinylDeck_2.6.0_x64-setup.exe',
      size: '4.32 MiB',
      url: 'https://github.com/ItsRudraksh/vinyldeck/releases/download/v2.6.0/VinylDeck_2.6.0_x64-setup.exe',
      sha256: 'ecad9dd4723fa51f06a158d386479978fbbd1ace2570541e34223e5af1e46fc2',
      recommended: true,
      notes: 'Fast per-user installer. Zero admin bloat, clean uninstall.',
    },
    {
      id: 'msi',
      label: 'Windows Installer (.msi)',
      shortLabel: 'MSI Package (.msi)',
      filename: 'VinylDeck_2.6.0_x64_en-US.msi',
      size: '6.13 MiB',
      url: 'https://github.com/ItsRudraksh/vinyldeck/releases/download/v2.6.0/VinylDeck_2.6.0_x64_en-US.msi',
      sha256: 'd7e8fb38b23d9c13772d81c2d1345ad84101f614a29e6545626accf48e8fcfb8',
      notes: 'Standard Microsoft Installer package for managed or silent installs.',
    },
  ] satisfies InstallerArtifact[],
} as const;

export const HERO_PRESSINGS: HeroPressingPreset[] = [
  {
    id: 'kintsugi',
    name: 'Kintsugi Gold',
    code: 'CRAFT 09',
    materialClass: 1,
    track: 'How Cruel',
    artist: 'Auto-Paired Press',
    bpm: '33⅓ RPM',
    primary: [0.11, 0.10, 0.11],
    secondary: [0.22, 0.19, 0.18],
    accent: [0.92, 0.72, 0.28],
    swatchHex: '#D8A94B',
    ringHex: '#25211E',
    spec: 'Obsidian lacquer fractured with 24k metallic gold veins & clearcoat anisotropy.',
  },
  {
    id: 'classic',
    name: 'Classic 180g',
    code: 'CRAFT 01',
    materialClass: 0,
    track: '180db_ [130]',
    artist: 'Auto-Paired Press',
    bpm: '33⅓ RPM',
    primary: [0.06, 0.06, 0.07],
    secondary: [0.13, 0.13, 0.15],
    accent: [0.85, 0.87, 0.90],
    swatchHex: '#191B1F',
    ringHex: '#3C4048',
    spec: 'Deep carbon-black 180-gram compound with razor-sharp GGX studio light-band.',
  },
  {
    id: 'frosted',
    name: 'Frosted Glass',
    code: 'CRAFT 12',
    materialClass: 2,
    track: 'Who Is She?',
    artist: 'Auto-Paired Press',
    bpm: '33⅓ RPM',
    primary: [0.76, 0.80, 0.84],
    secondary: [0.90, 0.91, 0.92],
    accent: [0.96, 0.84, 0.68],
    swatchHex: '#CDD4DC',
    ringHex: '#8E99A6',
    spec: 'Warm Beer-Lambert frosted acrylic with translucent rim thickness & micro-sparkle.',
  },
  {
    id: 'cdr',
    name: 'Holographic CD-R',
    code: 'CRAFT 14',
    materialClass: 3,
    track: 'Labyrinth',
    artist: 'Auto-Paired Press',
    bpm: '33⅓ RPM',
    primary: [0.76, 0.80, 0.85],
    secondary: [0.58, 0.64, 0.72],
    accent: [0.46, 0.84, 0.96],
    swatchHex: '#8AD0E8',
    ringHex: '#506478',
    spec: 'Optical polycarbonate diffraction grating with pointer-reactive spectral dispersion.',
  },
  {
    id: 'splatter',
    name: 'Amber Splatter',
    code: 'CRAFT 05',
    materialClass: 4,
    track: 'Verbatim',
    artist: 'Auto-Paired Press',
    bpm: '33⅓ RPM',
    primary: [0.76, 0.34, 0.12],
    secondary: [0.94, 0.64, 0.24],
    accent: [0.98, 0.86, 0.56],
    swatchHex: '#D86A2B',
    ringHex: '#7A3314',
    spec: 'Translucent burnt-amber pressing streaked with molten cream & copper splatters.',
  },
];

export const ALL_16_CRAFTS = [
  'Classic 180g Black',
  'Color-in-Color',
  'Marble Swirl',
  'Galaxy Smoke',
  'Splatter Press',
  'Half-and-Half',
  'Tri-Color Pie',
  'Picture Disc',
  'Kintsugi Gold',
  'Ceramic Glaze',
  'Acetate Dubplate',
  'Frosted Glass',
  'Liquid-Filled',
  'Holographic CD-R',
  'Dichroic Prism',
  'Coke-Bottle Clear',
] as const;

export const LIVING_SHADERS = [
  {
    name: 'Kawarp Fluid',
    code: 'SHD-01',
    desc: 'Slow-breathing domain-warped pigment clouds extracted from live album art.',
  },
  {
    name: 'Optical Caustics',
    code: 'SHD-02',
    desc: 'Refracted water-glass interference patterns drifting behind the platter.',
  },
  {
    name: 'Light Shafts',
    code: 'SHD-03',
    desc: 'Volumetric studio beams sweeping gently across the listening stage.',
  },
  {
    name: 'Studio Beam',
    code: 'SHD-04',
    desc: 'Focused gallery overhead spotlight for dark-room vinyl contrast.',
  },
  {
    name: 'Aurora Ribbon',
    code: 'SHD-05',
    desc: 'Layered atmospheric bands calibrated to each track’s dominant hues.',
  },
  {
    name: 'Vinyl Glow',
    code: 'SHD-06',
    desc: 'Subtle radial halo anchored behind the spinning disc silhouette.',
  },
  {
    name: 'Auto Paired',
    code: 'SHD-07',
    desc: '450 ms GPU crossfade that picks both shader and vinyl craft per track.',
  },
] as const;

const PRIMARY_INSTALLER = RELEASE.installers[0];
const MSI_INSTALLER = RELEASE.installers[1];

export const HARDWARE_SPECS = [
  { label: 'Architecture', value: 'Tauri v2 · Rust Core · WebGL2 GLSL 300 es' },
  { label: 'Media Hook', value: 'Native Windows WinRT SMTC (Zero API keys / Zero login)' },
  { label: 'Compatible Apps', value: 'Spotify, YouTube Music, Apple Music, Tidal, Chrome/Edge, Local Players' },
  { label: 'Installer Size', value: `${PRIMARY_INSTALLER.size} (.exe) · ${MSI_INSTALLER.size} (.msi)` },
  { label: 'Operating System', value: 'Windows 10 (1903+) & Windows 11 (x64)' },
  { label: 'GPU Acceleration', value: 'Hardware DXGI WebView2 · Adaptive FPS & Tray Idle Sleep' },
  { label: 'Lyrics Engine', value: 'Word-level sync · Split, Strip, Kinetic & Lyrics Widget · 7 type styles · Auto-Romanize · AI Translation' },
  { label: 'Mini Surfaces', value: 'Standard, Win11 Acrylic, Vinyl Widget & Lyrics Widget · 160–600px · Position lock & snap' },
  { label: 'License & Privacy', value: 'MIT Open Source · Zero telemetry · Zero account required' },
] as const;

export const FAQ_ITEMS = [
  {
    q: 'Does VinylDeck require my Spotify password, API key, or a browser extension?',
    a: 'No. VinylDeck reads playback state, track metadata, and album artwork directly from Windows System Media Transport Controls (WinRT SMTC). If Windows shows a media card for it—Spotify, YouTube Music, Apple Music, Tidal, a browser tab, or a local player—VinylDeck locks on automatically.',
  },
  {
    q: 'Why does Windows Defender SmartScreen show a warning on the installer?',
    a: `VinylDeck ${RELEASE.tag} is an independent open-source Windows release currently distributed without a paid commercial Authenticode certificate. Windows SmartScreen flags new unsigned executables until enough reputation builds or open-source code signing is attached. Every release publishes exact SHA-256 checksums on GitHub Releases so you can verify the binary byte-for-byte before running it.`,
  },
  {
    q: 'How does VinylDeck handle non-Latin lyrics like Hindi, Punjabi, Japanese, or Korean?',
    a: 'Built-in automatic romanization converts Devanagari, Gurmukhi, Japanese Kana/Kanji, Hangul, Cyrillic, and Arabic scripts into readable Latin phonetics inline alongside the original line—plus optional AI poetic translation when you want meaning without losing timing. Your font, romanization, and translation settings carry into the floating Lyrics Widget too.',
  },
  {
    q: 'Can I keep VinylDeck or standalone lyrics floating over my desktop?',
    a: 'Yes. Open Settings → App → Advanced → Mini Surface (or press B while Mini is focused) to cycle between Standard, Windows 11 frosted Acrylic, frameless Vinyl Widget, and standalone Lyrics Widget. Resize from 160px to 600px, snap to screen edges (G), minimize to the Windows System Tray, or lock Mini (L) to prevent dragging or resizing—note that Lock Mini locks position and size, not click-through.',
  },
  {
    q: 'How is VinylDeck different from Rainmeter or Wallpaper Engine music skins?',
    a: `Rainmeter requires installing skins, tweaking .ini files, and maintaining third-party plugins like WebNowPlaying when browsers update. VinylDeck is a single ${PRIMARY_INSTALLER.size} native installer that works out of the box in under ten seconds with real WebGL2 PBR vinyl materials, living shaders, and word-synced lyrics.`,
  },
] as const;
