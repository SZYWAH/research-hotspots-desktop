import type {
  GalaxyBirthPosition,
  GalaxyBirthVisualStateV1,
} from "./galaxyBirthVisualState.ts";

export const GALAXY_BIRTH_PRESENTATION_TRANSFORM_VERSION =
  "sidera-galaxy-birth-presentation-transform-v1";

export type GalaxyBirthPresentationTransformV1 = {
  version: typeof GALAXY_BIRTH_PRESENTATION_TRANSFORM_VERSION;
  mode: "presentation-expanded";
  center: GalaxyBirthPosition;
  globalScale: number;
  localScaleByHotspot: Map<string, number>;
  rawHotspotPositionById: Map<string, GalaxyBirthPosition>;
  hotspotPositionById: Map<string, GalaxyBirthPosition>;
  localScaleMin: number;
  localScaleMax: number;
  sourceCoordinateFingerprint: string;
  neighbourConstrainedHotspotCount: number;
};

function clonePosition(position: GalaxyBirthPosition): GalaxyBirthPosition {
  return { x: position.x, y: position.y, z: position.z };
}

function distance(left: GalaxyBirthPosition, right: GalaxyBirthPosition) {
  return Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z);
}

function percentile(values: number[], ratio: number) {
  if (values.length === 0) return 0;
  const ordered = values.slice().sort((left, right) => left - right);
  return ordered[Math.min(
    ordered.length - 1,
    Math.max(0, Math.ceil(ordered.length * ratio) - 1),
  )] ?? 0;
}

function median(values: number[]) {
  if (values.length === 0) return 0;
  const ordered = values.slice().sort((left, right) => left - right);
  return ordered[Math.floor((ordered.length - 1) / 2)] ?? 0;
}

function fingerprintPart(value: number) {
  return Number.isFinite(value) ? value.toFixed(6) : "0";
}

