import type { App17GalaxyPayload } from "../types.ts";
import { createGalaxyBirthArtisticLayout, morphologyPaperPosition,
  type GalaxyBirthMorphologyDescriptor } from "./galaxyBirthArtisticLayout.ts";
import type { GalaxyBirthHotspotEntity, GalaxyBirthPaperEntity, GalaxyBirthPosition,
  GalaxyBirthVisualStateV1 } from "./galaxyBirthVisualState.ts";

export const GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION = "sidera-galaxy-birth-organic-macro-v2";
export const GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION_V3 = "sidera-galaxy-birth-organic-macro-v3";
export const GALAXY_BIRTH_ORGANIC_ARM_COUNT = 4;
export const GALAXY_BIRTH_ORGANIC_DETAIL_COUNT = 2200;
const INNER = 0.16;
const OUTER = 1;
const SUPPORT = 1.07;
const ARM_DATA = [
  { phase: 0, pitch: 1.21, warp: 0.068, wavePhase: 0.2, width: 0.92 },
  { phase: 1.49, pitch: 1.38, warp: 0.076, wavePhase: 1.7, width: 1.08 },
  { phase: 3.23, pitch: 1.29, warp: 0.055, wavePhase: 3.4, width: 0.96 },
  { phase: 4.67, pitch: 1.44, warp: 0.072, wavePhase: 5.1, width: 1.04 },
] as const;

export type OrganicZone = "arm" | "interarm" | "inner" | "outer";
export type OrganicArm = Readonly<{ phase: number; pitch: number; warp: number; wavePhase: number; width: number }>;
export type OrganicHotspot = Readonly<{
  hotspotId: string; paperCount: number; center: Readonly<GalaxyBirthPosition>;
  radius: number; supportRadius: number; zone: OrganicZone; armIndex: number | null;
  normalizedRadius: number; centerlineOffset: number; orderHash: number;
}>;
export type GalaxyBirthOrganicMacroLayoutV2 = Readonly<{
  version: typeof GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION; kind: "organic-v2";
  mode: "artistic-galaxy"; coordinateSpace: "presentation-unscaled"; nonSemantic: true;
  innerRadiusFraction: typeof INNER; outerRadiusFraction: typeof OUTER;
  armCount: 4; arms: readonly OrganicArm[]; globalScale: number;
  hotspots: ReadonlyMap<string, OrganicHotspot>;
  sourceHotspots: ReadonlyMap<string, Readonly<{ paperCount: number; sourcePosition: Readonly<GalaxyBirthPosition> }>>;
  morphologyDescriptors: ReadonlyMap<string, GalaxyBirthMorphologyDescriptor>;
  primaryHotspotId: string | null;
  bounds: Readonly<{ center: Readonly<GalaxyBirthPosition>; radius: number;
    min: Readonly<GalaxyBirthPosition>; max: Readonly<GalaxyBirthPosition> }>;
  sourceFingerprint: string; layoutFingerprint: string;
  diagnostics: Readonly<{ hotspotCount: number; armCounts: readonly number[];
    zoneCounts: Readonly<Record<OrganicZone, number>>; primaryCoreConflicts: number;
    minimumSeparationRatio: number | null; radiusMin: number; radiusMax: number;
    identityReplacementCount: 0 }>;
}>;
export type GalaxyBirthOrganicMacroLayoutV3 = Omit<GalaxyBirthOrganicMacroLayoutV2,
  "version" | "kind" | "hotspots" | "morphologyDescriptors" | "bounds" | "layoutFingerprint"> & Readonly<{
  version: typeof GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION_V3; kind: "organic-v3";
  hotspots: ReadonlyMap<string, OrganicHotspot>;
  morphologyDescriptors: ReadonlyMap<string, GalaxyBirthMorphologyDescriptor>;
  bounds: GalaxyBirthOrganicMacroLayoutV2["bounds"];
  layoutFingerprint: string;
}>;
export type GalaxyBirthOrganicMacroLayout = GalaxyBirthOrganicMacroLayoutV2 | GalaxyBirthOrganicMacroLayoutV3;

export function isGalaxyBirthOrganicMacroLayout(value: unknown): value is GalaxyBirthOrganicMacroLayout {
  return Boolean(value && typeof value === "object" && "kind" in value
    && (value.kind === "organic-v2" || value.kind === "organic-v3"));
}

