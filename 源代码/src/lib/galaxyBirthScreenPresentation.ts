/** Screen-only tuning for the development Gate A sample, never a data layout. */
export const GALAXY_BIRTH_BACKGROUND_CORE_GAIN = 1.25;
export const GALAXY_BIRTH_SCREEN_DPR_CAP = 1.25;
export const GALAXY_BIRTH_SCREEN_MIN_CORE_PHYSICAL_PX = 1.5;
export const GALAXY_BIRTH_SCREEN_FAR_DIAMETER_CSS = 48;
export const GALAXY_BIRTH_SCREEN_NEAR_DIAMETER_CSS = 180;

/** Both profiles are presentation-only; callers opt into the newer static gate. */
export type GalaxyBirthScreenPresentationProfile = "refined" | "macro-crisp";

export type GalaxyBirthScreenPresentationInput = {
  paperId: string;
  /** P90 diameter projected around the actual hotspot center, in CSS pixels. */
  galaxyDiameterCss: number;
  /** The renderer's drawing-buffer pixel ratio, not a raw display preference. */
  dpr: number;
  secondary: boolean;
  /** Omission preserves the previous refined Gate A appearance. */
  profile?: GalaxyBirthScreenPresentationProfile;
};

export type GalaxyBirthScreenPresentation = {
  /** True light-core diameter; excludes the point sprite's transparent padding. */
  coreDiameterCss: number;
  coreRadiusCss: number;
  coreGain: number;
  haloGain: number;
  /** Final compact-halo amplitude, including haloGain. Do not multiply it twice. */
  haloStrength: number;
};

export type GalaxyBirthProjectedPoint = { x: number; y: number };

function stablePaperUnit(paperId: string): number {
  let hash = 2166136261 >>> 0;
  for (let index = 0; index < paperId.length; index += 1) {
    hash ^= paperId.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash / 0xffffffff;
}

/**
 * Core size depends on the parent galaxy's apparent extent, not its world-space
 * depth. Stable paper IDs preserve variation when samples arrive or reorder.
 * The smooth transition has zero slope at both thresholds, avoiding an LOD pop.
 */
export function resolveGalaxyBirthScreenPresentation(
  input: GalaxyBirthScreenPresentationInput,
): GalaxyBirthScreenPresentation {
  const diameter = Number.isFinite(input.galaxyDiameterCss)
    ? Math.max(0, input.galaxyDiameterCss) : 0;
  const progress = Math.max(0, Math.min(1,
    (diameter - GALAXY_BIRTH_SCREEN_FAR_DIAMETER_CSS)
      / (GALAXY_BIRTH_SCREEN_NEAR_DIAMETER_CSS - GALAXY_BIRTH_SCREEN_FAR_DIAMETER_CSS)));
  const nearMix = progress * progress * (3 - 2 * progress);
  const variation = stablePaperUnit(input.paperId);
  const macroCrisp = input.profile === "macro-crisp";
  const farCore = (macroCrisp ? 2.0 : 1.2) + variation * 0.4;
  const nearCore = 1.6 + variation * 0.6;
  const dpr = Number.isFinite(input.dpr) && input.dpr > 0
    ? Math.min(input.dpr, GALAXY_BIRTH_SCREEN_DPR_CAP) : 1;
  // In the refined profile at DPR=1 this floor overrides its nominal 1.2 CSS
  // px far-core minimum; both profiles retain the physical visibility floor.
  const coreDiameterCss = Math.max(
    farCore + (nearCore - farCore) * nearMix,
    GALAXY_BIRTH_SCREEN_MIN_CORE_PHYSICAL_PX / dpr,
  );
  const coreGain = input.secondary ? 0.60 : 1;
  const haloGain = input.secondary ? 0.20 : 1;
  return {
    coreDiameterCss,
    coreRadiusCss: coreDiameterCss * 0.5,
    coreGain,
    haloGain,
    haloStrength: (macroCrisp ? 0.040 * nearMix : 0.020 + 0.020 * nearMix) * haloGain,
  };
}

/**
 * Twice the nearest-rank P90 CSS radius around a supplied hotspot center.
 * Ignore invalid projections without recentering on the currently visible
 * sample. This is a presentation measurement and never changes input positions.
 * Zero denotes no usable extent; callers can retain their last valid measure.
 */
export function projectedGalaxyP90Diameter(
  points: readonly GalaxyBirthProjectedPoint[],
  center: GalaxyBirthProjectedPoint,
): number {
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) return 0;
  const radii: number[] = [];
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const radius = Math.hypot(point.x - center.x, point.y - center.y);
    if (Number.isFinite(radius)) radii.push(radius);
  }
  if (radii.length === 0) return 0;
  radii.sort((left, right) => left - right);
  return radii[Math.ceil(radii.length * 0.9) - 1] * 2;
}
