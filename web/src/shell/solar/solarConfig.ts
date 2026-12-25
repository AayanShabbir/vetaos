import type { SolarFocusTarget } from '../backdropArbiter';

export const SOLAR_TEXTURE_ANISOTROPY_CAP = 8;
export const SPHERE_SEGMENTS = {
  planet: [96, 64] as const,
  sun: [128, 64] as const,
} as const;
export const RING_RADIAL_SEGMENTS = 128;
export const RING_THETA_SEGMENTS = 64;
export const TONE_MAPPING_EXPOSURE = 1.08;
export const STAR_COUNT = 2400;
/** No sky picture behind any body: the dome stays black. */
export const SKY_EXPOSURE = 0;
export const SOLAR_MAX_BACKING_PIXELS = 5_600_000;
export const SOLAR_MSAA_MAX_BACKING_PIXELS = 4_000_000;
export const SOLAR_BLOOM_MAX_BACKING_PIXELS = 4_000_000;

export function computeSolarPixelRatio(width: number, height: number, devicePixelRatio: number): number {
  const clampedDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? Math.min(devicePixelRatio, 2) : 1;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return Math.max(1, clampedDpr);
  }
  const maxRatio = Math.sqrt(SOLAR_MAX_BACKING_PIXELS / (width * height));
  return Math.max(1, Math.min(clampedDpr, Math.floor(maxRatio * 1000) / 1000));
}

/**
 * Linear scale for the Sun close-up HDR bloom intermediate. Native at ordinary DPI and up to the
 * backing-pixel budget; on large Retina backing sizes the intermediate runs at quarter pixels
 * (half linear), while the canvas, final composite and bloom chain keep their full sizes.
 */
export function computeSunBloomScale(width: number, height: number, devicePixelRatio: number): number {
  const clampedDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? Math.min(devicePixelRatio, 2) : 1;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 1;
  const backingPixels = width * height * clampedDpr * clampedDpr;
  if (backingPixels <= SOLAR_BLOOM_MAX_BACKING_PIXELS) return 1;
  return 0.5;
}

export const SUN_TEXTURE_URL = '/assets/planets/4k_sun.webp';
export const SKY_DOME_TEXTURE_URL = '/assets/planets/4k_stars_milky_way.webp';
export const SUN_RADIUS = 3.2;
/** Corona, limb plasma and bloom around the Sun close-up. The flat skin has no glow. */
export const SUN_GLOW: boolean = false;

export interface PlanetSpec {
  id: Exclude<SolarFocusTarget, 'sun' | 'overview'> | 'uranus' | 'neptune';
  name: string;
  orbitRadius: number;
  radius: number;
  orbitSpeed: number;
  axialSpeed: number;
  tilt: number;
  initialAngle: number;
  textureUrl: string;
  normalTextureUrl?: string;
  nightTextureUrl?: string;
  cloudsTextureUrl?: string;
  specularTextureUrl?: string;
  ringTextureUrl?: string;
  cloudScale?: number;
  cloudSpeed?: number;
  atmoColor?: readonly [number, number, number];
  atmoScale?: number;
  atmoStrength?: number;
  focusOffset: readonly [number, number, number];
  lookOffset: readonly [number, number, number];
}

