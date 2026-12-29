// src/lib/vinyl/shaders/pbrDisc.glsl.ts
// WebGL2 GLSL 300 es shaders for VinylDeck's physically based disc engine:
//   1. Fullscreen quad vertex shader
//   2. 128x128 ping-pong rotating shallow-water fluid simulation (for Liquid-Filled discs)
//   3. Cook-Torrance GGX PBR fragment shader supporting 7 distinct physical material crafts

export const FULLSCREEN_QUAD_VERT = `#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

// Ping-pong shallow-water PDE heightfield inside the vinyl annulus (0.33 < r < 0.96).
// R = height h, G = vertical velocity v
export const LIQUID_SIM_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPrevState;
uniform vec2 uTexelSize;
uniform float uTime;
uniform float uAngularVel;
uniform float uAngularAccel;
uniform float uSubBass;
uniform float uBeatOnset;
uniform float uSeed;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 centered = vUv * 2.0 - 1.0;
  float r = length(centered);

  // Outside the sealed liquid annulus -> zero height/velocity
  if (r < 0.31 || r > 0.96) {
    fragColor = vec4(0.5, 0.5, 0.0, 1.0);
    return;
  }

  vec4 cur = texture(uPrevState, vUv);
  float h = (cur.r - 0.5) * 2.0;
  float v = (cur.g - 0.5) * 2.0;

  // 4-neighbor Laplacian
  float hL = (texture(uPrevState, vUv - vec2(uTexelSize.x, 0.0)).r - 0.5) * 2.0;
  float hR = (texture(uPrevState, vUv + vec2(uTexelSize.x, 0.0)).r - 0.5) * 2.0;
  float hD = (texture(uPrevState, vUv - vec2(0.0, uTexelSize.y)).r - 0.5) * 2.0;
  float hU = (texture(uPrevState, vUv + vec2(0.0, uTexelSize.y)).r - 0.5) * 2.0;
  float lap = (hL + hR + hD + hU) * 0.25 - h;

  // Wave equation + centrifugal outward bias + tangential Euler slosh on spin-up/brake/skip
  float angle = atan(centered.y, centered.x);
  float centrifugal = clamp(uAngularVel * 2.4, 0.0, 0.4) * (r - 0.62) * 0.06;
  float slosh = clamp(uAngularAccel * 18.0, -0.35, 0.35) * sin(angle * 2.0 + uTime * 3.0) * 0.12;

  // Sub-bass beat ripples injected at radial harmonics
  float ripple = 0.0;
  if (uBeatOnset > 0.15 || uSubBass > 0.25) {
    float wave = sin(r * 24.0 - uTime * 9.0 + uSeed * 6.28) * cos(angle * 3.0 - uTime * 2.0);
    ripple = wave * (uBeatOnset * 0.14 + uSubBass * 0.045);
  }

  // Gentle organic meniscus motion even at steady RPM
  float ambientSlosh = sin(angle * 3.0 - uTime * 1.4 + uSeed * 12.0) * 0.008 * clamp(uAngularVel * 3.5, 0.0, 1.0);

  v += (lap * 1.45 + centrifugal + slosh + ripple + ambientSlosh);
  v *= 0.968;
  h += v * 0.36;
  h *= 0.988;

  // Soft boundary reflection near inner label ring and outer sealed lip
  float edgeMask = smoothstep(0.31, 0.37, r) * (1.0 - smoothstep(0.90, 0.96, r));
  h *= edgeMask;

  fragColor = vec4(
    clamp(h * 0.5 + 0.5, 0.0, 1.0),
    clamp(v * 0.5 + 0.5, 0.0, 1.0),
    0.0,
    1.0
  );
}
`;

export const PBR_DISC_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uWaxMap;
uniform sampler2D uArtwork;
uniform sampler2D uLiquidMap;

uniform float uTime;
uniform float uRotation;      // degrees
uniform float uVelocity;      // deg/ms
uniform vec2 uMouse;          // 0..1 normalized pointer
uniform float uSeed;
uniform int uMaterialClass;   // 0=vinyl, 1=marble, 2=liquid, 3=dubplate, 4=ceramic, 5=frosted, 6=cdr
uniform int uHasArtwork;
uniform int uIsDarkTheme;

uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uAccent;
uniform vec3 uDeep;
uniform vec3 uHighlight;

uniform float uMetalness;
uniform float uRoughness;
uniform float uClearcoat;
uniform float uClearcoatRoughness;
uniform float uIor;
uniform float uAnisotropy;
uniform float uIridescence;
uniform float uDispersion;
uniform float uTranslucency;
uniform float uSubsurfaceDepth;
uniform float uGrooveDepth;

uniform float uSubBass;
uniform float uVocals;
uniform float uAir;
uniform float uBeatOnset;

const float PI = 3.14159265359;

// ── Procedural noise & Worley helpers ─────────────────────────
float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

float ridgedFbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
    v += a * (n * n);
    p = rot * p * 2.15 + vec2(11.3, 27.9);
    a *= 0.48;
  }
  return v;
}

float worley(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float md = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o - f;
      md = min(md, dot(r, r));
    }
  }
  return sqrt(md);
}

// Alan Zucconi 6-band spectral approximation for physical CD-R diffraction
vec3 spectralZucconi(float x) {
  const vec3 c1 = vec3(3.54585104, 2.93225262, 2.41593945);
  const vec3 x1 = vec3(0.69549072, 0.49228336, 0.27699880);
  const vec3 y1 = vec3(0.02312639, 0.15225084, 0.52607955);
  const vec3 c2 = vec3(3.90307140, 3.21182957, 3.96587128);
  const vec3 x2 = vec3(0.11748627, 0.86755042, 0.66077860);
  const vec3 y2 = vec3(0.84897130, 0.88445281, 0.73949448);
  vec3 a = c1 * (x - x1);
  vec3 b = c2 * (x - x2);
  return clamp(vec3(1.0) - a * a - y1, 0.0, 1.0) + clamp(vec3(1.0) - b * b - y2, 0.0, 1.0);
}

// ── Cook-Torrance GGX & Anisotropic BRDF ──────────────────────
float D_GGX(float NoH, float roughness) {
  float a = max(0.03, roughness * roughness);
  float a2 = a * a;
  float denom = (NoH * NoH) * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 0.0001);
}

float D_GGX_Aniso(float NoH, float ToH, float BoH, float at, float ab) {
  float a2 = at * ab;
  vec3 d = vec3(ab * ToH, at * BoH, a2 * NoH);
  float d2 = dot(d, d);
  float b2 = a2 / max(d2, 0.0001);
  return a2 * b2 * b2 * (1.0 / PI);
}

float V_SmithGGX(float NoV, float NoL, float roughness) {
  float a = max(0.04, roughness * roughness);
  float GGXV = NoL * sqrt(NoV * NoV * (1.0 - a * a) + a * a);
  float GGXL = NoV * sqrt(NoL * NoL * (1.0 - a * a) + a * a);
  return 0.5 / max(GGXV + GGXL, 0.0001);
}

vec3 F_Schlick(float u, vec3 f0) {
  float f = pow(clamp(1.0 - u, 0.0, 1.0), 5.0);
  return f0 + (vec3(1.0) - f0) * f;
}