function hash(input: string) {
  let value = 2166136261;
  for (let index = 0; index < input.length; index += 1) value = Math.imul(value ^ input.charCodeAt(index), 16777619) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}
function unit(id: string, salt: string) { return hash(`${GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION}:${salt}:${id}`) / 0x100000000; }
function compareId(a: string, b: string) { return a < b ? -1 : a > b ? 1 : 0; }
function clamp(value: number, min: number, max: number) { return Math.max(min, Math.min(max, value)); }
function frozenPosition(point: GalaxyBirthPosition) { return Object.freeze({ x: point.x, y: point.y, z: point.z }); }
function immutableMap<K, V>(entries: Iterable<readonly [K, V]>): ReadonlyMap<K, V> {
  const contents = new Map(entries);
  const view: ReadonlyMap<K, V> = Object.freeze({
    get size() { return contents.size; }, get: (key: K) => contents.get(key), has: (key: K) => contents.has(key),
    keys: () => contents.keys(), values: () => contents.values(), entries: () => contents.entries(),
    [Symbol.iterator]: () => contents[Symbol.iterator](),
    forEach(callback: (value: V, key: K, map: ReadonlyMap<K, V>) => void, thisArg?: unknown) {
      contents.forEach((value, key) => callback.call(thisArg, value, key, view));
    },
  });
  return view;
}
function finite(point: GalaxyBirthPosition | undefined): point is GalaxyBirthPosition {
  return Boolean(point && [point.x, point.y, point.z].every(Number.isFinite));
}
function median(values: number[]) {
  if (!values.length) return 1;
  const sorted = values.slice().sort((a, b) => a - b);
  return Math.max(1, (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2);
}
function theta(arm: OrganicArm, radius: number) {
  return arm.phase + arm.pitch * Math.log(radius / INNER)
    + arm.warp * Math.sin(radius * Math.PI * 3.1 + arm.wavePhase);
}
export function organicArmWidth(arm: OrganicArm, radius: number) {
  return (0.065 + 0.075 * radius) * arm.width * (0.91 + 0.09 * Math.sin(15 * radius + arm.wavePhase));
}
export function organicArmPoint(layout: Pick<GalaxyBirthOrganicMacroLayoutV2, "globalScale" | "arms">,
  armIndex: number, radius: number) {
  const arm = layout.arms[armIndex];
  if (!arm || !Number.isFinite(radius) || radius < INNER || radius > OUTER) throw new RangeError("Invalid organic arm sample");
  const angle = theta(arm, radius);
  return { x: layout.globalScale * radius * Math.cos(angle),
    y: layout.globalScale * radius * Math.sin(angle), z: 0 };
}
export function organicArmNormal(layout: Pick<GalaxyBirthOrganicMacroLayoutV2, "globalScale" | "arms">,
  armIndex: number, radius: number) {
  const arm = layout.arms[armIndex];
  if (!arm || !Number.isFinite(radius)) throw new RangeError("Invalid organic arm normal");
  const angle = theta(arm, radius);
  const derivative = arm.pitch / radius + arm.warp * Math.PI * 3.1
    * Math.cos(radius * Math.PI * 3.1 + arm.wavePhase);
  const tangentX = Math.cos(angle) - radius * derivative * Math.sin(angle);
  const tangentY = Math.sin(angle) + radius * derivative * Math.cos(angle);
  const length = Math.hypot(tangentX, tangentY);
  return { x: -tangentY / length, y: tangentX / length };
}
/** A presentation-only thin-disc warp, shared by ribbons and hotspot centers. */
export function organicMacroV3Height(x: number, y: number, globalScale: number) {
  if (!(globalScale > 0)) return 0;
  const radius = Math.min(1.2, Math.hypot(x, y) / globalScale);
  return globalScale * 0.035 * radius * Math.sin(2 * Math.atan2(y, x) + 0.6);
}
function candidate(zone: OrganicZone, armIndex: number | null, id: string, attempt: number,
  layout: Pick<GalaxyBirthOrganicMacroLayoutV2, "globalScale" | "arms">) {
  const seed = `${id}:${attempt}`;
  const u = unit(seed, "radius");
  const angleSeed = unit(seed, "angle");
  let radius = 0;
  let x = 0;
  let y = 0;
  let offset = 0;
  if (zone === "arm" || zone === "interarm") {
    radius = INNER + (OUTER - INNER) * Math.sqrt(u);
    const arm = layout.arms[armIndex!];
    if (zone === "arm") {
      const point = organicArmPoint(layout, armIndex!, radius);
      const normal = organicArmNormal(layout, armIndex!, radius);
      offset = (angleSeed < 0.5 ? -1 : 1) * (0.12 + 0.88 * unit(seed, "offset"))
        * organicArmWidth(arm, radius);
      x = point.x + normal.x * offset * layout.globalScale;
      y = point.y + normal.y * offset * layout.globalScale;
    } else {
      const first = theta(arm, radius);
      const next = theta(layout.arms[(armIndex! + 1) % 4]!, radius);
      const gap = ((next - first) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const angle = first + gap * (0.35 + 0.3 * angleSeed);
      x = layout.globalScale * radius * Math.cos(angle);
      y = layout.globalScale * radius * Math.sin(angle);
    }
  } else {
    radius = zone === "inner" ? 0.045 + 0.245 * Math.sqrt(u) : 0.86 + 0.2 * u;
    const angle = angleSeed * Math.PI * 2;
    x = layout.globalScale * radius * Math.cos(angle);
    y = layout.globalScale * radius * Math.sin(angle);
  }
  return { center: frozenPosition({ x, y, z: layout.globalScale * 0.014 * (unit(seed, "depth") - 0.5) }),
    normalizedRadius: radius, centerlineOffset: offset };
}

/** Camera samples cover every ribbon edge and every actual local support. */
export function organicMacroFramingPositions(layout: GalaxyBirthOrganicMacroLayout) {
  if (!layout.hotspots.size) return Object.freeze([]) as readonly Readonly<GalaxyBirthPosition>[];
  const positions: Readonly<GalaxyBirthPosition>[] = [];
  for (let armIndex = 0; armIndex < 4; armIndex += 1) {
    for (let sample = 0; sample <= 128; sample += 1) {
      const radius = INNER + (OUTER - INNER) * sample / 128;
      const point = organicArmPoint(layout, armIndex, radius);
      const normal = organicArmNormal(layout, armIndex, radius);
      const width = organicArmWidth(layout.arms[armIndex]!, radius) * layout.globalScale;
      const height = (x: number, y: number) => layout.kind === "organic-v3"
        ? organicMacroV3Height(x, y, layout.globalScale) : 0;
      positions.push(frozenPosition({ ...point, z: height(point.x, point.y) }),
        frozenPosition({ x: point.x + normal.x * width, y: point.y + normal.y * width,
          z: height(point.x + normal.x * width, point.y + normal.y * width) }),
        frozenPosition({ x: point.x - normal.x * width, y: point.y - normal.y * width,
          z: height(point.x - normal.x * width, point.y - normal.y * width) }));
    }
  }
  for (const hotspot of layout.hotspots.values()) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      positions.push(frozenPosition({ x: hotspot.center.x + sx * hotspot.supportRadius,
        y: hotspot.center.y + sy * hotspot.supportRadius, z: hotspot.center.z + sz * hotspot.supportRadius }));
    }
  }
  return Object.freeze(positions);
}

