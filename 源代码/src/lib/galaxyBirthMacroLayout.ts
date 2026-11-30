import type { App17GalaxyPayload } from "../types.ts";
import {
  createGalaxyBirthArtisticLayout,
  morphologyPaperPosition,
  type GalaxyBirthMorphologyDescriptor,
} from "./galaxyBirthArtisticLayout.ts";
import type {
  GalaxyBirthHotspotEntity,
  GalaxyBirthPaperEntity,
  GalaxyBirthPosition,
  GalaxyBirthVisualStateV1,
} from "./galaxyBirthVisualState.ts";

export const GALAXY_BIRTH_MACRO_LAYOUT_VERSION = "sidera-galaxy-birth-macro-layout-v1";
export const GALAXY_BIRTH_MACRO_ORDER_VERSION = "fnv1a-avalanche-hotspot-id-v1";
export const GALAXY_BIRTH_MACRO_FINGERPRINT_PRECISION = 1e-9;
const ARM_COUNT = 4;
const INNER_RADIUS = 0.18;
const OUTER_RADIUS = 1;
const ARM_PITCH = 1.35;
const SEPARATION_FACTOR = 1.25;
// The existing local cloud quad reaches at most 1.063 times the disc radius.
const LOCAL_SUPPORT_FACTOR = 1.07;
const MACRO_ARM_HALF_WIDTH = 0.04;

export type GalaxyBirthMacroHotspotLayout = Readonly<{
  hotspotId: string;
  center: Readonly<GalaxyBirthPosition>;
  paperCount: number;
  radius: number;
  requestedRadius: number;
  supportRadius: number;
  armIndex: number;
  armSlot: number;
  normalizedRadius: number;
  normalizedTheta: number;
  orderHash: number;
}>;

export type GalaxyBirthMacroSourceHotspot = Readonly<{
  hotspotId: string;
  paperCount: number;
  sourcePosition: Readonly<GalaxyBirthPosition>;
}>;

export type GalaxyBirthMacroBounds = Readonly<{
  center: Readonly<GalaxyBirthPosition>;
  radius: number;
  min: Readonly<GalaxyBirthPosition>;
  max: Readonly<GalaxyBirthPosition>;
}>;

/** A complete, frozen snapshot catalog. All coordinates are before Canvas scale. */
export type GalaxyBirthMacroLayoutV1 = Readonly<{
  version: typeof GALAXY_BIRTH_MACRO_LAYOUT_VERSION;
  orderVersion: typeof GALAXY_BIRTH_MACRO_ORDER_VERSION;
  mode: "artistic-galaxy";
  coordinateSpace: "presentation-unscaled";
  nonSemantic: true;
  armCount: 4;
  armPhase: 0;
  innerRadiusFraction: 0.18;
  outerRadiusFraction: 1;
  armPitch: 1.35;
  globalScale: number;
  separationFactor: 1.25;
  localSupportFactor: 1.07;
  macroArmHalfWidthFraction: 0.04;
  hotspots: ReadonlyMap<string, GalaxyBirthMacroHotspotLayout>;
  sourceHotspots: ReadonlyMap<string, GalaxyBirthMacroSourceHotspot>;
  primaryHotspotId: string | null;
  morphologyDescriptors: ReadonlyMap<string, GalaxyBirthMorphologyDescriptor>;
  bounds: GalaxyBirthMacroBounds;
  /** Same catalog-input fingerprint as the old local layout; never a V20 hash. */
  sourceFingerprint: string;
  /** Derived presentation fingerprint at 1e-9 precision; never a source hash. */
  layoutFingerprint: string;
  diagnostics: Readonly<{
    hotspotCount: number;
    armCounts: readonly number[];
    pairCount: number;
    minimumSeparationRatio: number | null;
    radiusMin: number;
    radiusMax: number;
    identityReplacementCount: 0;
  }>;
}>;

function hash(value: string) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result = Math.imul(result ^ value.charCodeAt(index), 16777619) >>> 0;
  }
  return result >>> 0;
}

