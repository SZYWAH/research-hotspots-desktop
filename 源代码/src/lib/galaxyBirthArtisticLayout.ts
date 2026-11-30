import type { App17GalaxyPayload } from "../types.ts";
import type {
  GalaxyBirthHotspotEntity,
  GalaxyBirthPaperEntity,
  GalaxyBirthPosition,
  GalaxyBirthVisualStateV1,
} from "./galaxyBirthVisualState.ts";

export const GALAXY_BIRTH_ARTISTIC_LAYOUT_VERSION = "sidera-galaxy-birth-artistic-layout-v1";
export type GalaxyBirthArtLayoutMode = "semantic" | "artistic-spiral" | "artistic-morphology" | "artistic-galaxy";

export type GalaxyBirthMorphology = "spiral" | "barred" | "elliptical" | "sparse";

/** Shared optical/point description. Centers and radii are raw V20 units. */
export type GalaxyBirthMorphologyDescriptor = {
  hotspotId: string;
  morphology: GalaxyBirthMorphology;
  isPrimary: boolean;
  center: GalaxyBirthPosition;
  radius: number;
  paperCount: number;
  /** Orthonormal local disc/ellipsoid axes; do not apply the Canvas scale. */
  basisX: GalaxyBirthPosition;
  basisY: GalaxyBirthPosition;
  normal: GalaxyBirthPosition;
  axisRatio: number;
  armCount: 2;
  armPitch: number;
  armPhase: number;
  barStrength: number;
  coreRadiusFraction: number;
  discThicknessFraction: number;
};

export type GalaxyBirthArtisticHotspotLayout = {
  hotspotId: string;
  center: GalaxyBirthPosition;
  paperCount: number;
  radius: number;
  requestedRadius: number;
  nearestDistinctCenterDistance: number | null;
  coincidentCenterCount: number;
  inclination: number;
  ascendingNode: number;
  armPhase: number;
};

export type GalaxyBirthArtisticLayoutV1 = {
  version: typeof GALAXY_BIRTH_ARTISTIC_LAYOUT_VERSION;
  mode: "artistic-spiral";
  coordinateSpace: "raw-v20-units-presentation-only";
  hotspots: ReadonlyMap<string, GalaxyBirthArtisticHotspotLayout>;
  primaryHotspotId: string | null;
  morphologyDescriptors: ReadonlyMap<string, GalaxyBirthMorphologyDescriptor>;
  /** This fingerprint describes inputs, not the original database snapshot hash. */
  sourceFingerprint: string;
  diagnostics: {
    hotspotCount: number;
    constrainedHotspotCount: number;
    coincidentHotspotCount: number;
    radiusMin: number;
    radiusMax: number;
    identityReplacementCount: 0;
  };
};

function hash(value: string, salt = 0) {
  let result = (2166136261 ^ salt) >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619) >>> 0;
  }
  return result;
}

function unit(value: string, salt: number) {
  return (hash(value, salt) + 0.5) / 0x100000000;
}

/**
 * Morphology-only avalanche. Raw FNV's high bits remain correlated for adjacent
 * decimal IDs; final mixing makes classification and spatial channels independent
 * of that input pattern. Keep legacy unit() untouched for phase-5 A/B endpoints.
 */
function morphologyUnit(value: string, salt: number) {
  let mixed = hash(value, salt);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35);
  mixed = (mixed ^ (mixed >>> 16)) >>> 0;
  return (mixed + 0.5) / 0x100000000;
}

function clone(position: GalaxyBirthPosition): GalaxyBirthPosition {
  return { x: position.x, y: position.y, z: position.z };
}

function finite(position: GalaxyBirthPosition | undefined): position is GalaxyBirthPosition {
  return Boolean(position && Number.isFinite(position.x) && Number.isFinite(position.y) && Number.isFinite(position.z));
}

function median(values: number[], fallback: number) {
  if (!values.length) return fallback;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
}

function dot(a: GalaxyBirthPosition, b: GalaxyBirthPosition) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function normalize(position: GalaxyBirthPosition): GalaxyBirthPosition {
  const length = Math.hypot(position.x, position.y, position.z);
  return { x: position.x / length, y: position.y / length, z: position.z / length };
}