export const PLANET_SPECS: readonly PlanetSpec[] = [
  {
    id: 'mercury',
    name: 'Mercury',
    orbitRadius: 6.2,
    radius: 0.58,
    orbitSpeed: 0.036,
    axialSpeed: 0.06,
    tilt: 0.03,
    initialAngle: 0.85,
    textureUrl: '/assets/planets/4k_mercury.webp',
    normalTextureUrl: '/assets/planets/4k_mercury_normal.webp',
    focusOffset: [2.3, 0.9, 3.1],
    lookOffset: [-0.55, 0.05, 0],
  },
  {
    id: 'venus',
    name: 'Venus',
    orbitRadius: 8.8,
    radius: 0.92,
    orbitSpeed: 0.026,
    axialSpeed: -0.03,
    tilt: 3.1,
    initialAngle: 2.1,
    textureUrl: '/assets/planets/4k_venus_surface.webp',
    cloudsTextureUrl: '/assets/planets/4k_venus_atmosphere.webp',
    cloudScale: 1.016,
    cloudSpeed: -0.025,
    atmoColor: [1.0, 0.78, 0.38],
    atmoScale: 1.042,
    atmoStrength: 0.58,
    focusOffset: [3.3, 1.25, 4.3],
    lookOffset: [-0.8, 0.08, 0],
  },
  {
    id: 'earth',
    name: 'Earth',
    orbitRadius: 11.8,
    radius: 1.05,
    orbitSpeed: 0.02,
    axialSpeed: 0.08,
    tilt: 0.41,
    initialAngle: -0.55,
    textureUrl: '/assets/planets/4k_earth_day.webp',
    normalTextureUrl: '/assets/planets/4k_earth_normal.webp',
    nightTextureUrl: '/assets/planets/4k_earth_night.webp',
    cloudsTextureUrl: '/assets/planets/4k_earth_clouds.webp',
    specularTextureUrl: '/assets/planets/4k_earth_specular.webp',
    cloudScale: 1.014,
    cloudSpeed: -0.018,
    atmoColor: [0.36, 0.68, 1.0],
    atmoScale: 1.045,
    // No blue air around the Earth: Overview draws it with this value.
    atmoStrength: 0,
    focusOffset: [6.0, 1.2, 8.0],
    lookOffset: [-2.75, -2.8, 0],
  },
  {
    id: 'mars',
    name: 'Mars',
    orbitRadius: 14.8,
    radius: 0.74,
    orbitSpeed: 0.015,
    axialSpeed: 0.075,
    tilt: 0.44,
    initialAngle: 1.35,
    textureUrl: '/assets/planets/4k_mars.webp',
    normalTextureUrl: '/assets/planets/4k_mars_normal.webp',
    atmoColor: [0.96, 0.52, 0.32],
    atmoScale: 1.035,
    atmoStrength: 0.52,
    focusOffset: [2.7, 1.05, 3.6],
    lookOffset: [-0.65, 0.06, 0],
  },
  {
    id: 'jupiter',
    name: 'Jupiter',
    orbitRadius: 19.6,
    radius: 2.15,
    orbitSpeed: 0.009,
    axialSpeed: 0.05,
    tilt: 0.05,
    initialAngle: -2.15,
    textureUrl: '/assets/planets/4k_jupiter.webp',
    atmoColor: [0.96, 0.78, 0.52],
    atmoScale: 1.028,
    atmoStrength: 0.34,
    focusOffset: [7.2, 2.7, 9.4],
    lookOffset: [-1.8, 0.15, 0],
  },
  {
    id: 'saturn',
    name: 'Saturn',
    orbitRadius: 25.4,
    radius: 1.8,
    orbitSpeed: 0.0065,
    axialSpeed: 0.12,
    tilt: 0.47,
    initialAngle: 0.55,
    textureUrl: '/assets/planets/4k_saturn.webp',
    ringTextureUrl: '/assets/planets/4k_saturn_ring_alpha.webp',
    atmoColor: [0.98, 0.90, 0.74],
    atmoScale: 1.022,
    atmoStrength: 0.18,
    focusOffset: [7.4, 3.1, 9.8],
    lookOffset: [-1.85, 0.15, 0],
  },
  {
    id: 'uranus',
    name: 'Uranus',
    orbitRadius: 30.4,
    radius: 1.28,
    orbitSpeed: 0.0045,
    axialSpeed: 0.09,
    tilt: 1.7,
    initialAngle: 2.7,
    textureUrl: '/assets/planets/2k_uranus.jpg',
    atmoColor: [0.62, 0.9, 0.95],
    atmoScale: 1.03,
    atmoStrength: 0.32,
    focusOffset: [4.5, 1.7, 5.8],
    lookOffset: [-1.0, 0.1, 0],
  },
  {
    id: 'neptune',
    name: 'Neptune',
    orbitRadius: 34.8,
    radius: 1.24,
    orbitSpeed: 0.0035,
    axialSpeed: 0.095,
    tilt: 0.49,
    initialAngle: -1.35,
    textureUrl: '/assets/planets/2k_neptune.jpg',
    atmoColor: [0.38, 0.64, 1.0],
    atmoScale: 1.03,
    atmoStrength: 0.38,
    focusOffset: [4.4, 1.65, 5.6],
    lookOffset: [-1.0, 0.1, 0],
  },
] as const;

export const OVERVIEW_SUN_RADIUS = 4.5;

export interface OverviewPlanetOverride {
  orbitRadius: number;
  radius: number;
  initialAngle: number;
}

