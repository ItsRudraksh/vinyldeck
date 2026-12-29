// src/lib/vinyl/materialPhysics.ts
// Physical material & rotational inertia specifications for every VinylDeck disc craft.
// Calibrated against a Technics SL-1200G direct-drive platter (0.32 N·m torque,
// 0.7s spin-up for 180g reference vinyl) scaled by moment of inertia I = 0.5 * m * R^2.

import type { VinylPressingRecipe } from "./pressingEngine";

export type DiscMaterialClass =
  | "vinyl"
  | "marble"
  | "liquid"
  | "dubplate"
  | "ceramic"
  | "frosted"
  | "cdr"
  | "kintsugi"
  | "dichroic";

export interface DiscPbrParams {
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  ior: number;
  anisotropy: number;
  iridescence: number;
  dispersion: number;
  translucency: number;
  subsurfaceDepth: number;
  grooveDepth: number;
}

export interface PhysicalDiscProfile {
  materialClass: DiscMaterialClass;
  materialTag: string;
  massKg: number;
  /** Per-60fps-frame acceleration lerp toward target RPM (higher = snappier). */
  spinUpLerp: number;
  /** Per-60fps-frame braking/coast-down lerp (lower = heavier coast). */
  coastDownLerp: number;
  /** Skip impulse multiplier (lighter discs kick harder). */
  skipImpulseScale: number;
  /** Radial eccentricity / physical warp wobble scale (0..1.5). */
  wobbleScale: number;
  /** Wobble oscillation frequency in Hz. */
  wobbleHz: number;
  /** Fluid slosh coupling (0 for rigid discs, 1 for liquid-filled). */
  fluidSlosh: number;
  /** Shader material code passed to WebGL2 PBR fragment shader. */
  shaderMaterialId: number;
  pbr: DiscPbrParams;
}

const REFERENCE_VINYL: PhysicalDiscProfile = {
  materialClass: "vinyl",
  materialTag: "180g Audiophile PVC",
  massKg: 0.18,
  spinUpLerp: 0.064,
  coastDownLerp: 0.020,
  skipImpulseScale: 1.0,
  wobbleScale: 1.0,
  wobbleHz: 0.55,
  fluidSlosh: 0,
  shaderMaterialId: 0,
  pbr: {
    metalness: 0.02,
    roughness: 0.24,
    clearcoat: 0.85,
    clearcoatRoughness: 0.10,
    ior: 1.54,
    anisotropy: 0.88,
    iridescence: 0.12,
    dispersion: 0.04,
    translucency: 0.04,
    subsurfaceDepth: 0.0,
    grooveDepth: 0.85,
  },
};

const MARBLE_STONE: PhysicalDiscProfile = {
  materialClass: "marble",
  materialTag: "Carrara Veined Stone · 950g",
  massKg: 0.95,
  spinUpLerp: 0.024,
  coastDownLerp: 0.0085,
  skipImpulseScale: 0.45,
  wobbleScale: 0.18,
  wobbleHz: 0.34,
  fluidSlosh: 0,
  shaderMaterialId: 1,
  pbr: {
    metalness: 0.0,
    roughness: 0.46,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
    ior: 1.62,
    anisotropy: 0.35,
    iridescence: 0.04,
    dispersion: 0.02,
    translucency: 0.18,
    subsurfaceDepth: 0.045,
    grooveDepth: 0.52,
  },
};

const LIQUID_FILLED: PhysicalDiscProfile = {
  materialClass: "liquid",
  materialTag: "Liquid-Filled Pressing · 240g",
  massKg: 0.24,
  spinUpLerp: 0.048,
  coastDownLerp: 0.015,
  skipImpulseScale: 0.82,
  wobbleScale: 0.65,
  wobbleHz: 0.48,
  fluidSlosh: 1.0,
  shaderMaterialId: 2,
  pbr: {
    metalness: 0.0,
    roughness: 0.10,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.49,
    anisotropy: 0.45,
    iridescence: 0.16,
    dispersion: 0.22,
    translucency: 0.72,
    subsurfaceDepth: 0.032,
    grooveDepth: 0.42,
  },
};

const BRUSHED_DUBPLATE: PhysicalDiscProfile = {
  materialClass: "dubplate",
  materialTag: "Brushed Acetate Dubplate · 350g",
  massKg: 0.35,
  spinUpLerp: 0.042,
  coastDownLerp: 0.013,
  skipImpulseScale: 0.72,
  wobbleScale: 0.25,
  wobbleHz: 0.44,
  fluidSlosh: 0,
  shaderMaterialId: 3,
  pbr: {
    metalness: 0.96,
    roughness: 0.24,
    clearcoat: 0.32,
    clearcoatRoughness: 0.16,
    ior: 1.85,
    anisotropy: 0.96,
    iridescence: 0.10,
    dispersion: 0.03,
    translucency: 0.0,
    subsurfaceDepth: 0.0,
    grooveDepth: 0.76,
  },
};