function morphologyDescriptor(
  hotspot: GalaxyBirthArtisticHotspotLayout,
  isPrimary: boolean,
): GalaxyBirthMorphologyDescriptor {
  const choice = morphologyUnit(hotspot.hotspotId, 0x632be59b);
  const morphology: GalaxyBirthMorphology = isPrimary ? "spiral"
    : hotspot.paperCount < 64 ? "sparse"
      : choice < 0.46 ? "spiral" : choice < 0.75 ? "barred" : "elliptical";
  const ascendingNode = morphologyUnit(hotspot.hotspotId, 0x9e3779b9) * Math.PI * 2;
  const inclination = (morphologyUnit(hotspot.hotspotId, 0x85ebca6b) - 0.5) * 1.04;
  const nodeCos = Math.cos(ascendingNode);
  const nodeSin = Math.sin(ascendingNode);
  const tiltCos = Math.cos(inclination);
  const tiltSin = Math.sin(inclination);
  return {
    hotspotId: hotspot.hotspotId, morphology, isPrimary,
    center: clone(hotspot.center), radius: hotspot.radius, paperCount: hotspot.paperCount,
    basisX: { x: nodeCos, y: nodeSin, z: 0 },
    basisY: { x: -nodeSin * tiltCos, y: nodeCos * tiltCos, z: tiltSin },
    normal: { x: nodeSin * tiltSin, y: -nodeCos * tiltSin, z: tiltCos },
    axisRatio: morphology === "elliptical" ? 0.65 + morphologyUnit(hotspot.hotspotId, 0x534f27b1) * 0.23
      : morphology === "sparse" ? 0.8 + morphologyUnit(hotspot.hotspotId, 0x534f27b1) * 0.2 : 1,
    armCount: 2,
    armPitch: 2.05 + morphologyUnit(hotspot.hotspotId, 0x85157af5) * 0.55,
    armPhase: morphologyUnit(hotspot.hotspotId, 0xc2b2ae35) * Math.PI * 2,
    barStrength: morphology === "barred" ? 0.42 : 0,
    coreRadiusFraction: morphology === "elliptical" ? 0.25 : 0.16,
    discThicknessFraction: morphology === "elliptical" ? 0.38
      : morphology === "sparse" ? 0.2 : 0.07,
  };
}

function fromMorphologyLocal(
  descriptor: GalaxyBirthMorphologyDescriptor,
  x: number,
  y: number,
  z: number,
): GalaxyBirthPosition {
  return {
    x: descriptor.center.x + descriptor.basisX.x * x + descriptor.basisY.x * y + descriptor.normal.x * z,
    y: descriptor.center.y + descriptor.basisX.y * x + descriptor.basisY.y * y + descriptor.normal.y * z,
    z: descriptor.center.z + descriptor.basisX.z * x + descriptor.basisY.z * y + descriptor.normal.z * z,
  };
}