export const OVERVIEW_PLANET_OVERRIDES: Record<PlanetSpec['id'], OverviewPlanetOverride> = {
  mercury: { orbitRadius: 7.8, radius: 0.72, initialAngle: -0.22 },
  venus: { orbitRadius: 9.8, radius: 0.94, initialAngle: 2.34 },
  earth: { orbitRadius: 12.0, radius: 1.14, initialAngle: -0.74 },
  mars: { orbitRadius: 14.2, radius: 0.88, initialAngle: 1.06 },
  jupiter: { orbitRadius: 17.2, radius: 2.08, initialAngle: -2.52 },
  saturn: { orbitRadius: 20.0, radius: 1.74, initialAngle: 0.24 },
  uranus: { orbitRadius: 22.0, radius: 1.26, initialAngle: 2.86 },
  neptune: { orbitRadius: 23.8, radius: 1.22, initialAngle: -1.36 },
};

export interface OverviewPlanetStyle {
  rimColor: readonly [number, number, number];
  rimStrength: number;
  albedoBoost: number;
  nightLift: number;
}

export const OVERVIEW_PLANET_STYLES: Record<PlanetSpec['id'], OverviewPlanetStyle> = {
  mercury: { rimColor: [0.85, 0.87, 0.90], rimStrength: 0.08, albedoBoost: 1.38, nightLift: 0.42 },
  venus: { rimColor: [1.0, 0.84, 0.48], rimStrength: 0.46, albedoBoost: 1.12, nightLift: 0.58 },
  earth: { rimColor: [0.38, 0.70, 1.0], rimStrength: 0, albedoBoost: 1.16, nightLift: 0.55 },
  mars: { rimColor: [0.98, 0.62, 0.40], rimStrength: 0.42, albedoBoost: 1.24, nightLift: 0.52 },
  jupiter: { rimColor: [0.96, 0.82, 0.64], rimStrength: 0.30, albedoBoost: 1.08, nightLift: 0.50 },
  saturn: { rimColor: [0.98, 0.90, 0.72], rimStrength: 0.32, albedoBoost: 1.12, nightLift: 0.54 },
  uranus: { rimColor: [0.64, 0.92, 0.96], rimStrength: 0.42, albedoBoost: 1.12, nightLift: 0.56 },
  neptune: { rimColor: [0.46, 0.72, 1.0], rimStrength: 0.48, albedoBoost: 1.22, nightLift: 0.58 },
};

export const FALLBACK_STILLS: Record<SolarFocusTarget, string> = {
  earth: '/assets/planets/fallback-earth.webp',
  mars: '/assets/planets/fallback-mars.webp',
  jupiter: '/assets/planets/fallback-jupiter.webp',
  venus: '/assets/planets/fallback-venus.webp',
  saturn: '/assets/planets/fallback-saturn.webp',
  mercury: '/assets/planets/fallback-mercury.webp',
  sun: '/assets/planets/fallback-sun.webp',
  overview: '/assets/planets/fallback-overview.webp',
};

export const OVERVIEW_COMPACT_FALLBACK = '/assets/planets/fallback-overview-compact.webp';
export const OVERVIEW_COMPACT_MEDIA = '(max-width: 1200px), (max-height: 700px)';

/** Bounding sphere of every orbit plus its body: the overview must keep this inside the clear centre. */
export const OVERVIEW_BOUND_RADIUS = Math.max(
  ...PLANET_SPECS.map((p) => OVERVIEW_PLANET_OVERRIDES[p.id].orbitRadius + OVERVIEW_PLANET_OVERRIDES[p.id].radius),
);
const OVERVIEW_AZIMUTH = 0.36;
const OVERVIEW_ELEVATION = 0.55;

/** Width between the Life roster and inspector (same panel metrics as lifePlanetFrame in planetAnchor.ts). */
export function overviewClearWidth(width: number): number {
  const wide = width >= 1920;
  return width - 16 - (wide ? 400 : 340) - 16 - (88 + (wide ? 320 : 280) + 16);
}

/** Camera distance at which the bounding sphere's silhouette just fits the clear width (a conservative, direction-independent bound). */
export function overviewCameraDistance(width: number, height: number, fovDeg: number): number {
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 900;
  const safeFov = Number.isFinite(fovDeg) && fovDeg > 0 ? fovDeg : 42;
  const tanHalf = Math.tan((safeFov * Math.PI) / 360);
  const allowed = (tanHalf * Math.max(overviewClearWidth(width), 200)) / safeHeight;
  return OVERVIEW_BOUND_RADIUS * Math.sqrt(1 + 1 / (allowed * allowed));
}