/** Explicit code-unit tie break, unaffected by browser locale. */
function compareId(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function galaxyBirthMacroHotspotOrderHash(hotspotId: string) {
  let value = hash(`${GALAXY_BIRTH_MACRO_ORDER_VERSION}:${hotspotId}`);
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}

function finite(position: GalaxyBirthPosition | undefined): position is GalaxyBirthPosition {
  return Boolean(position && Number.isFinite(position.x) && Number.isFinite(position.y) && Number.isFinite(position.z));
}

function frozenPosition(position: GalaxyBirthPosition) {
  return Object.freeze({ x: position.x, y: position.y, z: position.z });
}

/** Object.freeze(Map) still permits set/delete; hide the mutable map entirely. */
function immutableMap<K, V>(entries: Iterable<readonly [K, V]>): ReadonlyMap<K, V> {
  const contents = new Map(entries);
  const view: ReadonlyMap<K, V> = Object.freeze({
    get size() { return contents.size; },
    get: (key: K) => contents.get(key),
    has: (key: K) => contents.has(key),
    keys: () => contents.keys(),
    values: () => contents.values(),
    entries: () => contents.entries(),
    [Symbol.iterator]: () => contents[Symbol.iterator](),
    forEach(callback: (value: V, key: K, map: ReadonlyMap<K, V>) => void, thisArg?: unknown) {
      contents.forEach((value, key) => callback.call(thisArg, value, key, view));
    },
  });
  return view;
}

function freezeDescriptor(descriptor: GalaxyBirthMorphologyDescriptor): GalaxyBirthMorphologyDescriptor {
  return Object.freeze({
    ...descriptor,
    center: frozenPosition(descriptor.center),
    basisX: frozenPosition(descriptor.basisX),
    basisY: frozenPosition(descriptor.basisY),
    normal: frozenPosition(descriptor.normal),
  });
}

/** The same static logarithmic curve used by both centers and the macro light. */
export function galaxyBirthMacroCurvePosition(
  layout: Pick<GalaxyBirthMacroLayoutV1, "globalScale" | "innerRadiusFraction" | "armPitch">,
  armIndex: number,
  normalizedRadius: number,
): GalaxyBirthPosition {
  if (!Number.isInteger(armIndex) || armIndex < 0 || armIndex >= ARM_COUNT
    || !Number.isFinite(normalizedRadius) || normalizedRadius < INNER_RADIUS || normalizedRadius > OUTER_RADIUS) {
    throw new RangeError("Macro curve requires arm 0..3 and radius within [0.18, 1]");
  }
  const theta = armIndex * Math.PI / 2 + layout.armPitch * Math.log(normalizedRadius / layout.innerRadiusFraction);
  return {
    x: layout.globalScale * normalizedRadius * Math.cos(theta),
    y: layout.globalScale * normalizedRadius * Math.sin(theta),
    z: 0,
  };
}

/**
 * Static global-camera support: 129 vertices across each arm's 128 segments,
 * its full transverse strip, and eight corners enclosing each local support
 * sphere. Corners conservatively cover oblique camera projections. Canvas scales.
 */
export function galaxyBirthMacroFramingPositions(
  layout: GalaxyBirthMacroLayoutV1,
): readonly Readonly<GalaxyBirthPosition>[] {
  if (!layout.hotspots.size) return Object.freeze([]);
  const positions: Readonly<GalaxyBirthPosition>[] = [];
  const halfWidth = layout.globalScale * layout.macroArmHalfWidthFraction;
  const tangentLength = Math.sqrt(1 + layout.armPitch * layout.armPitch);
  for (let arm = 0; arm < layout.armCount; arm += 1) {
    for (let sample = 0; sample <= 128; sample += 1) {
      const normalizedRadius = layout.innerRadiusFraction
        + (layout.outerRadiusFraction - layout.innerRadiusFraction) * sample / 128;
      const center = galaxyBirthMacroCurvePosition(layout, arm, normalizedRadius);
      const theta = arm * Math.PI / 2 + layout.armPitch * Math.log(normalizedRadius / layout.innerRadiusFraction);
      const normalX = -(Math.sin(theta) + layout.armPitch * Math.cos(theta)) / tangentLength;
      const normalY = (Math.cos(theta) - layout.armPitch * Math.sin(theta)) / tangentLength;
      positions.push(frozenPosition(center),
        frozenPosition({ x: center.x + normalX * halfWidth, y: center.y + normalY * halfWidth, z: 0 }),
        frozenPosition({ x: center.x - normalX * halfWidth, y: center.y - normalY * halfWidth, z: 0 }));
    }
  }
  for (const hotspot of layout.hotspots.values()) {
    for (const signX of [-1, 1]) {
      for (const signY of [-1, 1]) {
        for (const signZ of [-1, 1]) {
          positions.push(frozenPosition({
            x: hotspot.center.x + signX * hotspot.supportRadius,
            y: hotspot.center.y + signY * hotspot.supportRadius,
            z: hotspot.center.z + signZ * hotspot.supportRadius,
          }));
        }
      }
    }
  }
  return Object.freeze(positions);
}

/**
 * Exported for cross-runtime audits. Only this serialized fingerprint input is
 * rounded to 1e-9 presentation units, so Math.pow/trigonometric last-bit changes
 * do not masquerade as layout changes. Actual positions, descriptors and source
 * fingerprints remain untouched. Integer identifiers/counts remain exact.
 */
export function serializeGalaxyBirthMacroLayoutFingerprint(
  layout: Pick<GalaxyBirthMacroLayoutV1, "version" | "orderVersion" | "armCount"
    | "innerRadiusFraction" | "outerRadiusFraction" | "armPitch" | "globalScale"
    | "separationFactor" | "localSupportFactor" | "macroArmHalfWidthFraction"
    | "hotspots" | "morphologyDescriptors" | "bounds">,
): string {
  return JSON.stringify({
    version: layout.version, orderVersion: layout.orderVersion,
    fingerprintPrecision: GALAXY_BIRTH_MACRO_FINGERPRINT_PRECISION,
    armCount: layout.armCount, innerRadius: layout.innerRadiusFraction,
    outerRadius: layout.outerRadiusFraction, armPitch: layout.armPitch,
    globalScale: layout.globalScale, separationFactor: layout.separationFactor,
    supportFactor: layout.localSupportFactor, macroArmHalfWidthFraction: layout.macroArmHalfWidthFraction,
    hotspots: Array.from(layout.hotspots), descriptors: Array.from(layout.morphologyDescriptors), bounds: layout.bounds,
  }, (_key, value: unknown) => typeof value === "number" && !Number.isInteger(value)
    ? Number(value.toFixed(9)) : value);
}

/**
 * Build only from a complete authoritative snapshot catalog, then reuse for all
 * preview subsets and formal appends. No paper list, arrival order or clock is an
 * input. Requested local radii retain real counts without semantic-neighbor caps.
 */
export function createGalaxyBirthMacroLayout(
  sourceHotspots: readonly GalaxyBirthHotspotEntity[],
): GalaxyBirthMacroLayoutV1 {
  const ids = new Set<string>();
  for (const hotspot of sourceHotspots) {
    if (!hotspot.hotspotId || ids.has(hotspot.hotspotId)) throw new RangeError("Macro catalog requires unique hotspot IDs");
    if (!finite(hotspot.targetPosition)) throw new RangeError(`Macro catalog requires a complete source position: ${hotspot.hotspotId}`);
    if (!Number.isSafeInteger(hotspot.paperCount) || hotspot.paperCount < 0) {
      throw new RangeError(`Macro catalog requires an exact nonnegative paper count: ${hotspot.hotspotId}`);
    }
    ids.add(hotspot.hotspotId);
  }
  const local = createGalaxyBirthArtisticLayout(sourceHotspots);
  const sourceCatalog = immutableMap(sourceHotspots.slice().sort((a, b) => compareId(a.hotspotId, b.hotspotId)).map((hotspot) => [
    hotspot.hotspotId, Object.freeze({
      hotspotId: hotspot.hotspotId, paperCount: hotspot.paperCount,
      sourcePosition: frozenPosition(hotspot.targetPosition!),
    }),
  ] as const));
  const ordered = Array.from(local.hotspots.values()).map((hotspot) => ({
    hotspot, orderHash: galaxyBirthMacroHotspotOrderHash(hotspot.hotspotId),
  })).sort((a, b) => a.orderHash - b.orderHash || compareId(a.hotspot.hotspotId, b.hotspot.hotspotId));
  const armCounts = Array.from({ length: ARM_COUNT }, (_, arm) => Math.floor((ordered.length + ARM_COUNT - 1 - arm) / ARM_COUNT));
  const unitCurve = { globalScale: 1, innerRadiusFraction: INNER_RADIUS, armPitch: ARM_PITCH } as const;
  const normalized = ordered.map(({ hotspot, orderHash }, rank) => {
    const armIndex = rank % ARM_COUNT;
    const armSlot = Math.floor(rank / ARM_COUNT);
    const slots = armCounts[armIndex]!;
    // ds/dr = sqrt(1 + pitch^2): linear r is exactly equal arc length.
    const fraction = slots > 1 ? armSlot / (slots - 1) : 0;
    const normalizedRadius = INNER_RADIUS + (OUTER_RADIUS - INNER_RADIUS) * fraction;
    const normalizedTheta = armIndex * Math.PI / 2 + ARM_PITCH * Math.log(normalizedRadius / INNER_RADIUS);
    const radius = hotspot.requestedRadius;
    return {
      hotspotId: hotspot.hotspotId, paperCount: hotspot.paperCount,
      radius, requestedRadius: radius, supportRadius: radius * LOCAL_SUPPORT_FACTOR,
      armIndex, armSlot, normalizedRadius, normalizedTheta, orderHash,
      center: galaxyBirthMacroCurvePosition(unitCurve, armIndex, normalizedRadius),
    };
  });
  let globalScale = 1;
  let pairCount = 0;
  for (let index = 0; index < normalized.length; index += 1) {
    const first = normalized[index]!;
    for (let otherIndex = index + 1; otherIndex < normalized.length; otherIndex += 1) {
      const second = normalized[otherIndex]!;
      const distance = Math.hypot(first.center.x - second.center.x, first.center.y - second.center.y);
      if (!(distance > 0)) throw new RangeError("Macro curve generated coincident centers");
      const required = SEPARATION_FACTOR * (first.supportRadius + second.supportRadius) / distance;
      globalScale = Math.max(globalScale, required);
      pairCount += 1;
    }
  }
  // Avoid rounding just below the required pairwise separation on the boundary.
  if (pairCount) globalScale *= 1 + 16 * Number.EPSILON;
  if (!Number.isFinite(globalScale)) throw new RangeError("Macro catalog scale is not finite");
  const hotspotEntries = normalized.map((hotspot) => [hotspot.hotspotId, Object.freeze({
    ...hotspot,
    center: frozenPosition({ x: hotspot.center.x * globalScale, y: hotspot.center.y * globalScale, z: 0 }),
  })] as const);
  const hotspots = immutableMap(hotspotEntries);
  const morphologyDescriptors = immutableMap(hotspotEntries.map(([id, hotspot]) => [id, freezeDescriptor({
    ...local.morphologyDescriptors.get(id)!, center: hotspot.center, radius: hotspot.radius,
  })] as const));
  let minimumSeparationRatio = Infinity;
  for (let index = 0; index < hotspotEntries.length; index += 1) {
    const first = hotspotEntries[index]![1];
    for (let otherIndex = index + 1; otherIndex < hotspotEntries.length; otherIndex += 1) {
      const second = hotspotEntries[otherIndex]![1];
      minimumSeparationRatio = Math.min(minimumSeparationRatio,
        Math.hypot(first.center.x - second.center.x, first.center.y - second.center.y)
          / (first.supportRadius + second.supportRadius));
    }
  }
  // Includes the full continuous macro arm, not only sampled hotspot centers.
  // Same 4% transverse support as the macro layer's narrow strip geometry.
  let xyExtent = hotspots.size ? globalScale * (1 + MACRO_ARM_HALF_WIDTH) : 0;
  let zExtent = 0;
  let boundRadius = xyExtent;
  for (const hotspot of hotspots.values()) {
    xyExtent = Math.max(xyExtent, Math.abs(hotspot.center.x) + hotspot.supportRadius,
      Math.abs(hotspot.center.y) + hotspot.supportRadius);
    zExtent = Math.max(zExtent, hotspot.supportRadius);
    boundRadius = Math.max(boundRadius, Math.hypot(hotspot.center.x, hotspot.center.y) + hotspot.supportRadius);
  }
  const bounds = Object.freeze({
    center: frozenPosition({ x: 0, y: 0, z: 0 }), radius: boundRadius,
    min: frozenPosition({ x: -xyExtent, y: -xyExtent, z: -zExtent }),
    max: frozenPosition({ x: xyExtent, y: xyExtent, z: zExtent }),
  });
  const layoutFingerprint = hash(serializeGalaxyBirthMacroLayoutFingerprint({
    version: GALAXY_BIRTH_MACRO_LAYOUT_VERSION, orderVersion: GALAXY_BIRTH_MACRO_ORDER_VERSION,
    armCount: ARM_COUNT, innerRadiusFraction: INNER_RADIUS, outerRadiusFraction: OUTER_RADIUS, armPitch: ARM_PITCH,
    globalScale, separationFactor: SEPARATION_FACTOR, localSupportFactor: LOCAL_SUPPORT_FACTOR,
    macroArmHalfWidthFraction: MACRO_ARM_HALF_WIDTH,
    hotspots, morphologyDescriptors, bounds,
  })).toString(16).padStart(8, "0");
  const radii = hotspotEntries.map(([, hotspot]) => hotspot.radius);
  return Object.freeze({
    version: GALAXY_BIRTH_MACRO_LAYOUT_VERSION, orderVersion: GALAXY_BIRTH_MACRO_ORDER_VERSION,
    mode: "artistic-galaxy", coordinateSpace: "presentation-unscaled", nonSemantic: true,
    armCount: ARM_COUNT, armPhase: 0, innerRadiusFraction: INNER_RADIUS, outerRadiusFraction: OUTER_RADIUS,
    armPitch: ARM_PITCH, globalScale, separationFactor: SEPARATION_FACTOR, localSupportFactor: LOCAL_SUPPORT_FACTOR,
    macroArmHalfWidthFraction: MACRO_ARM_HALF_WIDTH,
    hotspots, sourceHotspots: sourceCatalog, morphologyDescriptors, primaryHotspotId: local.primaryHotspotId,
    sourceFingerprint: local.sourceFingerprint, layoutFingerprint, bounds,
    diagnostics: Object.freeze({
      hotspotCount: hotspots.size, armCounts: Object.freeze(armCounts), pairCount,
      minimumSeparationRatio: Number.isFinite(minimumSeparationRatio) ? minimumSeparationRatio : null,
      radiusMin: radii.length ? Math.min(...radii) : 0,
      radiusMax: radii.length ? Math.max(...radii) : 0,
      identityReplacementCount: 0,
    }),
  });
}

function requireHotspot(layout: GalaxyBirthMacroLayoutV1, hotspotId: string | undefined) {
  const hotspot = hotspotId ? layout.hotspots.get(hotspotId) : undefined;
  if (!hotspot) throw new RangeError(`Hotspot is outside the frozen macro catalog: ${hotspotId ?? "unassigned"}`);
  return hotspot;
}

function assertSourceHotspot(layout: GalaxyBirthMacroLayoutV1, hotspot: GalaxyBirthHotspotEntity) {
  requireHotspot(layout, hotspot.hotspotId);
  const source = layout.sourceHotspots.get(hotspot.hotspotId)!;
  if (source.paperCount !== hotspot.paperCount) throw new RangeError(`Macro source count changed: ${hotspot.hotspotId}`);
  const position = hotspot.targetPosition;
  if (position && (!finite(position) || position.x !== source.sourcePosition.x
    || position.y !== source.sourcePosition.y || position.z !== source.sourcePosition.z)) {
    throw new RangeError(`Macro source position changed: ${hotspot.hotspotId}`);
  }
}

/** ID-only distribution within the frozen descriptor; no raw-coordinate fallback. */
export function mapMacroPaperPosition(
  layout: GalaxyBirthMacroLayoutV1,
  paper: Pick<GalaxyBirthPaperEntity, "paperId" | "hotspotId" | "targetPosition">,
): GalaxyBirthPosition | undefined {
  if (paper.hotspotId) requireHotspot(layout, paper.hotspotId);
  if (!paper.targetPosition) return undefined;
  if (!finite(paper.targetPosition)) throw new RangeError(`Macro paper source position is invalid: ${paper.paperId}`);
  const hotspot = requireHotspot(layout, paper.hotspotId);
  const descriptor = layout.morphologyDescriptors.get(hotspot.hotspotId);
  if (!descriptor) throw new RangeError(`Macro morphology descriptor is missing: ${hotspot.hotspotId}`);
  return morphologyPaperPosition(descriptor, paper.paperId);
}

export function mapMacroHotspotPosition(layout: GalaxyBirthMacroLayoutV1, hotspotId: string): GalaxyBirthPosition {
  return { ...requireHotspot(layout, hotspotId).center };
}

export function mapGalaxyBirthMacroVisualState(
  state: GalaxyBirthVisualStateV1,
  layout: GalaxyBirthMacroLayoutV1,
): GalaxyBirthVisualStateV1 {
  for (const hotspot of state.hotspots) assertSourceHotspot(layout, hotspot);
  return {
    ...state,
    papers: state.papers.map((paper) => ({ ...paper, targetPosition: mapMacroPaperPosition(layout, paper) })),
    hotspots: state.hotspots.map((hotspot) => ({
      ...hotspot, targetPosition: hotspot.targetPosition ? mapMacroHotspotPosition(layout, hotspot.hotspotId) : undefined,
    })),
  };
}

export function createGalaxyBirthMacroLayoutFromPayload(payload: App17GalaxyPayload): GalaxyBirthMacroLayoutV1 {
  return createGalaxyBirthMacroLayout(payload.hotspots.map((hotspot) => ({
    hotspotId: hotspot.id, label: hotspot.label, field: hotspot.field, paperCount: hotspot.paperCount,
    targetPosition: { x: hotspot.x, y: hotspot.y, z: hotspot.z },
  })));
}

export function mapGalaxyBirthMacroPayload(payload: App17GalaxyPayload, layout: GalaxyBirthMacroLayoutV1): App17GalaxyPayload {
  const identities = new Map<string, string>();
  const catalogIds = new Set<string>();
  for (const hotspot of payload.hotspots) {
    assertSourceHotspot(layout, {
      hotspotId: hotspot.id, label: hotspot.label, field: hotspot.field,
      paperCount: hotspot.paperCount, targetPosition: hotspot,
    });
    const key = JSON.stringify([hotspot.field, hotspot.topicId]);
    if (identities.has(key) || catalogIds.has(hotspot.id)) throw new RangeError("Macro payload has ambiguous hotspot identities");
    identities.set(key, hotspot.id);
    catalogIds.add(hotspot.id);
  }
  if (catalogIds.size !== layout.hotspots.size) throw new RangeError("Macro formal payload requires the full frozen catalog");
  return {
    ...payload,
    papers: payload.papers.map((paper) => ({
      ...paper,
      ...mapMacroPaperPosition(layout, {
        paperId: paper.rawPaperId,
        hotspotId: identities.get(JSON.stringify([paper.field, paper.topicId])), targetPosition: paper,
      })!,
    })),
    hotspots: payload.hotspots.map((hotspot) => ({ ...hotspot, ...mapMacroHotspotPosition(layout, hotspot.id) })),
  };
}