/** Static Gate A positions; ID-driven only, no arrays, sample sizes or clocks. */
export function morphologyPaperPosition(
  descriptor: GalaxyBirthMorphologyDescriptor,
  paperId: string,
): GalaxyBirthPosition {
  const seed = `${descriptor.hotspotId}:${paperId}`;
  const component = morphologyUnit(seed, 0x243f6a88);
  const radiusSeed = morphologyUnit(seed, 0x85a308d3);
  const azimuthSeed = morphologyUnit(seed, 0x13198a2e);
  const normalSeed = morphologyUnit(seed, 0x03707344) * 2 - 1;
  const triangular = morphologyUnit(seed, 0xa4093822) + morphologyUnit(seed, 0x299f31d0) - 1;
  const r = descriptor.radius;
  let x: number;
  let y: number;
  let z: number;
  if (descriptor.morphology === "elliptical" || descriptor.morphology === "sparse") {
    const radius = r * Math.pow(radiusSeed, descriptor.morphology === "elliptical" ? 0.53 : 1 / 3);
    const polar = Math.sqrt(Math.max(0, 1 - normalSeed * normalSeed));
    const azimuth = azimuthSeed * Math.PI * 2;
    x = radius * polar * Math.cos(azimuth);
    y = radius * polar * Math.sin(azimuth) * descriptor.axisRatio;
    z = radius * normalSeed * descriptor.discThicknessFraction;
  } else if (component < 0.12) {
    // Core choice has no relation to representative status or research rank.
    const radius = r * descriptor.coreRadiusFraction * Math.cbrt(radiusSeed);
    const azimuth = azimuthSeed * Math.PI * 2;
    const polar = Math.sqrt(Math.max(0, 1 - normalSeed * normalSeed));
    x = radius * polar * Math.cos(azimuth);
    y = radius * polar * Math.sin(azimuth);
    z = radius * normalSeed * 0.48;
  } else if (descriptor.morphology === "barred" && component < 0.32) {
    const along = r * descriptor.barStrength * (radiusSeed * 2 - 1);
    const across = r * 0.085 * triangular;
    const cosine = Math.cos(descriptor.armPhase);
    const sine = Math.sin(descriptor.armPhase);
    x = along * cosine - across * sine;
    y = along * sine + across * cosine;
    z = r * 0.055 * normalSeed;
  } else {
    // A broad underlying disc fills the space between arms. It is not an
    // additional entity layer: every dot is still one actual paper identity.
    const disc = descriptor.morphology === "barred" ? component >= 0.76 : component >= 0.71;
    const inner = disc ? 0.08 : descriptor.morphology === "barred" ? descriptor.barStrength : 0.15;
    const radiusFraction = inner + (1 - inner) * Math.sqrt(radiusSeed);
    const arm = azimuthSeed < 0.5 ? 0 : 1;
    const azimuth = disc ? azimuthSeed * Math.PI * 2
      : descriptor.armPhase + arm * Math.PI
        + descriptor.armPitch * Math.log(radiusFraction / inner)
        + triangular * (0.22 + radiusFraction * 0.19);
    x = r * radiusFraction * Math.cos(azimuth);
    y = r * radiusFraction * Math.sin(azimuth);
    z = r * descriptor.discThicknessFraction * normalSeed * (0.55 + 0.45 * (1 - radiusFraction));
  }
  // Keep the neighbor-constrained support strictly inside the existing radius.
  const length = Math.hypot(x, y, z);
  const scale = length > r && length > 0 ? r / length : 1;
  return fromMorphologyLocal(descriptor, x * scale, y * scale, z * scale);
}

/**
 * Future dynamic gates may evaluate self rotation without accumulating drift.
 * Gate A calls only t=0; this helper has no clock, side effects, or RAF owner.
 */
export function evaluateGalaxyBirthMorphologyRotation(
  descriptor: GalaxyBirthMorphologyDescriptor,
  basePosition: GalaxyBirthPosition,
  visualTimeSeconds = 0,
  radiansPerSecond = 0.018,
): GalaxyBirthPosition {
  if (!Number.isFinite(visualTimeSeconds) || !Number.isFinite(radiansPerSecond)
    || visualTimeSeconds === 0 || radiansPerSecond === 0) return clone(basePosition);
  const offset = {
    x: basePosition.x - descriptor.center.x,
    y: basePosition.y - descriptor.center.y,
    z: basePosition.z - descriptor.center.z,
  };
  const x = dot(offset, descriptor.basisX);
  const y = dot(offset, descriptor.basisY);
  const z = dot(offset, descriptor.normal);
  const angle = (visualTimeSeconds * radiansPerSecond) % (Math.PI * 2);
  return fromMorphologyLocal(descriptor,
    x * Math.cos(angle) - y * Math.sin(angle),
    x * Math.sin(angle) + y * Math.cos(angle), z);
}

/** Z-up target-to-camera orbit: (cos(el)*cos(az), cos(el)*sin(az), sin(el)). */
export function galaxyBirthMorphologyReadableView(descriptor: GalaxyBirthMorphologyDescriptor) {
  // 28 degrees off the disc normal retains depth while keeping the arms legible.
  const inclination = 28 * Math.PI / 180;
  const direction = normalize({
    x: descriptor.normal.x * Math.cos(inclination) + descriptor.basisY.x * Math.sin(inclination),
    y: descriptor.normal.y * Math.cos(inclination) + descriptor.basisY.y * Math.sin(inclination),
    z: descriptor.normal.z * Math.cos(inclination) + descriptor.basisY.z * Math.sin(inclination),
  });
  return {
    direction,
    azimuth: Math.atan2(direction.y, direction.x),
    elevation: Math.asin(Math.max(-1, Math.min(1, direction.z))),
  };
}

/**
 * Build once from the complete authoritative hotspot catalog for a checkpoint.
 * No paper sample/count/arrival order participates in these scales. Keep this
 * context during preview -> formal handoff, which must not rearrange papers.
 * Centers are copied exactly; this module never applies the Canvas .0047 scale.
 */
