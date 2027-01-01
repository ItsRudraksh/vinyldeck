export interface Preview {
  label: string;
  asset: string;
  description: string;
  video?: boolean;
}

const record = {
  label: 'Record', asset: 'record', video: true,
  description: 'An amber record spins above the synced lyrics for Kesariya.',
};
const desktop = {
  label: 'Desktop', asset: 'desktop', video: true,
  description: 'The Mini player switches from Standard to Acrylic over a Windows desktop.',
};
const romanized = {
  label: 'Romanized', asset: 'lyrics', video: true,
  description: 'Spring Day switches between Hangul and Latin lettering while the highlighted line advances.',
};
const widget = {
  label: 'Lyrics widget', asset: 'words',
  description: 'The current line floats over the desktop with the record hidden.',
};

export const HERO = [record, { ...romanized, label: 'Lyrics' }, desktop];
export const CONTROLS = {
  label: 'Controls', asset: 'controls',
  description: 'Playback controls and the active Spotify source appear below the record in Noir.',
};
export const GLASS_SPLIT = {
  label: 'Glass', asset: 'glass-split',
  description: 'A highlighted lyric beside a blue marble record in the Glass theme.',
};
export const LYRICS = [
  { label: 'Split', asset: 'noir-split', description: 'Stereo Hearts plays alongside its lyrics and playback controls.' },
  { label: 'Kinetic', asset: 'kinetic', video: true, description: 'The active Japanese lyric comes forward above its translation.' },
  romanized,
  { label: 'Strip', asset: 'strip', description: 'A compact lyric strip sits below the record in Glass.' },
  widget,
];
export const MINI = [
  desktop,
  { label: 'Standard', asset: 'standard', description: 'Standard Mini shows the record, title, artist and playback controls.' },
  { label: 'Acrylic', asset: 'acrylic', description: 'The Windows desktop shows through the frosted Mini player.' },
  { label: 'Vinyl widget', asset: 'vinyl', description: 'Just the record floats on the desktop without a window frame.' },
  widget,
];
export const LOOKS = [
  { label: 'Noir', asset: 'glow', video: true, description: 'A splattered amber pressing turns against changing light in Noir.' },
  { label: 'Glass', asset: 'glass', video: true, description: 'A silver record in the light Glass theme.' },
];
export const PRESSINGS = [
  { label: 'Finishes', asset: 'finishes', video: true, description: 'A selection of record finishes from the Windows app.' },
  { label: 'Auto pairing', asset: 'pairing', video: true, description: 'The pressing and its background change with the track.' },
];