/** Oblique, elevated view direction scaled to `length`; the Sun is at the origin. */
export function overviewCameraOffset(length: number): [number, number, number] {
  const c = Math.cos(OVERVIEW_ELEVATION);
  return [
    length * Math.sin(OVERVIEW_AZIMUTH) * c,
    length * Math.sin(OVERVIEW_ELEVATION),
    length * Math.cos(OVERVIEW_AZIMUTH) * c,
  ];
}

/**
 * Life hero composition: the Sun's limb crosses the right and bottom edges, the disk covers
 * ~43% of a 1440x900 frame, and the left 40% is left to the corona. Fractions of the frame.
 */
export const SUN_CLOSEUP_FRAME = {
  centreX: 1340 / 1440,
  centreY: 600 / 900,
  radius: 600 / 900,
} as const;

export interface SunCloseUpFrame {
  centreX: number;
  centreY: number;
  radius: number;
}

export function sunCloseUpFrame(width: number, height: number): SunCloseUpFrame {
  const w = Number.isFinite(width) && width > 0 ? width : 1440;
  const h = Number.isFinite(height) && height > 0 ? height : 900;
  return {
    centreX: w * SUN_CLOSEUP_FRAME.centreX,
    centreY: h * SUN_CLOSEUP_FRAME.centreY,
    radius: h * SUN_CLOSEUP_FRAME.radius,
  };
}

/** Camera distance whose perspective silhouette matches the composed disk radius. */
export function sunCloseUpDistance(height: number, fovDeg = 42): number {
  const h = Number.isFinite(height) && height > 0 ? height : 900;
  const fov = Number.isFinite(fovDeg) && fovDeg > 0 ? fovDeg : 42;
  const focal = h / 2 / Math.tan((fov * Math.PI) / 360);
  const radiusPx = h * SUN_CLOSEUP_FRAME.radius;
  return Math.sqrt(SUN_RADIUS * SUN_RADIUS + ((focal * SUN_RADIUS) / radiusPx) ** 2);
}

export interface SunCameraGoal {
  pos: [number, number, number];
  look: [number, number, number];
  viewOffset: [number, number];
}

/**
 * Close-up Sun camera. The lens shift (not an off-axis look-at) keeps the disk circular.
 * Drift is frozen when reducedMotion is true.
 */
export function sunCameraGoal(
  width: number,
  height: number,
  fovDeg: number,
  timeSec: number,
  reducedMotion: boolean,
): SunCameraGoal {
  const w = Number.isFinite(width) && width > 0 ? width : 1440;
  const h = Number.isFinite(height) && height > 0 ? height : 900;
  const frame = sunCloseUpFrame(w, h);
  const distance = sunCloseUpDistance(h, fovDeg);
  const drift = reducedMotion ? 0 : 1;
  const t = Number.isFinite(timeSec) ? timeSec : 0;
  return {
    pos: [
      Math.sin(t * 0.07) * 0.22 * drift,
      Math.sin(t * 0.053 + 1.2) * 0.14 * drift,
      distance + Math.sin(t * 0.031) * 0.1 * drift,
    ],
    look: [0, 0, 0],
    viewOffset: [w / 2 - frame.centreX, h / 2 - frame.centreY],
  };
}

export interface SolarThemeColors {
  bg: string;
  starfield: string;
  sunColor: string;
  sunGlow: string;
  ambientLight: string;
  sunLight: string;
  orbitRing: string;
  orbitRingActive: string;
  earthAtmosphere: string;
}

function readCssToken(name: string): string {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return '';
  }
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function readSolarThemeColors(): SolarThemeColors {
  return {
    bg: readCssToken('--solar-bg'),
    starfield: readCssToken('--solar-starfield'),
    sunColor: readCssToken('--solar-sun-color'),
    sunGlow: readCssToken('--solar-sun-glow'),
    ambientLight: readCssToken('--solar-ambient-light'),
    sunLight: readCssToken('--solar-sun-light'),
    orbitRing: readCssToken('--solar-orbit-ring'),
    orbitRingActive: readCssToken('--solar-orbit-ring-active'),
    earthAtmosphere: readCssToken('--solar-earth-atmosphere'),
  };
}