export function createGalaxyBirthOrganicMacroLayout(source: readonly GalaxyBirthHotspotEntity[]): GalaxyBirthOrganicMacroLayoutV2 {
  const ids = new Set<string>();
  for (const hotspot of source) {
    if (!hotspot.hotspotId || ids.has(hotspot.hotspotId) || !finite(hotspot.targetPosition)
      || !Number.isSafeInteger(hotspot.paperCount) || hotspot.paperCount < 0) {
      throw new RangeError(`Organic macro catalog is incomplete or ambiguous: ${hotspot.hotspotId}`);
    }
    ids.add(hotspot.hotspotId);
  }
  const local = createGalaxyBirthArtisticLayout(source);
  const ordered = source.slice().sort((a, b) => hash(`${a.hotspotId}:order`) - hash(`${b.hotspotId}:order`)
    || compareId(a.hotspotId, b.hotspotId));
  const typicalCount = median(ordered.map((item) => item.paperCount));
  const radii = new Map(ordered.map((item) => [item.hotspotId,
    clamp(Math.cbrt(Math.max(1, item.paperCount) / typicalCount), 0.45, 2.1)]));
  const supports = Array.from(radii.values(), (radius) => radius * SUPPORT);
  const globalScale = supports.length ? Math.max(3.2 * Math.max(...supports),
    Math.sqrt(supports.reduce((sum, radius) => sum + radius * radius, 0) / 0.22)) : 0;
  const arms = Object.freeze(ARM_DATA.map((arm) => Object.freeze({ ...arm })));
  const curve = { globalScale, arms };
  const sortedByCount = ordered.slice().sort((a, b) => b.paperCount - a.paperCount || compareId(a.hotspotId, b.hotspotId));
  const primaryIds = new Set(sortedByCount.slice(0, 12).map((hotspot) => hotspot.hotspotId));
  const placementOrder = sortedByCount.slice(0, 12).concat(ordered.filter((hotspot) => !primaryIds.has(hotspot.hotspotId)));
  const zoneLimits = [Math.round(ordered.length * 0.65), Math.round(ordered.length * 0.85),
    Math.round(ordered.length * 0.95)];
  const zoneById = new Map(ordered.map((hotspot, index) => [hotspot.hotspotId,
    (index < zoneLimits[0] ? "arm" : index < zoneLimits[1] ? "interarm"
      : index < zoneLimits[2] ? "inner" : "outer") as OrganicZone]));
  const placed = new Map<string, OrganicHotspot>();
  const primaryPlaced: OrganicHotspot[] = [];
  let primaryCoreConflicts = 0;
  for (const hotspot of placementOrder) {
    const id = hotspot.hotspotId;
    const zone = zoneById.get(id)!;
    const armIndex = zone === "arm" || zone === "interarm" ? hash(`${id}:arm`) % 4 : null;
    const radius = radii.get(id)!;
    let best: ReturnType<typeof candidate> | null = null;
    let bestScore = -Infinity;
    const attempts = primaryIds.has(id) ? 16 : 1;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const next = candidate(zone, armIndex, id, attempt, curve);
      const score = primaryPlaced.length ? Math.min(...primaryPlaced.map((other) =>
        Math.hypot(next.center.x - other.center.x, next.center.y - other.center.y)
          / (0.24 * (radius + other.radius)))) : Infinity;
      if (score > bestScore) { best = next; bestScore = score; }
      if (score >= 1.3) break;
    }
    if (primaryIds.has(id) && bestScore < 1.3) primaryCoreConflicts += 1;
    const selected = best!;
    const entry = Object.freeze({ hotspotId: id, paperCount: hotspot.paperCount,
      center: selected.center, radius, supportRadius: radius * SUPPORT, zone, armIndex,
      normalizedRadius: selected.normalizedRadius, centerlineOffset: selected.centerlineOffset,
      orderHash: hash(`${id}:order`) });
    placed.set(id, entry);
    if (primaryIds.has(id)) primaryPlaced.push(entry);
  }
  const hotspots = immutableMap(Array.from(placed).sort(([a], [b]) => compareId(a, b)));
  const sources = immutableMap(source.slice().sort((a, b) => compareId(a.hotspotId, b.hotspotId)).map((hotspot) =>
    [hotspot.hotspotId, Object.freeze({ paperCount: hotspot.paperCount,
      sourcePosition: frozenPosition(hotspot.targetPosition!) })] as const));
  const descriptors = immutableMap(Array.from(hotspots, ([id, hotspot]) => {
    const localDescriptor = local.morphologyDescriptors.get(id)!;
    return [id, Object.freeze({ ...localDescriptor, center: hotspot.center, radius: hotspot.radius,
      basisX: frozenPosition(localDescriptor.basisX), basisY: frozenPosition(localDescriptor.basisY),
      normal: frozenPosition(localDescriptor.normal) })] as const;
  }));
  let xy = globalScale * 1.14;
  let z = 0;
  let boundRadius = xy;
  for (const hotspot of hotspots.values()) {
    xy = Math.max(xy, Math.abs(hotspot.center.x) + hotspot.supportRadius,
      Math.abs(hotspot.center.y) + hotspot.supportRadius);
    z = Math.max(z, Math.abs(hotspot.center.z) + hotspot.supportRadius);
    boundRadius = Math.max(boundRadius, Math.hypot(hotspot.center.x, hotspot.center.y, hotspot.center.z)
      + hotspot.supportRadius);
  }
  const bounds = Object.freeze({ center: frozenPosition({ x: 0, y: 0, z: 0 }), radius: boundRadius,
    min: frozenPosition({ x: -xy, y: -xy, z: -z }), max: frozenPosition({ x: xy, y: xy, z }) });
  const armCounts = Object.freeze(arms.map((_, index) => Array.from(hotspots.values())
    .filter((hotspot) => hotspot.zone === "arm" && hotspot.armIndex === index).length));
  const zoneCounts = Object.freeze({ arm: zoneLimits[0], interarm: zoneLimits[1] - zoneLimits[0],
    inner: zoneLimits[2] - zoneLimits[1], outer: ordered.length - zoneLimits[2] });
  let minimumSeparationRatio = Infinity;
  const entries = [...hotspots.values()];
  for (let i = 0; i < entries.length; i += 1) for (let j = i + 1; j < entries.length; j += 1) {
    const a = entries[i]!; const b = entries[j]!;
    minimumSeparationRatio = Math.min(minimumSeparationRatio,
      Math.hypot(a.center.x - b.center.x, a.center.y - b.center.y) / (a.supportRadius + b.supportRadius));
  }
  const fingerprintInput = JSON.stringify({ version: GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION,
    arms, globalScale, hotspots: Array.from(hotspots), descriptors: Array.from(descriptors), bounds },
  (_key, value: unknown) => typeof value === "number" && !Number.isInteger(value) ? Number(value.toFixed(9)) : value);
  return Object.freeze({ version: GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION, kind: "organic-v2", mode: "artistic-galaxy",
    coordinateSpace: "presentation-unscaled", nonSemantic: true, innerRadiusFraction: INNER,
    outerRadiusFraction: OUTER, armCount: 4, arms, globalScale, hotspots, sourceHotspots: sources,
    morphologyDescriptors: descriptors, primaryHotspotId: local.primaryHotspotId, bounds,
    sourceFingerprint: local.sourceFingerprint, layoutFingerprint: hash(fingerprintInput).toString(16).padStart(8, "0"),
    diagnostics: Object.freeze({ hotspotCount: hotspots.size, armCounts, zoneCounts, primaryCoreConflicts,
      minimumSeparationRatio: Number.isFinite(minimumSeparationRatio) ? minimumSeparationRatio : null,
      radiusMin: radii.size ? Math.min(...radii.values()) : 0,
      radiusMax: radii.size ? Math.max(...radii.values()) : 0, identityReplacementCount: 0 }),
  });
}