const STONEWARE_CERAMIC: PhysicalDiscProfile = {
  materialClass: "ceramic",
  materialTag: "Matte Stoneware Ceramic · 800g",
  massKg: 0.80,
  spinUpLerp: 0.028,
  coastDownLerp: 0.010,
  skipImpulseScale: 0.50,
  wobbleScale: 0.42,
  wobbleHz: 0.38,
  fluidSlosh: 0,
  shaderMaterialId: 4,
  pbr: {
    metalness: 0.0,
    roughness: 0.84,
    clearcoat: 0.14,
    clearcoatRoughness: 0.34,
    ior: 1.52,
    anisotropy: 0.18,
    iridescence: 0.0,
    dispersion: 0.0,
    translucency: 0.0,
    subsurfaceDepth: 0.0,
    grooveDepth: 0.62,
  },
};

const FROSTED_GLASS: PhysicalDiscProfile = {
  materialClass: "frosted",
  materialTag: "Frosted Optical Glass · 420g",
  massKg: 0.42,
  spinUpLerp: 0.038,
  coastDownLerp: 0.012,
  skipImpulseScale: 0.68,
  wobbleScale: 0.22,
  wobbleHz: 0.46,
  fluidSlosh: 0,
  shaderMaterialId: 5,
  pbr: {
    metalness: 0.0,
    roughness: 0.28,
    clearcoat: 0.94,
    clearcoatRoughness: 0.12,
    ior: 1.52,
    anisotropy: 0.28,
    iridescence: 0.22,
    dispersion: 0.65,
    translucency: 0.82,
    subsurfaceDepth: 0.028,
    grooveDepth: 0.36,
  },
};

const HOLOGRAPHIC_CDR: PhysicalDiscProfile = {
  materialClass: "cdr",
  materialTag: "Optical CD-R Diffraction · 16g",
  massKg: 0.016,
  spinUpLerp: 0.145,
  coastDownLerp: 0.055,
  skipImpulseScale: 1.55,
  wobbleScale: 0.35,
  wobbleHz: 0.82,
  fluidSlosh: 0,
  shaderMaterialId: 6,
  pbr: {
    metalness: 0.92,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.58,
    anisotropy: 0.95,
    iridescence: 1.0,
    dispersion: 0.88,
    translucency: 0.08,
    subsurfaceDepth: 0.0,
    grooveDepth: 0.25,
  },
};

const KINTSUGI_MARBLE: PhysicalDiscProfile = {
  materialClass: "kintsugi",
  materialTag: "Kintsugi 24k Gold Marble · 980g",
  massKg: 0.98,
  spinUpLerp: 0.022,
  coastDownLerp: 0.008,
  skipImpulseScale: 0.42,
  wobbleScale: 0.16,
  wobbleHz: 0.32,
  fluidSlosh: 0,
  shaderMaterialId: 7,
  pbr: {
    metalness: 0.42,
    roughness: 0.36,
    clearcoat: 0.96,
    clearcoatRoughness: 0.07,
    ior: 1.65,
    anisotropy: 0.48,
    iridescence: 0.08,
    dispersion: 0.04,
    translucency: 0.12,
    subsurfaceDepth: 0.038,
    grooveDepth: 0.56,
  },
};

const DICHROIC_CRYSTAL: PhysicalDiscProfile = {
  materialClass: "dichroic",
  materialTag: "Dichroic Prism Crystal · 440g",
  massKg: 0.44,
  spinUpLerp: 0.036,
  coastDownLerp: 0.011,
  skipImpulseScale: 0.64,
  wobbleScale: 0.20,
  wobbleHz: 0.45,
  fluidSlosh: 0,
  shaderMaterialId: 8,
  pbr: {
    metalness: 0.24,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    ior: 1.68,
    anisotropy: 0.62,
    iridescence: 1.0,
    dispersion: 0.94,
    translucency: 0.78,
    subsurfaceDepth: 0.035,
    grooveDepth: 0.44,
  },
};

export function getPhysicalDiscProfile(recipe: VinylPressingRecipe): PhysicalDiscProfile {
  switch (recipe) {
    case "marble-blend":
      return MARBLE_STONE;
    case "liquid-filled":
      return LIQUID_FILLED;
    case "brushed-dubplate":
      return BRUSHED_DUBPLATE;
    case "stoneware-ceramic":
      return STONEWARE_CERAMIC;
    case "frosted-glass":
    case "clear-tint":
      return FROSTED_GLASS;
    case "holographic-cdr":
      return HOLOGRAPHIC_CDR;
    case "kintsugi-marble":
      return KINTSUGI_MARBLE;
    case "dichroic-crystal":
      return DICHROIC_CRYSTAL;
    case "smoke-clear":
    case "color-in-color":
      return {
        ...REFERENCE_VINYL,
        materialTag: "Translucent 180g Wax",
        pbr: {
          ...REFERENCE_VINYL.pbr,
          translucency: 0.48,
          roughness: 0.20,
          dispersion: 0.16,
        },
      };
    case "galaxy":
      return {
        ...REFERENCE_VINYL,
        materialTag: "Metallic Flake 180g Wax",
        pbr: {
          ...REFERENCE_VINYL.pbr,
          iridescence: 0.34,
          roughness: 0.22,
        },
      };
    default:
      return REFERENCE_VINYL;
  }
}