export function createGalaxyBirthArtisticLayout(
  sourceHotspots: readonly GalaxyBirthHotspotEntity[],
): GalaxyBirthArtisticLayoutV1 {
  const ordered = sourceHotspots.filter((item) => finite(item.targetPosition))
    .slice().sort((a, b) => a.hotspotId.localeCompare(b.hotspotId));
  const nearestById = new Map<string, number>();
  const coincidentById = new Map<string, number>();
  for (const item of ordered) {
    let nearest = Infinity;
    let coincident = 0;
    for (const other of ordered) {
      if (item.hotspotId === other.hotspotId) continue;
      const a = item.targetPosition!;
      const b = other.targetPosition!;
      const distance = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      if (distance === 0) coincident += 1;
      else nearest = Math.min(nearest, distance);
    }
    nearestById.set(item.hotspotId, nearest);
    coincidentById.set(item.hotspotId, coincident);
  }
  // Derive the unit from the real catalog, never from how many sampled papers
  // happened to arrive. The fallback only applies to single/coincident centers.
  const typicalSeparation = median(Array.from(nearestById.values()).filter(Number.isFinite), 18);
  const typicalCount = Math.max(1, median(ordered.map((item) => Math.max(0, item.paperCount)), 1));
  const hotspots = new Map<string, GalaxyBirthArtisticHotspotLayout>();
  let constrainedHotspotCount = 0;
  let coincidentHotspotCount = 0;
  const fingerprintParts: string[] = [];
  for (const item of ordered) {
    const paperCount = Math.max(0, item.paperCount);
    const requestedRadius = typicalSeparation * 0.39 * Math.max(0.42,
      Math.min(1.85, Math.pow(Math.max(1, paperCount) / typicalCount, 0.32)));
    const nearest = nearestById.get(item.hotspotId)!;
    const radius = Math.min(requestedRadius, nearest * 0.44);
    const coincidentCenterCount = coincidentById.get(item.hotspotId)!;
    if (radius < requestedRadius) constrainedHotspotCount += 1;
    if (coincidentCenterCount) coincidentHotspotCount += 1;
    const center = clone(item.targetPosition!);
    hotspots.set(item.hotspotId, {
      hotspotId: item.hotspotId, center, paperCount, radius, requestedRadius,
      nearestDistinctCenterDistance: Number.isFinite(nearest) ? nearest : null,
      coincidentCenterCount,
      inclination: (unit(item.hotspotId, 0x85ebca6b) - 0.5) * 1.04,
      ascendingNode: unit(item.hotspotId, 0x9e3779b9) * Math.PI * 2,
      armPhase: unit(item.hotspotId, 0xc2b2ae35) * Math.PI * 2,
    });
    fingerprintParts.push(`${item.hotspotId}:${paperCount}:${center.x},${center.y},${center.z}`);
  }
  const radii = Array.from(hotspots.values(), (item) => item.radius);
  const primary = Array.from(hotspots.values()).sort((a, b) =>
    b.paperCount - a.paperCount || a.hotspotId.localeCompare(b.hotspotId))[0];
  const primaryHotspotId = primary?.hotspotId ?? null;
  const morphologyDescriptors = new Map(Array.from(hotspots.values(), (hotspot) => [
    hotspot.hotspotId, morphologyDescriptor(hotspot, hotspot.hotspotId === primaryHotspotId),
  ]));
  return {
    version: GALAXY_BIRTH_ARTISTIC_LAYOUT_VERSION, mode: "artistic-spiral",
    coordinateSpace: "raw-v20-units-presentation-only", hotspots, primaryHotspotId, morphologyDescriptors,
    sourceFingerprint: hash(fingerprintParts.join(";")).toString(16).padStart(8, "0"),
    diagnostics: {
      hotspotCount: hotspots.size, constrainedHotspotCount, coincidentHotspotCount,
      radiusMin: radii.length ? Math.min(...radii) : 0,
      radiusMax: radii.length ? Math.max(...radii) : 0,
      identityReplacementCount: 0,
    },
  };
}