/** Keep v2's XY placement and identity intact; v3 adds only bounded display depth. */
export function createGalaxyBirthOrganicMacroLayoutV3(
  source: readonly GalaxyBirthHotspotEntity[],
): GalaxyBirthOrganicMacroLayoutV3 {
  const base = createGalaxyBirthOrganicMacroLayout(source);
  const hotspots = immutableMap(Array.from(base.hotspots, ([id, hotspot]) => {
    const { x, y } = hotspot.center;
    const z = organicMacroV3Height(x, y, base.globalScale)
      + base.globalScale * 0.025 * (unit(id, "v3-depth") - 0.5);
    return [id, Object.freeze({ ...hotspot, center: frozenPosition({ x, y, z }) })] as const;
  }));
  const descriptors = immutableMap(Array.from(base.morphologyDescriptors, ([id, descriptor]) =>
    [id, Object.freeze({ ...descriptor, center: hotspots.get(id)!.center })] as const));
  let maxZ = base.globalScale * 0.05;
  let radius = base.bounds.radius;
  for (const hotspot of hotspots.values()) {
    maxZ = Math.max(maxZ, Math.abs(hotspot.center.z) + hotspot.supportRadius);
    radius = Math.max(radius, Math.hypot(hotspot.center.x, hotspot.center.y, hotspot.center.z)
      + hotspot.supportRadius);
  }
  const bounds = Object.freeze({ center: base.bounds.center, radius,
    min: frozenPosition({ ...base.bounds.min, z: -maxZ }),
    max: frozenPosition({ ...base.bounds.max, z: maxZ }) });
  const fingerprintInput = JSON.stringify({ version: GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION_V3,
    base: base.layoutFingerprint, hotspots: Array.from(hotspots), descriptors: Array.from(descriptors), bounds },
  (_key, value: unknown) => typeof value === "number" && !Number.isInteger(value) ? Number(value.toFixed(9)) : value);
  return Object.freeze({ ...base, version: GALAXY_BIRTH_ORGANIC_LAYOUT_VERSION_V3,
    kind: "organic-v3", hotspots, morphologyDescriptors: descriptors, bounds,
    layoutFingerprint: hash(fingerprintInput).toString(16).padStart(8, "0") });
}