vec2 rotate2d(vec2 p, float rad) {
  float c = cos(rad);
  float s = sin(rad);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float aa = max(fwidth(r), 0.0025);
  float discMask = 1.0 - smoothstep(0.985 - aa, 0.995 + aa, r);
  if (discMask <= 0.001) discard;

  // Spindle hole cutout
  float spindleMask = smoothstep(0.030 - aa, 0.036 + aa, r);

  // Rotate coordinates with platter spin
  float rotRad = radians(uRotation);
  vec2 rotP = rotate2d(p, -rotRad);
  vec2 rotUv = rotP * 0.5 + 0.5;

  // View & studio lights (key light follows mouse gently, warm rim light opposite)
  vec3 V = normalize(vec3(-p * 0.24, 1.0));
  vec2 lightOffset = (uMouse - 0.5) * 1.4;
  vec3 L1 = normalize(vec3(lightOffset.x * 1.15 - 0.35, -lightOffset.y * 1.15 + 0.55, 1.35));
  vec3 L2 = normalize(vec3(0.65, -0.58, 0.95));
  vec3 L1Color = vec3(1.05, 1.02, 0.98) * (1.0 + uVocals * 0.04);
  vec3 L2Color = mix(uHighlight, vec3(0.75, 0.85, 1.0), 0.55) * (0.55 + uAir * 0.2);

  // Polar basis for concentric grooves & anisotropic bowtie
  vec2 radial2D = r > 0.0001 ? p / r : vec2(1.0, 0.0);
  vec3 T = normalize(vec3(-radial2D.y, radial2D.x, 0.0));
  vec3 B = normalize(vec3(radial2D.x, radial2D.y, 0.0));

  // Center label zone (r <= 0.318)
  float labelOuter = 0.318;
  float inLabel = 1.0 - smoothstep(labelOuter - aa * 1.5, labelOuter + aa * 1.5, r);

  // ── Base Material Evaluation ────────────────────────────────
  vec3 albedo = texture(uWaxMap, rotUv).rgb;
  float roughness = uRoughness;
  float metalness = uMetalness;
  float clearcoat = uClearcoat;
  float clearcoatRough = uClearcoatRoughness;
  float alpha = discMask * spindleMask;
  vec3 N = vec3(0.0, 0.0, 1.0);
  vec3 extraEmission = vec3(0.0);

  // Anti-aliased micro-grooves (faded via fwidth to eliminate Nyquist moire)
  float grooveBand = smoothstep(0.34, 0.38, r) * (1.0 - smoothstep(0.92, 0.96, r));
  float grooveFreq = 195.0;
  float fw = fwidth(r * grooveFreq);
  float grooveFade = 1.0 - smoothstep(0.35, 1.05, fw);
  float grooveWave = sin(r * grooveFreq * PI * 2.0 + sin(r * 19.0) * 1.4);
  // Track band gaps (3 quiet silent rings between tracks)
  float trackGap = smoothstep(0.004, 0.012, abs(r - 0.52))
                 * smoothstep(0.004, 0.012, abs(r - 0.71))
                 * smoothstep(0.004, 0.012, abs(r - 0.86));
  float grooveNormalStrength = grooveBand * grooveFade * uGrooveDepth * (0.35 + 0.65 * trackGap);
  N = normalize(N + B * (grooveWave * 0.14 * grooveNormalStrength));

  // Material 1: Veined Marble Stone (3-layer parallax + calcite specular vs matte matrix)
  if (uMaterialClass == 1) {
    vec2 stoneUv = rotP * 2.4 + vec2(uSeed * 9.7, uSeed * 4.3);
    vec2 pOff = V.xy * uSubsurfaceDepth;

    // 3 parallax depth layers for translucent stone veins
    vec2 q0 = vec2(fbm(stoneUv), fbm(stoneUv + vec2(5.2, 1.3)));
    float veinTop = smoothstep(0.58, 0.92, ridgedFbm(stoneUv + q0 * 1.9));
    float veinMid = smoothstep(0.62, 0.94, ridgedFbm((stoneUv - pOff * 1.2) * 1.15 + q0 * 1.6));
    float veinDeep = smoothstep(0.65, 0.95, ridgedFbm((stoneUv - pOff * 2.6) * 0.92 + q0 * 1.4));

    vec3 stoneMatrix = mix(uDeep * 0.65 + vec3(0.08), uPrimary * 0.82 + vec3(0.14), fbm(stoneUv * 1.4));
    vec3 calciteVein = mix(uHighlight, vec3(0.98, 0.96, 0.92), 0.55);
    vec3 goldFleck = mix(uAccent, vec3(0.92, 0.78, 0.52), 0.5);

    albedo = stoneMatrix;
    albedo = mix(albedo, mix(uSecondary, calciteVein, 0.45), veinDeep * 0.42);
    albedo = mix(albedo, calciteVein, veinMid * 0.58);
    albedo = mix(albedo, mix(calciteVein, goldFleck, 0.25), veinTop * 0.85);

    // Calcite veins are polished glossy; matrix is honed matte stone with micro-pitting
    roughness = mix(0.52, 0.09, clamp(veinTop * 0.9 + veinMid * 0.4, 0.0, 1.0));
    clearcoat = mix(0.28, 0.98, veinTop);
    float pit = (vnoise(rotP * 85.0) - 0.5) * 0.055 * (1.0 - veinTop);
    N = normalize(N + vec3(pit, -pit * 0.8, 0.0));
  }
  // Material 2: Liquid-Filled Pressing (live ping-pong shallow-water FBO + bubbles + meniscus)
  else if (uMaterialClass == 2) {
    vec2 eps = vec2(1.0 / 128.0, 0.0);
    float hC = texture(uLiquidMap, vUv).r;
    float hR = texture(uLiquidMap, vUv + eps.xy).r;
    float hU = texture(uLiquidMap, vUv + eps.yx).r;
    vec2 grad = vec2(hR - hC, hU - hC) * 9.5;

    // Refract internal liquid dye swirl through heightfield normal
    vec2 fluidUv = rotP * 2.1 + grad * 0.14 + vec2(uTime * 0.04, -uTime * 0.03);
    float swirl = fbm(fluidUv + vec2(fbm(fluidUv * 1.5), fbm(fluidUv * 1.5 + 3.1)));
    vec3 fluidBase = mix(uDeep * 0.7, uPrimary, smoothstep(0.22, 0.78, swirl));
    fluidBase = mix(fluidBase, uAccent, smoothstep(0.62, 0.92, swirl) * 0.75);
    fluidBase += uHighlight * clamp((hC - 0.5) * 1.4, 0.0, 0.45);

    // Meniscus rim glow near inner label and outer sealed edge
    float meniscus = smoothstep(0.32, 0.36, r) * (1.0 - smoothstep(0.36, 0.41, r))
                   + smoothstep(0.88, 0.94, r) * (1.0 - smoothstep(0.94, 0.98, r));
    fluidBase += mix(uHighlight, vec3(1.0), 0.5) * meniscus * 0.32;

    // 16 advected buoyant air bubbles orbiting inside the liquid chamber
    float bubbleSpec = 0.0;
    for (int i = 0; i < 16; i++) {
      float fi = float(i);
      float bAngle = hash21(vec2(fi, uSeed * 13.0)) * 6.28318 + uTime * (0.18 + 0.04 * mod(fi, 4.0));
      float bRad = 0.40 + hash21(vec2(fi + 7.0, uSeed * 5.0)) * 0.48;
      vec2 bPos = vec2(cos(bAngle), sin(bAngle)) * bRad;
      float bSize = 0.014 + hash21(vec2(fi + 19.0, 3.1)) * 0.022;
      float d = length(rotP - bPos);
      float ring = smoothstep(bSize, bSize * 0.65, d) * smoothstep(bSize * 0.25, bSize * 0.85, d);
      float glint = smoothstep(bSize * 0.55, 0.0, length(rotP - (bPos + vec2(-bSize * 0.28, bSize * 0.28))));
      bubbleSpec += ring * 0.35 + glint * 0.85;
    }

    albedo = fluidBase + vec3(bubbleSpec * 0.55);
    N = normalize(N + vec3(-grad.x, -grad.y, 0.0) * 0.48);
    roughness = 0.08;
    clearcoat = 1.0;
    alpha *= mix(0.86, 0.98, clamp(swirl * 0.7 + meniscus, 0.0, 1.0));
  }
  // Material 3: Brushed Acetate Dubplate (polar brushed high metalness)
  else if (uMaterialClass == 3) {
    float brush = vnoise(vec2(r * 160.0, sin(atan(rotP.y, rotP.x) * 3.0) * 2.0 + cos(atan(rotP.y, rotP.x) * 2.0) * 2.0));
    vec3 metalTint = mix(vec3(0.76, 0.77, 0.79), uHighlight, 0.22);
    albedo = metalTint * (0.86 + brush * 0.22);
    metalness = 0.96;
    roughness = 0.20 + brush * 0.14;
    N = normalize(N + B * ((brush - 0.5) * 0.09));
  }
  // Material 4: Artisan Stoneware Ceramic (hand-thrown wheel rings + kiln-fired glaze rim + iron flecks)
  else if (uMaterialClass == 4) {
    float clayNoise = fbm(rotP * 5.8 + uSeed * 7.0);
    float wheelRings = 0.5 + 0.5 * sin(r * 72.0 + clayNoise * 4.5);
    float fleckCell = worley(rotP * 28.0 + uSeed * 11.0);
    float ironFleck = 1.0 - smoothstep(0.04, 0.14, fleckCell);
    vec3 warmClay = mix(vec3(0.76, 0.68, 0.58), uPrimary * 0.65 + vec3(0.32, 0.27, 0.22), 0.55);
    vec3 glazeCol = mix(uSecondary * 0.65 + vec3(0.18, 0.22, 0.24), uAccent * 0.72 + vec3(0.16), 0.45);
    float glazeDrip = smoothstep(0.68, 0.88, r + (fbm(rotP * 4.5 + uSeed * 3.0) - 0.5) * 0.18);
    vec3 clayBase = mix(warmClay, warmClay * 0.86, wheelRings * 0.35 + clayNoise * 0.22);
    clayBase = mix(clayBase, glazeCol, glazeDrip * 0.78);
    vec3 ironColor = vec3(0.15, 0.10, 0.07);
    albedo = mix(clayBase, ironColor, ironFleck * (0.72 - glazeDrip * 0.45));
    roughness = mix(0.86, 0.16, glazeDrip);
    clearcoat = mix(0.08, 0.92, glazeDrip);
    float grain = (vnoise(rotP * 115.0) - 0.5) * 0.10 + (wheelRings - 0.5) * 0.06;
    N = normalize(N + vec3(grain, -grain * 0.8, 0.0) + B * ((wheelRings - 0.5) * 0.09));
  }
  // Material 5: Etched Frosted Optical Glass (crystal micro-facets + bright Beer-Lambert rim + prism halo)
  else if (uMaterialClass == 5) {
    float edgeThickness = pow(smoothstep(0.32, 0.98, r), 1.55);
    vec3 neutralGlass = mix(vec3(0.90, 0.89, 0.87), uHighlight, 0.45);
    vec3 glassTint = mix(neutralGlass, clamp(uPrimary * 0.82 + vec3(0.24), 0.22, 1.0), 0.68);
    vec3 beerLambert = mix(glassTint * 0.82, glassTint * 1.08, edgeThickness);
    float frost = fbm(rotP * 22.0 + uSeed * 5.0);
    float sparkle = pow(hash21(floor(rotP * 165.0)), 14.0);
    float dispAngle = atan(p.y, p.x) + uMouse.x * 2.8 + uTime * 0.15;
    vec3 chromaRim = vec3(
      0.5 + 0.5 * sin(dispAngle * 2.0),
      0.5 + 0.5 * sin(dispAngle * 2.0 + 2.09),
      0.5 + 0.5 * sin(dispAngle * 2.0 + 4.18)
    );
    albedo = mix(beerLambert, mix(vec3(0.96, 0.95, 0.94), uHighlight, 0.35), frost * 0.32 + edgeThickness * 0.22);
    extraEmission = chromaRim * (0.04 + edgeThickness * 0.14) * uDispersion + vec3(sparkle * 0.38);
    roughness = 0.22 + frost * 0.14;
    clearcoat = 0.96;
    float frostBump = (vnoise(rotP * 90.0) - 0.5) * 0.07;
    N = normalize(N + vec3(frostBump, -frostBump, 0.0));
    alpha *= mix(0.64, 0.96, edgeThickness * 0.78 + frost * 0.22);
  }
  // Material 6: Holographic CD-R Diffraction (physical grating d = 1600nm, m = 1..3)
  // Includes 5 rotational symmetry-breaking optical cues tied to rotRad / rotP so the
  // silver disc unmistakably spins at speed under fixed studio lighting.
  else if (uMaterialClass == 6) {
    float rotAngle = atan(rotP.y, rotP.x);

    // 1. Subtle mechanical eccentricity / runout wobble tied to uRotation
    vec2 eccOffset = rotate2d(vec2(0.0085, 0.0), rotRad);
    float rEcc = length(p - eccOffset);

    // 2. Disc tilt/dishing normal wobble (<1 deg) so rainbow bowtie rocks & shimmers as it spins
    vec2 tiltWobble = vec2(cos(rotRad), sin(rotRad)) * 0.055;
    vec3 B_rot = normalize(B + vec3(tiltWobble * (0.5 + 0.5 * sin(rotAngle * 2.0)), 0.0));
    float cosThetaL = dot(B_rot, L1);
    float cosThetaV = dot(B_rot, V);
    float dSin = abs(cosThetaL - cosThetaV);

    // 3. Rotating spiral micro-pitch & tangential polycarbonate streaks
    float spiralMicro = sin(rEcc * 190.0 + rotAngle * 3.0) * 0.5 + 0.5;
    float radialGrain = vnoise(vec2(rEcc * 42.0, sin(rotAngle * 3.0) * 2.2 + cos(rotAngle * 2.0) * 2.2 + uSeed * 7.0));
    float fineStreak = vnoise(vec2(rEcc * 120.0, sin(rotAngle * 7.0) * 3.0 + cos(rotAngle * 5.0) * 3.0));
    float pitchMod = 1600.0 * (1.0 + (radialGrain - 0.5) * 0.045 + sin(rotAngle * 3.0) * 0.025);

    vec3 diffColor = vec3(0.0);
    for (int m = 1; m <= 3; m++) {
      float lambda = (pitchMod * dSin) / float(m);
      float x = (lambda - 400.0) / 300.0;
      if (x > 0.0 && x < 1.0) {
        diffColor += spectralZucconi(x) * (1.0 / float(m));
      }
    }

    // 4. Concentric CD-R data-burn zones: clamp ring, recorded dye band, crisp burn-line, lead-out
    float clampRing = smoothstep(0.32, 0.335, r) * (1.0 - smoothstep(0.372, 0.388, r));
    float burnZone = smoothstep(0.39, 0.405, rEcc) * (1.0 - smoothstep(0.755, 0.772, rEcc));
    float burnLine = 1.0 - smoothstep(0.002, 0.009, abs(rEcc - 0.764));

    // 5. Rotating etched matrix serial micro-arc inside the inner clamp ring (high-contrast motion cue)
    float arcSector = smoothstep(-0.35, -0.25, sin(rotAngle)) * smoothstep(0.95, 0.85, sin(rotAngle));
    float serialTicks = step(0.42, fract(rotAngle * 22.0));
    float matrixArc = smoothstep(0.336, 0.342, r) * (1.0 - smoothstep(0.358, 0.364, r)) * arcSector * serialTicks;

    // Rotating subtle directional sheen streaks across the silver polycarbonate
    float sheenStreak = (0.90 + 0.14 * radialGrain + 0.06 * fineStreak) * (0.95 + 0.05 * spiralMicro);
    vec3 silverOuter = mix(vec3(0.78, 0.82, 0.88), uHighlight, 0.24);
    vec3 burnedDye = mix(vec3(0.64, 0.73, 0.80), uPrimary * 0.35 + vec3(0.55, 0.64, 0.70), 0.35);
    vec3 polyBase = mix(silverOuter, burnedDye, burnZone * 0.65) * sheenStreak;
    polyBase = mix(polyBase, vec3(0.92, 0.94, 0.97), clampRing * 0.45);
    polyBase = mix(polyBase, vec3(0.36, 0.40, 0.46), matrixArc * 0.72);
    polyBase += vec3(0.14) * burnLine;

    albedo = polyBase;
    float dataTrackMask = smoothstep(0.38, 0.42, rEcc);
    extraEmission = diffColor * (0.50 + uAir * 0.26) * dataTrackMask * (0.78 + 0.34 * radialGrain);
    metalness = mix(0.92, 0.84, matrixArc);
    roughness = mix(0.10, 0.22, fineStreak * 0.45 + clampRing * 0.35);
    clearcoat = 1.0;
    N = normalize(N + vec3(tiltWobble * 0.65, 0.0) + B * ((spiralMicro - 0.5) * 0.045));
  }
  // Material 7: Kintsugi 24k Gold-Vein Marble (honed dark stone + molten metallic gold fracture seams)
  else if (uMaterialClass == 7) {
    vec2 kUv = rotP * 2.8 + vec2(uSeed * 6.1, uSeed * 3.7);
    vec2 warp = vec2(fbm(kUv * 1.4), fbm(kUv * 1.4 + vec2(4.3, 2.1))) * 0.42;
    vec2 kp = kUv + warp;
    vec2 kn = floor(kp);
    vec2 kf = fract(kp);
    float d1 = 8.0;
    float d2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash22(kn + g);
        vec2 rv = g + o - kf;
        float d = dot(rv, rv);
        if (d < d1) { d2 = d1; d1 = d; }
        else if (d < d2) { d2 = d; }
      }
    }
    float edgeDist = sqrt(d2) - sqrt(d1);
    float goldSeam = 1.0 - smoothstep(0.018, 0.068, edgeDist);
    float goldCore = 1.0 - smoothstep(0.008, 0.032, edgeDist);

    float stoneTex = fbm(kUv * 2.2);
    vec3 stoneMat = mix(uDeep * 0.62 + vec3(0.05, 0.05, 0.06), uPrimary * 0.58 + vec3(0.08, 0.08, 0.09), stoneTex);
    vec3 gold24k = vec3(1.0, 0.80, 0.34);

    albedo = mix(stoneMat, gold24k, goldSeam);
    metalness = mix(0.04, 0.98, goldSeam);
    roughness = mix(0.52, 0.13, goldSeam);
    clearcoat = mix(0.32, 1.0, goldSeam);
    extraEmission = gold24k * goldCore * (0.14 + uVocals * 0.08);
    float seamBump = (goldSeam - 0.5) * 0.09;
    N = normalize(N + vec3(seamBump, -seamBump * 0.7, 0.0));
  }
  // Material 8: Dichroic Prism Crystal (thin-film angle-shifting interference glass)
  else if (uMaterialClass == 8) {
    float phase = atan(p.y, p.x) + r * 4.6 + dot(V, L1) * 3.0 + fbm(rotP * 2.6 + uSeed * 4.0) * 2.6 + uMouse.x * 2.6 - uMouse.y * 1.8;
    float film = 0.5 + 0.5 * sin(phase);
    vec3 filmColor = spectralZucconi(mix(0.06, 0.94, film));
    vec3 crystalBase = mix(uPrimary * 0.45 + vec3(0.18, 0.22, 0.28), filmColor, 0.72);
    float rim = pow(smoothstep(0.35, 0.98, r), 1.6);
    albedo = mix(crystalBase, vec3(0.96, 0.98, 1.0), rim * 0.24);
    extraEmission = filmColor * (0.30 + rim * 0.36 + uAir * 0.24);
    metalness = 0.28;
    roughness = 0.12;
    clearcoat = 1.0;
    alpha *= mix(0.76, 0.98, rim * 0.7 + 0.3);
  }

  // ── Lighting Integration (Cook-Torrance GGX + Anisotropic + Clearcoat) ──
  float f0Scalar = pow((uIor - 1.0) / (uIor + 1.0), 2.0);
  vec3 F0 = mix(vec3(f0Scalar), albedo, metalness);
  float NoV = max(dot(N, V), 0.001);

  vec3 Lo = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    vec3 L = i == 0 ? L1 : L2;
    vec3 Lc = i == 0 ? L1Color : L2Color;
    vec3 H = normalize(V + L);
    float NoL = max(dot(N, L), 0.0);
    float NoH = max(dot(N, H), 0.0);
    float VoH = max(dot(V, H), 0.0);

    // Blend isotropic GGX with polar anisotropic GGX for authentic vinyl/dubplate specular bowtie
    float at = mix(roughness * roughness, 0.065, uAnisotropy);
    float ab = mix(roughness * roughness, 0.42, uAnisotropy);
    float D = uAnisotropy > 0.2
      ? mix(D_GGX(NoH, roughness), D_GGX_Aniso(NoH, dot(T, H), dot(B, H), at, ab), uAnisotropy)
      : D_GGX(NoH, roughness);

    float Vis = V_SmithGGX(NoV, NoL, roughness);
    vec3 F = F_Schlick(VoH, F0);
    vec3 spec = D * Vis * F;

    vec3 kD = (vec3(1.0) - F) * (1.0 - metalness);
    // Rough-diffuse boost for ceramic / matte stone
    vec3 diff = kD * albedo / PI;

    // Clearcoat layer (PVC gloss / marble polish / liquid acrylic shell)
    float Dc = D_GGX(NoH, clearcoatRough);
    float Fc = F_Schlick(VoH, vec3(0.04)).r * clearcoat;
    float Vc = V_SmithGGX(NoV, NoL, clearcoatRough);
    vec3 coatSpec = vec3(Dc * Vc * Fc);

    Lo += ((diff + spec) * (1.0 - Fc * 0.5) + coatSpec) * Lc * NoL;
  }

  // Studio IBL ambient fill + Fresnel rim sheen
  float fresnelRim = pow(1.0 - NoV, 4.0);
  vec3 ambientIbl = albedo * (uIsDarkTheme == 1 ? vec3(0.28, 0.28, 0.30) : vec3(0.46, 0.46, 0.48));
  vec3 rimLight = mix(uHighlight, vec3(1.0), 0.5) * fresnelRim * (0.28 + clearcoat * 0.25);

  // Outer physical bevel edge shading
  float bevel = smoothstep(0.955, 0.992, r);
  vec3 discColor = ambientIbl + Lo + extraEmission + rimLight;
  discColor = mix(discColor, discColor * 0.55 + uHighlight * 0.22, bevel * 0.65);

  // ── Center Paper Label + Artwork ────────────────────────────
  if (inLabel > 0.001) {
    vec2 labelUv = (rotP / labelOuter) * 0.5 + 0.5;
    vec3 labelCol = uHasArtwork == 1
      ? texture(uArtwork, vec2(labelUv.x, 1.0 - labelUv.y)).rgb
      : mix(uPrimary, uSecondary, 0.35);
    // Subtle paper grain + embossed pressing ring on label
    float paper = (vnoise(rotP * 140.0) - 0.5) * 0.035;
    float embossRing = 1.0 - smoothstep(0.004, 0.012, abs(r - 0.145));
    labelCol = labelCol * (0.94 + paper) + vec3(embossRing * 0.06);
    // Soft shadow at label edge
    float labelEdgeAO = smoothstep(labelOuter, labelOuter - 0.02, r);
    labelCol *= mix(0.75, 1.0, labelEdgeAO);
    // Gentle matte paper lighting
    float labelLit = 0.72 + 0.34 * max(dot(vec3(0.0, 0.0, 1.0), L1), 0.0);
    labelCol *= labelLit;

    discColor = mix(discColor, labelCol, inLabel);
    alpha = mix(alpha, discMask * spindleMask, inLabel);
  }

  // Spindle hole metallic bevel ring
  float spindleBevel = smoothstep(0.032, 0.042, r) * (1.0 - smoothstep(0.042, 0.056, r));
  discColor += vec3(0.24) * spindleBevel;

  // ACES Filmic tone mapping for rich specular roll-off
  discColor = (discColor * (2.51 * discColor + 0.03)) / (discColor * (2.43 * discColor + 0.59) + 0.14);
  discColor = clamp(discColor, 0.0, 1.0);

  fragColor = vec4(discColor * alpha, alpha);
}
`;
