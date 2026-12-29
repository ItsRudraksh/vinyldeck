import { useEffect } from "react";
import { useVinylDeckStore } from "../lib/playback/store";
import { applyAmbientColors, applyVinylPressing, resetAmbientColors, resetVinylPressing } from "../lib/themes/applier";
import type { AmbientArtDirection } from "../lib/themes/applier";
import { extractPaletteFromPixels } from "../lib/vinyl/artworkPalette";
import type { ArtworkPalette } from "../lib/vinyl/artworkPalette";
import { clamp, oklabToRgb, toOklab } from "../lib/vinyl/color";
import type { RgbColor } from "../lib/vinyl/color";
import { deriveVinylPressing, seededUnit } from "../lib/vinyl/pressingEngine";

const PALETTE_SIZE = 72;
const CACHE_SIZE = 8;
const MAX_CACHED_URL_CHARS = 8_000_000;
const paletteCache = new Map<string, Promise<ArtworkPalette | null>>();
let cachedUrlChars = 0;

interface UseColorExtractionOptions {
  ambientEnabled?: boolean;
  seed?: string;
  vinylEnabled?: boolean;
}

export function extractArtworkPalette(artworkSrc: string): Promise<ArtworkPalette | null> {
  const cached = paletteCache.get(artworkSrc);
  if (cached) {
    paletteCache.delete(artworkSrc);
    paletteCache.set(artworkSrc, cached);
    return cached;
  }

  const pending = loadImage(artworkSrc).then((image) => {
    const canvas = document.createElement("canvas");
    canvas.width = PALETTE_SIZE;
    canvas.height = PALETTE_SIZE;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, PALETTE_SIZE, PALETTE_SIZE);
    return extractPaletteFromPixels(context.getImageData(0, 0, PALETTE_SIZE, PALETTE_SIZE).data, PALETTE_SIZE, PALETTE_SIZE);
  }).catch(() => {
    if (paletteCache.get(artworkSrc) === pending) dropCachedPalette(artworkSrc);
    return null;
  });

  if (artworkSrc.length <= MAX_CACHED_URL_CHARS) {
    paletteCache.set(artworkSrc, pending);
    cachedUrlChars += artworkSrc.length;
    while (paletteCache.size > CACHE_SIZE || cachedUrlChars > MAX_CACHED_URL_CHARS) {
      const [oldest] = paletteCache.keys();
      dropCachedPalette(oldest);
    }
  }
  return pending;
}

function dropCachedPalette(source: string): void {
  if (paletteCache.delete(source)) cachedUrlChars -= source.length;
}

export function useColorExtraction(artworkDataUrl: string | null, options: UseColorExtractionOptions = {}): void {
  const mode = useVinylDeckStore((state) => state.settings.vinylPressing ?? "auto");
  const hasTrack = useVinylDeckStore((state) => (
    !state.devForceEmpty && Boolean(state.playback.track || state.playback.album)
  ));
  const { ambientEnabled = true, seed = "", vinylEnabled = true } = options;

  useEffect(() => {
    let stale = false;

    if (!ambientEnabled || !artworkDataUrl) resetAmbientColors();
    if (!vinylEnabled || (!artworkDataUrl && !hasTrack)) resetVinylPressing();

    function applyPalette(palette: ArtworkPalette | null): void {
      if (stale) return;
      const pressing = deriveVinylPressing(palette, seed, mode);
      if (palette && ambientEnabled) applyAmbientColors(artDirection(palette, pressing.seedHash));
      else resetAmbientColors();

      if (vinylEnabled && (artworkDataUrl || hasTrack)) applyVinylPressing(pressing);
    }

    if (artworkDataUrl) void extractArtworkPalette(artworkDataUrl).then(applyPalette);
    else applyPalette(null);

    return () => { stale = true; };
  }, [artworkDataUrl, mode, hasTrack, ambientEnabled, seed, vinylEnabled]);
}

function artDirection(palette: ArtworkPalette, seed: number): AmbientArtDirection {
  const { chromaCoverage, contrast, hueFamilies, lightness } = palette.characteristics;
  const layout = hueFamilies >= 2 ? "split" : contrast > 0.35 || lightness < 0.42 ? "spot" : "wash";
  const left = seededUnit(seed ^ 0x56b913c6) < 0.5;
  return {
    layout,
    primary: ambientColor(palette.primary, 0.58),
    secondary: ambientColor(palette.secondary, 0.51),
    accent: ambientColor(palette.accent, 0.67),
    x: `${left ? 38 : 62}%`,
    strength: clamp(0.65 + chromaCoverage * 0.25 + contrast * 0.15, 0.65, 0.96).toFixed(2),
  };
}

function ambientColor(rgb: RgbColor, targetLightness: number): string {
  const color = toOklab(rgb);
  return oklabToRgb({
    l: color.l * 0.23 + targetLightness * 0.77,
    a: color.a * 0.78,
    b: color.b * 0.78,
  }).hex;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}