function requireHotspot(layout: GalaxyBirthOrganicMacroLayout, id: string | undefined) {
  const hotspot = id ? layout.hotspots.get(id) : undefined;
  if (!hotspot) throw new RangeError(`Hotspot is outside the frozen organic catalog: ${id ?? "unassigned"}`);
  return hotspot;
}
export function mapOrganicMacroPaperPosition(layout: GalaxyBirthOrganicMacroLayout,
  paper: Pick<GalaxyBirthPaperEntity, "paperId" | "hotspotId" | "targetPosition">) {
  if (paper.hotspotId) requireHotspot(layout, paper.hotspotId);
  if (!paper.targetPosition) return undefined;
  if (!finite(paper.targetPosition)) throw new RangeError(`Invalid source paper position: ${paper.paperId}`);
  return morphologyPaperPosition(layout.morphologyDescriptors.get(requireHotspot(layout, paper.hotspotId).hotspotId)!, paper.paperId);
}
export function mapOrganicMacroHotspotPosition(layout: GalaxyBirthOrganicMacroLayout, id: string) {
  return { ...requireHotspot(layout, id).center };
}
function assertSource(layout: GalaxyBirthOrganicMacroLayout, hotspot: GalaxyBirthHotspotEntity) {
  const source = layout.sourceHotspots.get(requireHotspot(layout, hotspot.hotspotId).hotspotId)!;
  if (source.paperCount !== hotspot.paperCount || !finite(hotspot.targetPosition)
    || hotspot.targetPosition.x !== source.sourcePosition.x
    || hotspot.targetPosition.y !== source.sourcePosition.y
    || hotspot.targetPosition.z !== source.sourcePosition.z) throw new RangeError("Organic source catalog changed");
}
export function mapOrganicMacroVisualState(state: GalaxyBirthVisualStateV1, layout: GalaxyBirthOrganicMacroLayout) {
  for (const hotspot of state.hotspots) assertSource(layout, hotspot);
  return { ...state, papers: state.papers.map((paper) => ({ ...paper,
    targetPosition: mapOrganicMacroPaperPosition(layout, paper) })),
  hotspots: state.hotspots.map((hotspot) => ({ ...hotspot,
    targetPosition: mapOrganicMacroHotspotPosition(layout, hotspot.hotspotId) })) };
}
export function mapOrganicMacroPayload(payload: App17GalaxyPayload, layout: GalaxyBirthOrganicMacroLayout): App17GalaxyPayload {
  const identities = new Map<string, string>();
  for (const hotspot of payload.hotspots) {
    assertSource(layout, { hotspotId: hotspot.id, label: hotspot.label, field: hotspot.field,
      paperCount: hotspot.paperCount, targetPosition: hotspot });
    const key = JSON.stringify([hotspot.field, hotspot.topicId]);
    if (identities.has(key)) throw new RangeError("Ambiguous organic payload identities");
    identities.set(key, hotspot.id);
  }
  if (payload.hotspots.length !== layout.hotspots.size) throw new RangeError("Organic payload requires the full catalog");
  return { ...payload, papers: payload.papers.map((paper) => ({ ...paper,
    ...mapOrganicMacroPaperPosition(layout, { paperId: paper.rawPaperId,
      hotspotId: identities.get(JSON.stringify([paper.field, paper.topicId])), targetPosition: paper })! })),
  hotspots: payload.hotspots.map((hotspot) => ({ ...hotspot,
    ...mapOrganicMacroHotspotPosition(layout, hotspot.id) })) };
}