function* fingerprintStateSteps(state: GalaxyBirthVisualStateV1): Generator<void, string> {
  let hash = 2166136261 >>> 0;
  const consume = (value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
  };
  for (const hotspot of state.hotspots) {
    const position = hotspot.targetPosition;
    consume(`${hotspot.hotspotId}:${position ? `${fingerprintPart(position.x)},${fingerprintPart(position.y)},${fingerprintPart(position.z)}` : "missing"};`);
    yield;
  }
  for (const paper of state.papers) {
    const position = paper.targetPosition;
    consume(`${paper.paperId}:${paper.hotspotId ?? ""}:${position ? `${fingerprintPart(position.x)},${fingerprintPart(position.y)},${fingerprintPart(position.z)}` : "missing"};`);
    yield;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Each yield is a bounded unit, so handoff setup is not one hidden long slice. */
export function* createGalaxyBirthPresentationTransformSteps(
  state: GalaxyBirthVisualStateV1,
): Generator<void, GalaxyBirthPresentationTransformV1> {
  const rawHotspots = state.hotspots.filter((hotspot) => hotspot.targetPosition);
  const center = rawHotspots.length > 0
    ? {
        x: median(rawHotspots.map((hotspot) => hotspot.targetPosition?.x ?? 0)),
        y: median(rawHotspots.map((hotspot) => hotspot.targetPosition?.y ?? 0)),
        z: median(rawHotspots.map((hotspot) => hotspot.targetPosition?.z ?? 0)),
      }
    : { x: 0, y: 0, z: 0 };
  const rawGlobalRadius = Math.max(
    1e-6,
    percentile(
      rawHotspots.map((hotspot) => distance(hotspot.targetPosition!, center)),
      0.9,
    ),
  );
  // Group once: the 160-hotspot/25K case must not repeatedly scan every paper.
  const papersByHotspot = new Map<string, typeof state.papers>();
  for (const paper of state.papers) {
    if (paper.hotspotId && paper.targetPosition) {
      let group = papersByHotspot.get(paper.hotspotId);
      if (!group) { group = []; papersByHotspot.set(paper.hotspotId, group); }
      group.push(paper);
    }
    yield;
  }
  const p90ByHotspot = new Map<string, number>();
  for (const hotspot of rawHotspots) {
    const radii: number[] = [];
    for (const paper of papersByHotspot.get(hotspot.hotspotId) ?? []) {
      radii.push(distance(paper.targetPosition!, hotspot.targetPosition!));
      yield;
    }
    p90ByHotspot.set(hotspot.hotspotId, yield* percentileSteps(radii, 0.9));
    yield;
  }
  const rawLocalRadii = Array.from(p90ByHotspot.values()).filter((radius) => radius > 1e-6);
  const fallbackGlobalRadius = Math.max(1, percentile(rawLocalRadii, 0.9) * 6);
  const effectiveGlobalRadius = rawGlobalRadius > 1e-5
    ? rawGlobalRadius
    : fallbackGlobalRadius;
  const globalScale = rawHotspots.length > 1 ? 1.32 : 1;
  const transformedHotspots = new Map<string, GalaxyBirthPosition>();
  const rawHotspotPositionById = new Map<string, GalaxyBirthPosition>();
  for (const hotspot of rawHotspots) {
    const raw = hotspot.targetPosition!;
    rawHotspotPositionById.set(hotspot.hotspotId, clonePosition(raw));
    transformedHotspots.set(hotspot.hotspotId, {
      x: center.x + (raw.x - center.x) * globalScale,
      y: center.y + (raw.y - center.y) * globalScale,
      z: center.z + (raw.z - center.z) * globalScale,
    });
    yield;
  }

  const localScaleByHotspot = new Map<string, number>();
  let neighbourConstrainedHotspotCount = 0;
  for (const hotspot of rawHotspots) {
    const papers = papersByHotspot.get(hotspot.hotspotId) ?? [];
    const rawP90 = p90ByHotspot.get(hotspot.hotspotId) ?? 0;
    const desiredRadius = Math.max(
      effectiveGlobalRadius * 0.065,
      Math.min(effectiveGlobalRadius * 0.14, rawP90 * 2.4),
    );
    const densityBoost = 1 + Math.min(1.25, Math.log2(Math.max(2, papers.length)) / 10);
    const requestedScale = rawP90 > 1e-6
      ? Math.max(1.6, Math.min(8, (desiredRadius / rawP90) * densityBoost))
      : 1.6;
    const center = transformedHotspots.get(hotspot.hotspotId)!;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const other of rawHotspots) {
      if (other.hotspotId === hotspot.hotspotId) continue;
      nearestDistance = Math.min(nearestDistance, distance(center, transformedHotspots.get(other.hotspotId)!));
      yield;
    }
    // Never worsen existing overlap to satisfy a cosmetic minimum expansion.
    // Coincident real centers remain coincident; no random terminal jitter.
    const neighbourLimit = rawP90 > 1e-6 && Number.isFinite(nearestDistance)
      ? Math.max(1, nearestDistance * 0.42 / rawP90)
      : requestedScale;
    const scale = Math.min(requestedScale, neighbourLimit);
    if (scale < requestedScale) neighbourConstrainedHotspotCount += 1;
    localScaleByHotspot.set(hotspot.hotspotId, scale);
    yield;
  }
  const localScales = Array.from(localScaleByHotspot.values());
  return {
    version: GALAXY_BIRTH_PRESENTATION_TRANSFORM_VERSION,
    mode: "presentation-expanded",
    center: clonePosition(center),
    globalScale,
    localScaleByHotspot,
    rawHotspotPositionById,
    hotspotPositionById: transformedHotspots,
    localScaleMin: localScales.length > 0 ? Math.min(...localScales) : 1,
    localScaleMax: localScales.length > 0 ? Math.max(...localScales) : 1,
    sourceCoordinateFingerprint: yield* fingerprintStateSteps(state),
    neighbourConstrainedHotspotCount,
  };
}

// Quickselect avoids an indivisible Array.sort on a dense (potentially 6K-paper)
// hotspot. This mutates only the temporary distances, never the source entities.
function* percentileSteps(values: number[], ratio: number): Generator<void, number> {
  if (values.length === 0) return 0;
  const rank = Math.min(values.length - 1, Math.max(0, Math.ceil(values.length * ratio) - 1));
  let left = 0;
  let right = values.length - 1;
  let work = 0;
  while (left < right) {
    const pivot = values[(left + right) >>> 1]!;
    let low = left;
    let high = right;
    while (low <= high) {
      while (values[low]! < pivot) { low += 1; if (++work % 32 === 0) yield; }
      while (values[high]! > pivot) { high -= 1; if (++work % 32 === 0) yield; }
      if (low <= high) {
        [values[low], values[high]] = [values[high]!, values[low]!];
        low += 1;
        high -= 1;
        if (++work % 32 === 0) yield;
      }
    }
    if (rank <= high) right = high;
    else if (rank >= low) left = low;
    else break;
    yield;
  }
  return values[rank] ?? 0;
}

/** Existing synchronous callers retain exactly the same deterministic result. */
export function createGalaxyBirthPresentationTransform(
  state: GalaxyBirthVisualStateV1,
): GalaxyBirthPresentationTransformV1 {
  const steps = createGalaxyBirthPresentationTransformSteps(state);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

export function transformGalaxyBirthHotspotPosition(
  transform: GalaxyBirthPresentationTransformV1,
  hotspotId: string,
  rawPosition: GalaxyBirthPosition,
) {
  return clonePosition(transform.hotspotPositionById.get(hotspotId) ?? rawPosition);
}

export function transformGalaxyBirthPaperPosition(
  transform: GalaxyBirthPresentationTransformV1,
  _hotspotId: string | undefined,
  rawPosition: GalaxyBirthPosition,
) {
  return {
    x: transform.center.x + (rawPosition.x - transform.center.x) * transform.globalScale,
    y: transform.center.y + (rawPosition.y - transform.center.y) * transform.globalScale,
    z: transform.center.z + (rawPosition.z - transform.center.z) * transform.globalScale,
  };
}

export function transformGalaxyBirthPaperPositionFromCenters(
  transform: GalaxyBirthPresentationTransformV1,
  hotspotId: string | undefined,
  rawPosition: GalaxyBirthPosition,
  rawHotspotPosition = hotspotId
    ? transform.rawHotspotPositionById.get(hotspotId)
    : undefined,
) {
  if (!hotspotId || !rawHotspotPosition) {
    return transformGalaxyBirthPaperPosition(transform, undefined, rawPosition);
  }
  const transformedHotspot = transform.hotspotPositionById.get(hotspotId);
  if (!transformedHotspot) {
    return transformGalaxyBirthPaperPosition(transform, undefined, rawPosition);
  }
  const localScale = transform.localScaleByHotspot.get(hotspotId) ?? 1;
  return {
    x: transformedHotspot.x + (rawPosition.x - rawHotspotPosition.x) * localScale,
    y: transformedHotspot.y + (rawPosition.y - rawHotspotPosition.y) * localScale,
    z: transformedHotspot.z + (rawPosition.z - rawHotspotPosition.z) * localScale,
  };
}