export function mapGalaxyBirthArtisticPaperPosition(
  layout: GalaxyBirthArtisticLayoutV1,
  paper: Pick<GalaxyBirthPaperEntity, "paperId" | "hotspotId" | "targetPosition">,
  mode: GalaxyBirthArtLayoutMode = "artistic-spiral",
): GalaxyBirthPosition | undefined {
  if (mode === "artistic-galaxy") throw new TypeError("artistic-galaxy requires a frozen macro layout context");
  const raw = paper.targetPosition;
  if (!raw) return undefined; // Never synthesize targets before authority exists.
  if (mode === "semantic" || !finite(raw)) return clone(raw);
  const hotspot = paper.hotspotId ? layout.hotspots.get(paper.hotspotId) : undefined;
  if (!hotspot) return clone(raw);
  if (mode === "artistic-morphology") {
    const descriptor = layout.morphologyDescriptors.get(hotspot.hotspotId);
    return descriptor ? morphologyPaperPosition(descriptor, paper.paperId) : clone(raw);
  }
  const seed = `${hotspot.hotspotId}:${paper.paperId}`;
  const radialSeed = unit(seed, 0x27d4eb2f);
  const arm = unit(seed, 0x165667b1) < 0.5 ? 0 : 1;
  // A small core is a presentation distribution, not a paper importance rank.
  const core = radialSeed < 0.07;
  const radiusFraction = core
    ? Math.sqrt(radialSeed / 0.07) * 0.115
    : 0.13 + Math.sqrt((radialSeed - 0.07) / 0.93) * 0.87;
  const scatter = (unit(seed, 0xd3a2646c) + unit(seed, 0xfd7046c5) - 1);
  const theta = core
    ? unit(seed, 0xb55a4f09) * Math.PI * 2
    : hotspot.armPhase + arm * Math.PI + 4.15 * Math.log(0.15 + radiusFraction)
      + scatter * (0.13 + radiusFraction * 0.08);
  const radius = hotspot.radius * radiusFraction;
  const discX = radius * Math.cos(theta);
  const discY = radius * Math.sin(theta);
  const discZ = hotspot.radius * (unit(seed, 0x94d049bb) + unit(seed, 0x369dea0f) - 1)
    * (core ? 0.045 : 0.022);
  const tiltedY = discY * Math.cos(hotspot.inclination) - discZ * Math.sin(hotspot.inclination);
  const tiltedZ = discY * Math.sin(hotspot.inclination) + discZ * Math.cos(hotspot.inclination);
  const cosine = Math.cos(hotspot.ascendingNode);
  const sine = Math.sin(hotspot.ascendingNode);
  return {
    x: hotspot.center.x + discX * cosine - tiltedY * sine,
    y: hotspot.center.y + discX * sine + tiltedY * cosine,
    z: hotspot.center.z + tiltedZ,
  };
}

export function mapGalaxyBirthArtisticVisualState(
  state: GalaxyBirthVisualStateV1,
  mode: GalaxyBirthArtLayoutMode,
  layout = createGalaxyBirthArtisticLayout(state.hotspots),
): GalaxyBirthVisualStateV1 {
  if (mode === "semantic") return state;
  if (mode === "artistic-galaxy") throw new TypeError("artistic-galaxy requires mapGalaxyBirthMacroVisualState");
  return {
    ...state,
    papers: state.papers.map((paper) => ({
      ...paper, targetPosition: mapGalaxyBirthArtisticPaperPosition(layout, paper, mode),
    })),
    // Actual hotspot coordinates, metadata, assignment and lineage are unchanged.
    hotspots: state.hotspots,
  };
}

export function createGalaxyBirthArtisticLayoutFromPayload(payload: App17GalaxyPayload) {
  return createGalaxyBirthArtisticLayout(payload.hotspots.map((hotspot) => ({
    hotspotId: hotspot.id, label: hotspot.label, field: hotspot.field,
    paperCount: hotspot.paperCount, targetPosition: { x: hotspot.x, y: hotspot.y, z: hotspot.z },
  })));
}

export function mapGalaxyBirthArtisticPayload(
  payload: App17GalaxyPayload,
  mode: GalaxyBirthArtLayoutMode,
  layout = createGalaxyBirthArtisticLayoutFromPayload(payload),
): App17GalaxyPayload {
  if (mode === "semantic") return payload;
  if (mode === "artistic-galaxy") throw new TypeError("artistic-galaxy requires mapGalaxyBirthMacroPayload");
  const identities = new Map(payload.hotspots.map((hotspot) => [
    JSON.stringify([hotspot.field, hotspot.topicId]), hotspot.id,
  ]));
  return {
    ...payload,
    papers: payload.papers.map((paper) => ({
      ...paper,
      ...mapGalaxyBirthArtisticPaperPosition(layout, {
        paperId: paper.rawPaperId,
        hotspotId: identities.get(JSON.stringify([paper.field, paper.topicId])),
        targetPosition: paper,
      }, mode),
    })),
  };
}
