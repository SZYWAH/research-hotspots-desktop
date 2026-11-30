import type { App17GalaxyPayload } from "../types.ts";
import {
  galaxyBirthRunKey,
  type GalaxyBirthPosition,
  type GalaxyBirthVisualStateV1,
} from "./galaxyBirthVisualState.ts";
import {
  createGalaxyBirthPresentationTransform,
  createGalaxyBirthPresentationTransformSteps,
  transformGalaxyBirthHotspotPosition,
  transformGalaxyBirthPaperPositionFromCenters,
  type GalaxyBirthPresentationTransformV1,
} from "./galaxyBirthPresentationTransform.ts";

export const GALAXY_BIRTH_CANVAS_STATE_VERSION = "sidera-galaxy-birth-canvas-v1";
export const GALAXY_BIRTH_COORDINATE_SCALE = 0.0047;
export const GALAXY_BIRTH_HANDOFF_MS = 320;
export const GALAXY_BIRTH_FINAL_SETTLE_MAX_MS = 4_000;
export const GALAXY_BIRTH_ALLOWED_LINEAGE = new Set([
  "identity",
  "equivalent",
  "continuation",
]);

export type GalaxyBirthCanvasPaperFrame = {
  paperId: string;
  particleIndex: number;
  hotspotId: string;
  position: GalaxyBirthPosition;
  color: string;
  alpha: number;
  size: number;
  embeddingState: string;
  formal: boolean;
  representative: boolean;
  previewMember: boolean;
  densityAlpha: number;
  velocity: GalaxyBirthPosition;
  targetPosition?: GalaxyBirthPosition;
};

export type GalaxyBirthCanvasHotspotFrame = {
  hotspotId: string;
  position: GalaxyBirthPosition;
  color: string;
  alpha: number;
  size: number;
};

export type GalaxyBirthCanvasLineageFrame = {
  key: string;
  relationType: string;
  from: GalaxyBirthPosition;
  to: GalaxyBirthPosition;
};

type MutablePaperSlot = GalaxyBirthCanvasPaperFrame & {
  sourcePosition?: GalaxyBirthPosition;
  target: GalaxyBirthPosition;
  finalTarget: GalaxyBirthPosition;
  velocity: GalaxyBirthPosition;
  pathStart: GalaxyBirthPosition;
  pathControlA: GalaxyBirthPosition;
  pathControlB: GalaxyBirthPosition;
  pathStartedAtMs: number;
  pathDurationMs: number;
  targetAlpha: number;
  targetSize: number;
  targetColor: string;
  settledAlpha: number;
  visibleAtMs: number;
  condensationDurationMs: number;
  detailVisible: boolean;
  baseAlpha: number;
  motionSettled: boolean;
};

export type GalaxyBirthCanvasDiagnostics = {
  rendererCount: 1;
  canvasCount: 1;
  rafOwnerCount: 1;
  paperPointsCount: 1;
  capacity: number;
  visiblePaperCount: number;
  visibleHotspotCount: number;
  lineageCount: number;
  identityReplacementCount: number;
  slotConflictCount: number;
  ignoredLineageCount: number;
  appendedFormalPaperCount: number;
  handoffState: "preview" | "loading" | "transitioning" | "complete" | "failed" | "not-applicable";
  handoffSnapshotId: string;
  handoffError: string;
  layoutCheckpointId: number;
  layoutProcessed: number;
  layoutTotal: number;
  layoutProvisional: boolean;
  positionP95WorldError: number;
  positionP95WorldSpeed: number;
  firstFrameJumpCount: number;
  presentationMode: "presentation-expanded" | "semantic" | "artistic-spiral" | "artistic-morphology" | "artistic-galaxy";
  presentationGlobalScale: number;
  presentationLocalScaleMin: number;
  presentationLocalScaleMax: number;
  sourceCoordinateFingerprint: string;
  interpolationMode: "presentation-interpolation";
  handoffPreparationMs: number;
  handoffPreparationMaxSliceMs: number;
  handoffPreparationSlices: number;
  handoffPreparationWorkMs: number;
  handoffPreparationOverBudgetSlices: number;
  handoffPreparationMaxSliceStage: string;
  settledReason: string;
};

export type GalaxyBirthCanvasRegistry = {
  presentationAdapter?: GalaxyBirthPresentationAdapter;
  version: typeof GALAXY_BIRTH_CANVAS_STATE_VERSION;
  runKey: string;
  capacity: number;
  slots: Array<MutablePaperSlot | null>;
  paperIndexById: Map<string, number>;
  hotspots: Map<string, GalaxyBirthCanvasHotspotFrame>;
  lineage: GalaxyBirthCanvasLineageFrame[];
  sequence: number;
  stage: string;
  status: string;
  temporary: boolean;
  recoveredFromBackend: boolean;
  motionFrozen: boolean;
  motionDurationMs: number;
  startedAtMs: number;
  handoffStartedAtMs: number;
  nextFreeSlot: number;
  renderPapers: MutablePaperSlot[];
  lastMetricsAtMs: number;
  reservedPreviewIndices: Set<number>;
  reservedPreviewIndexById: Map<string, number>;
  preparedPresentation: { checkpointId: number; transform: GalaxyBirthPresentationTransformV1 } | null;
  presentationTransform: GalaxyBirthPresentationTransformV1;
  diagnostics: GalaxyBirthCanvasDiagnostics;
};

/** Opt-in presentation only. The authoritative state/payload always stay raw. */
export type GalaxyBirthPresentationAdapter = {
  mode: "semantic" | "artistic-spiral" | "artistic-morphology" | "artistic-galaxy";
  sourceFingerprint: string;
  paper: (paperId: string, hotspotId: string, raw: GalaxyBirthPosition) => GalaxyBirthPosition;
  hotspot: (hotspotId: string, raw: GalaxyBirthPosition) => GalaxyBirthPosition;
  birth: (paperId: string) => GalaxyBirthPosition;
};

function clonePosition(position: GalaxyBirthPosition): GalaxyBirthPosition {
  return { x: position.x, y: position.y, z: position.z };
}

function scaled(position: GalaxyBirthPosition): GalaxyBirthPosition {
  return {
    x: position.x * GALAXY_BIRTH_COORDINATE_SCALE,
    y: position.y * GALAXY_BIRTH_COORDINATE_SCALE,
    z: position.z * GALAXY_BIRTH_COORDINATE_SCALE,
  };
}

function hashUnit(value: string, salt = 0) {
  let hash = (2166136261 ^ salt) >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash / 0xffffffff;
}

function hotspotColor(hotspotId: string) {
  const hue = Math.round(188 + hashUnit(hotspotId, 0x9e3779b9) * 92);
  return `hsl(${hue} 34% 70%)`;
}

function paperHotspotTint(hotspotId: string) {
  const hue = Math.round(188 + hashUnit(hotspotId, 0x9e3779b9) * 92);
  return `hsl(${hue} 16% 88%)`;
}

function previewPaperStyle(embeddingState: string, assigned: boolean) {
  const normalized = embeddingState.toLowerCase();
  if (normalized.includes("cache")) {
    return { color: "#e8f3fb", alpha: assigned ? 0.8 : 0.64, size: 2.5 };
  }
  if (normalized.includes("infer") || normalized.includes("new")) {
    return { color: "#fff0df", alpha: assigned ? 0.82 : 0.66, size: 2.58 };
  }
  return { color: "#dce4ed", alpha: 0.24, size: 2.05 };
}

function initialPaperPosition(
  position: GalaxyBirthPosition,
  paperId: string,
  hotspotId = "",
) {
  const cloudKey = hotspotId || paperId;
  const azimuth = hashUnit(cloudKey, 0x9e3779b9) * Math.PI * 2;
  const elevation = hashUnit(cloudKey, 0x85ebca6b) * 1.4 - 0.7;
  const cloudRadius = 0.78 + hashUnit(cloudKey, 0xc2b2ae35) * 0.5;
  const planar = Math.cos(elevation) * cloudRadius;
  const cloud = {
    x: Math.cos(azimuth) * planar,
    y: Math.sin(elevation) * cloudRadius,
    z: Math.sin(azimuth) * planar,
  };
  return {
    x: cloud.x + position.x * 0.78,
    y: cloud.y + position.y * 0.78,
    z: cloud.z + position.z * 0.78,
  };
}

function positionDistance(left: GalaxyBirthPosition, right: GalaxyBirthPosition) {
  return Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z);
}

function bezierPoint(
  start: GalaxyBirthPosition,
  controlA: GalaxyBirthPosition,
  controlB: GalaxyBirthPosition,
  end: GalaxyBirthPosition,
  progress: number,
) {
  const t = Math.max(0, Math.min(1, progress));
  const inverse = 1 - t;
  return {
    x: inverse ** 3 * start.x + 3 * inverse ** 2 * t * controlA.x + 3 * inverse * t ** 2 * controlB.x + t ** 3 * end.x,
    y: inverse ** 3 * start.y + 3 * inverse ** 2 * t * controlA.y + 3 * inverse * t ** 2 * controlB.y + t ** 3 * end.y,
    z: inverse ** 3 * start.z + 3 * inverse ** 2 * t * controlA.z + 3 * inverse * t ** 2 * controlB.z + t ** 3 * end.z,
  };
}

function pathControls(
  paperId: string,
  start: GalaxyBirthPosition,
  end: GalaxyBirthPosition,
  hotspotCenter: GalaxyBirthPosition,
) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const distanceToTarget = Math.max(1e-5, Math.hypot(dx, dy, dz));
  const seedAngle = hashUnit(paperId, 0x27d4eb2f) * Math.PI * 2;
  const tangentMagnitude = Math.min(0.34, distanceToTarget * 0.14);
  const tangent = {
    x: Math.cos(seedAngle) * tangentMagnitude,
    y: Math.sin(seedAngle) * tangentMagnitude,
    z: (hashUnit(paperId, 0x165667b1) - 0.5) * tangentMagnitude,
  };
  return {
    controlA: {
      x: start.x + (hotspotCenter.x - start.x) * 0.34 + tangent.x,
      y: start.y + (hotspotCenter.y - start.y) * 0.34 + tangent.y,
      z: start.z + (hotspotCenter.z - start.z) * 0.34 + tangent.z,
    },
    controlB: {
      x: hotspotCenter.x + (end.x - hotspotCenter.x) * 0.58 + tangent.x * 0.24,
      y: hotspotCenter.y + (end.y - hotspotCenter.y) * 0.58 + tangent.y * 0.24,
      z: hotspotCenter.z + (end.z - hotspotCenter.z) * 0.58 + tangent.z * 0.24,
    },
  };
}

function firstFreeSlot(registry: GalaxyBirthCanvasRegistry) {
  for (let index = registry.nextFreeSlot; index < registry.slots.length; index += 1) {
    if (!registry.slots[index] && !registry.reservedPreviewIndices.has(index)) {
      registry.nextFreeSlot = index;
      return index;
    }
  }
  return -1;
}

function resolvePaperIndex(
  registry: GalaxyBirthCanvasRegistry,
  paperId: string,
  requestedIndex: number,
) {
  const existing = registry.paperIndexById.get(paperId);
  if (existing !== undefined) return existing;
  if (requestedIndex >= 0 && requestedIndex < registry.capacity && !registry.slots[requestedIndex]) {
    return requestedIndex;
  }
  if (requestedIndex >= 0 && requestedIndex < registry.capacity) {
    registry.diagnostics.slotConflictCount += 1;
  }
  return firstFreeSlot(registry);
}

export function createGalaxyBirthCanvasRegistry(
  state: GalaxyBirthVisualStateV1,
  nowMs = 0,
  options: { hydrateLatest?: boolean; reduceMotion?: boolean; presentationAdapter?: GalaxyBirthPresentationAdapter } = {},
): GalaxyBirthCanvasRegistry {
  const capacity = Math.max(state.counts.paperTotal, state.papers.length, 1);
  const presentationTransform = createGalaxyBirthPresentationTransform(state);
  const registry: GalaxyBirthCanvasRegistry = {
    presentationAdapter: options.presentationAdapter,
    version: GALAXY_BIRTH_CANVAS_STATE_VERSION,
    runKey: galaxyBirthRunKey(state.runKey),
    capacity,
    slots: Array.from({ length: capacity }, () => null),
    paperIndexById: new Map(),
    hotspots: new Map(),
    lineage: [],
    sequence: 0,
    stage: state.stage,
    status: state.status,
    temporary: state.temporary,
    recoveredFromBackend: state.recoveredFromBackend,
    motionFrozen: false,
    motionDurationMs: 4_000,
    startedAtMs: nowMs,
    handoffStartedAtMs: 0,
    nextFreeSlot: 0,
    renderPapers: [],
    lastMetricsAtMs: Number.NEGATIVE_INFINITY,
    reservedPreviewIndices: new Set(),
    reservedPreviewIndexById: new Map(),
    preparedPresentation: null,
    presentationTransform,
    diagnostics: {
      rendererCount: 1,
      canvasCount: 1,
      rafOwnerCount: 1,
      paperPointsCount: 1,
      capacity,
      visiblePaperCount: 0,
      visibleHotspotCount: 0,
      lineageCount: 0,
      identityReplacementCount: 0,
      slotConflictCount: 0,
      ignoredLineageCount: 0,
      appendedFormalPaperCount: 0,
      handoffState: state.handoffReady ? "loading" : "preview",
      handoffSnapshotId: "",
      handoffError: "",
      layoutCheckpointId: state.layoutCheckpoint?.id ?? 0,
      layoutProcessed: state.layoutCheckpoint?.processed ?? 0,
      layoutTotal: state.layoutCheckpoint?.total ?? state.counts.paperTotal,
      layoutProvisional: state.layoutCheckpoint?.provisional ?? true,
      positionP95WorldError: 0,
      positionP95WorldSpeed: 0,
      firstFrameJumpCount: 0,
      presentationMode: "presentation-expanded",
      presentationGlobalScale: presentationTransform.globalScale,
      presentationLocalScaleMin: presentationTransform.localScaleMin,
      presentationLocalScaleMax: presentationTransform.localScaleMax,
      sourceCoordinateFingerprint: presentationTransform.sourceCoordinateFingerprint,
      interpolationMode: "presentation-interpolation",
      handoffPreparationMs: 0,
      handoffPreparationMaxSliceMs: 0,
      handoffPreparationSlices: 0,
      handoffPreparationWorkMs: 0,
      handoffPreparationOverBudgetSlices: 0,
      handoffPreparationMaxSliceStage: "",
      settledReason: "",
    },
  };
  reconcileGalaxyBirthPreview(registry, state, {
    immediate: Boolean(options.hydrateLatest || options.reduceMotion),
    nowMs,
  });
  return registry;
}

export function reconcileGalaxyBirthPreview(
  registry: GalaxyBirthCanvasRegistry,
  state: GalaxyBirthVisualStateV1,
  options: { immediate?: boolean; nowMs?: number; motionDurationMs?: number } = {},
) {
  if (registry.runKey !== galaxyBirthRunKey(state.runKey)) return false;
  if (state.sequence < registry.sequence) return false;
  const immediate = Boolean(options.immediate);
  const nowMs = options.nowMs ?? 0;
  if (options.motionDurationMs && Number.isFinite(options.motionDurationMs)) {
    registry.motionDurationMs = Math.max(1_200, Math.min(32_000, options.motionDurationMs));
  }
  const incomingCheckpoint = state.layoutCheckpoint?.id ?? 0;
  const newLayout = incomingCheckpoint !== registry.diagnostics.layoutCheckpointId
    || (registry.presentationTransform.hotspotPositionById.size === 0
      && state.hotspots.some((hotspot) => hotspot.targetPosition));
  // A count/name/commit update for the same checkpoint must not recompute the
  // scale and consequently restart every paper's path.
  const presentationTransform = newLayout
    ? registry.preparedPresentation?.checkpointId === incomingCheckpoint
      ? registry.preparedPresentation.transform
      : createGalaxyBirthPresentationTransform(state)
    : registry.presentationTransform;
  registry.presentationTransform = presentationTransform;
  registry.diagnostics.presentationGlobalScale = presentationTransform.globalScale;
  registry.diagnostics.presentationLocalScaleMin = presentationTransform.localScaleMin;
  registry.diagnostics.presentationLocalScaleMax = presentationTransform.localScaleMax;
  registry.diagnostics.sourceCoordinateFingerprint = presentationTransform.sourceCoordinateFingerprint;
  if (registry.presentationAdapter) {
    registry.diagnostics.presentationMode = registry.presentationAdapter.mode;
    registry.diagnostics.presentationGlobalScale = 1;
    registry.diagnostics.presentationLocalScaleMin = 1;
    registry.diagnostics.presentationLocalScaleMax = 1;
    registry.diagnostics.sourceCoordinateFingerprint = registry.presentationAdapter.sourceFingerprint;
  }
  registry.sequence = state.sequence;
  registry.stage = state.stage;
  registry.status = state.status;
  registry.temporary = state.temporary;
  registry.recoveredFromBackend = state.recoveredFromBackend;
  registry.motionFrozen = state.terminal && !state.handoffReady;
  if (registry.motionFrozen && registry.paperIndexById.size > 0) return true;
  registry.diagnostics.layoutCheckpointId = state.layoutCheckpoint?.id ?? registry.diagnostics.layoutCheckpointId;
  registry.diagnostics.layoutProcessed = state.layoutCheckpoint?.processed ?? registry.diagnostics.layoutProcessed;
  registry.diagnostics.layoutTotal = state.layoutCheckpoint?.total ?? registry.diagnostics.layoutTotal;
  registry.diagnostics.layoutProvisional = state.layoutCheckpoint?.provisional ?? registry.diagnostics.layoutProvisional;

  const rawHotspotPositionById = presentationTransform.rawHotspotPositionById;
  const worldHotspotPositionById = new Map<string, GalaxyBirthPosition>();
  for (const hotspot of state.hotspots) {
    if (!hotspot.targetPosition) continue;
    worldHotspotPositionById.set(
      hotspot.hotspotId,
      scaled(registry.presentationAdapter ? registry.presentationAdapter.hotspot(hotspot.hotspotId, hotspot.targetPosition) : transformGalaxyBirthHotspotPosition(
        presentationTransform,
        hotspot.hotspotId,
        hotspot.targetPosition,
      )),
    );
  }

  for (const paper of state.papers) {
    const particleIndex = resolvePaperIndex(registry, paper.paperId, paper.particleIndex);
    if (particleIndex < 0) continue;
    const existing = registry.slots[particleIndex];
    if (existing && existing.paperId !== paper.paperId) {
      registry.diagnostics.identityReplacementCount += 1;
      continue;
    }
    const assigned = Boolean(paper.hotspotId);
    const style = previewPaperStyle(paper.embeddingState, assigned);
    if (registry.presentationAdapter) {
      // Neutral completed-data replay must not impersonate cache/inference history.
      // Stable radiance variation is presentation only, not scientific importance.
      const radiance = hashUnit(paper.paperId, 0x72ad3521);
      style.alpha = 0.58 + radiance * 0.30;
      style.size = 2.35 + radiance * 0.70;
    }
    const initial = registry.presentationAdapter?.birth(paper.paperId)
      ?? initialPaperPosition(paper.initialPosition, paper.paperId, paper.hotspotId);
    const target = paper.targetPosition
      ? scaled(registry.presentationAdapter
        ? registry.presentationAdapter.paper(paper.paperId, paper.hotspotId ?? "", paper.targetPosition)
        : transformGalaxyBirthPaperPositionFromCenters(
          presentationTransform,
          paper.hotspotId,
          paper.targetPosition,
          paper.hotspotId ? rawHotspotPositionById.get(paper.hotspotId) : undefined,
        ))
      : initial;
    const hotspotCenter = paper.hotspotId
      ? worldHotspotPositionById.get(paper.hotspotId) ?? target
      : target;
    if (!existing) {
      const controls = pathControls(paper.paperId, initial, target, hotspotCenter);
      const created: MutablePaperSlot = {
        sourcePosition: paper.targetPosition && clonePosition(paper.targetPosition),
        paperId: paper.paperId,
        particleIndex,
        hotspotId: paper.hotspotId ?? "",
        position: clonePosition(immediate ? target : initial),
        target: clonePosition(immediate ? target : initial),
        finalTarget: clonePosition(target),
        velocity: { x: 0, y: 0, z: 0 },
        pathStart: clonePosition(initial),
        pathControlA: controls.controlA,
        pathControlB: controls.controlB,
        pathStartedAtMs: paper.targetPosition && !immediate ? nowMs : 0,
        pathDurationMs: paper.targetPosition && !immediate ? registry.motionDurationMs : 0,
        color: style.color,
        targetColor: style.color,
        alpha: immediate ? style.alpha : 0,
        baseAlpha: immediate ? style.alpha : 0,
        targetAlpha: style.alpha,
        settledAlpha: style.alpha,
        size: style.size,
        targetSize: style.size,
        embeddingState: paper.embeddingState,
        formal: false,
        representative: paper.representative,
        previewMember: true,
        densityAlpha: 1,
        detailVisible: true,
        motionSettled: immediate || !paper.targetPosition,
        visibleAtMs: immediate
          ? 0
          : Math.max(nowMs, registry.startedAtMs + (registry.presentationAdapter ? 4_000 : 2_400))
            + hashUnit(paper.paperId, 0x27d4eb2f) * 350,
        condensationDurationMs: 4_500 + hashUnit(paper.paperId, 0x165667b1) * 2_000,
      };
      registry.slots[particleIndex] = created;
      registry.renderPapers.push(created);
      registry.paperIndexById.set(paper.paperId, particleIndex);
    } else {
      if (paper.targetPosition) existing.sourcePosition = clonePosition(paper.targetPosition);
      if (!existing.previewMember) {
        // A final payload may have been prepared ahead of this visual anchor.
        // The authoritative preview reserved its slot, but it was still hidden.
        existing.previewMember = true;
        existing.detailVisible = true;
        existing.position = clonePosition(immediate ? target : initial);
        existing.target = clonePosition(existing.position);
        existing.finalTarget = clonePosition(initial);
        existing.motionSettled = false;
        existing.alpha = 0;
        existing.baseAlpha = 0;
        existing.densityAlpha = 1;
        existing.visibleAtMs = nowMs + hashUnit(paper.paperId, 0x27d4eb2f) * 350;
      }
      existing.hotspotId = paper.hotspotId ?? existing.hotspotId;
      existing.embeddingState = paper.embeddingState;
      existing.representative ||= paper.representative;
      if (positionDistance(existing.finalTarget, target) > 1e-6) {
        const controls = pathControls(paper.paperId, existing.position, target, hotspotCenter);
        existing.pathStart = clonePosition(existing.position);
        existing.pathControlA = controls.controlA;
        existing.pathControlB = controls.controlB;
        existing.pathStartedAtMs = nowMs;
        existing.pathDurationMs = registry.motionDurationMs;
        existing.finalTarget = clonePosition(target);
        existing.motionSettled = false;
      }
      existing.settledAlpha = style.alpha;
      existing.targetAlpha = style.alpha;
      existing.targetSize = style.size;
      existing.targetColor = assigned && paper.hotspotId && paper.targetPosition
        ? paperHotspotTint(paper.hotspotId)
        : style.color;
      if (!paper.targetPosition) existing.color = style.color;
      if (immediate) {
        existing.position = clonePosition(target);
        existing.target = clonePosition(target);
        existing.finalTarget = clonePosition(target);
        existing.velocity = { x: 0, y: 0, z: 0 };
        existing.motionSettled = true;
        existing.pathStartedAtMs = 0;
        existing.pathDurationMs = 0;
        existing.alpha = existing.targetAlpha;
        existing.baseAlpha = existing.targetAlpha;
        existing.size = existing.targetSize;
        existing.color = existing.targetColor;
      }
    }
  }

  registry.hotspots.clear();
  for (const hotspot of state.hotspots) {
    if (!hotspot.targetPosition) continue;
    registry.hotspots.set(hotspot.hotspotId, {
      hotspotId: hotspot.hotspotId,
      position: clonePosition(worldHotspotPositionById.get(hotspot.hotspotId)!),
      color: hotspotColor(hotspot.hotspotId),
      alpha: 0.82,
      size: Math.min(38, 14 + Math.log1p(Math.max(1, hotspot.paperCount)) * 4),
    });
  }

  registry.diagnostics.ignoredLineageCount = 0;
  registry.lineage = state.lineage.flatMap((item) => {
    if (!GALAXY_BIRTH_ALLOWED_LINEAGE.has(item.relationType)) {
      registry.diagnostics.ignoredLineageCount += 1;
      return [];
    }
    const from = registry.hotspots.get(item.fromHotspotId);
    const to = registry.hotspots.get(item.toHotspotId);
    if (!from || !to) return [];
    return [{
      key: item.key,
      relationType: item.relationType,
      from: clonePosition(from.position),
      to: clonePosition(to.position),
    }];
  });
  registry.diagnostics.visiblePaperCount = registry.slots.reduce((sum, slot) => sum + Number(Boolean(slot && slot.alpha > 0.01)), 0);
  registry.diagnostics.visibleHotspotCount = registry.hotspots.size;
  registry.diagnostics.lineageCount = registry.lineage.length;
  if (state.handoffReady && registry.diagnostics.handoffState === "preview") {
    registry.diagnostics.handoffState = "loading";
  }
  return true;
}

function formalPaperIndex(
  registry: GalaxyBirthCanvasRegistry,
  paper: App17GalaxyPayload["papers"][number],
) {
  const existing = registry.paperIndexById.get(paper.rawPaperId)
    ?? registry.paperIndexById.get(paper.scopedPaperId);
  if (existing !== undefined) return existing;
  const reserved = registry.reservedPreviewIndexById.get(paper.rawPaperId)
    ?? registry.reservedPreviewIndexById.get(paper.scopedPaperId);
  if (reserved !== undefined && !registry.slots[reserved]) return reserved;
  return firstFreeSlot(registry);
}

export type GalaxyBirthPreparedHandoff = {
  runKey: string;
  snapshotId: string;
  registry: GalaxyBirthCanvasRegistry;
  transform: GalaxyBirthPresentationTransformV1;
  updates: Array<{ index: number; hotspotId: string; color: string; size: number }>;
  appended: number;
  complete: boolean;
};

export function isGalaxyBirthPreviewCompleteForHandoff(state: GalaxyBirthVisualStateV1) {
  return state.papers.length >= state.counts.visiblePapers
    && state.hotspots.length >= state.counts.protoHotspots;
}

function* createHandoffPreparationSteps(
  registry: GalaxyBirthCanvasRegistry,
  state: GalaxyBirthVisualStateV1,
  payload: App17GalaxyPayload,
): Generator<string, GalaxyBirthPreparedHandoff | null> {
  if (registry.runKey !== galaxyBirthRunKey(state.runKey)) return null;
  const snapshotId = state.snapshotId ?? "";
  if (!state.handoffReady || !snapshotId || payload.snapshotId !== snapshotId) {
    markGalaxyBirthHandoffFailure(registry, "正式载荷快照与当前建模运行不一致。");
    return null;
  }
  if (!isGalaxyBirthPreviewCompleteForHandoff(state)) {
    // A committed event may follow a lost paper batch. Unknown preview indices
    // cannot be reserved safely until the authoritative query fills the gap.
    registry.diagnostics.handoffState = "loading";
    registry.diagnostics.handoffError = "等待权威预览补全论文与热点实体，再准备正式交接。";
    return null;
  }
  // The narrative may still be playing an earlier sampled anchor. Reserve the
  // final preview's deterministic indices before appending any formal-only ID.
  for (const paper of state.papers) {
    registry.reservedPreviewIndices.add(paper.particleIndex);
    registry.reservedPreviewIndexById.set(paper.paperId, paper.particleIndex);
    yield "preview-reservation";
  }
  const checkpointId = state.layoutCheckpoint?.id ?? 0;
  let transform = registry.preparedPresentation?.checkpointId === checkpointId
    ? registry.preparedPresentation.transform
    : registry.diagnostics.layoutCheckpointId === checkpointId
      ? registry.presentationTransform
        : null;
  if (!transform) {
    const steps = createGalaxyBirthPresentationTransformSteps(state);
    let step = steps.next();
    while (!step.done) {
      yield "presentation-transform";
      step = steps.next();
    }
    // The animation may have reached this checkpoint while preparation yielded.
    // Prefer its already-installed transform instead of replacing the display.
    transform = registry.preparedPresentation?.checkpointId === checkpointId
      ? registry.preparedPresentation.transform
      : registry.diagnostics.layoutCheckpointId === checkpointId
        ? registry.presentationTransform
        : step.value;
  }
  // Recovery can provide a missing hotspot descriptor after its layouts. Add
  // missing centers from the exact formal payload without moving known ones.
  for (const hotspot of payload.hotspots) {
    yield "hotspot-centers";
    if (transform.rawHotspotPositionById.has(hotspot.id)) continue;
    const raw = { x: hotspot.x, y: hotspot.y, z: hotspot.z };
    if (![raw.x, raw.y, raw.z].every(Number.isFinite)) continue;
    transform.rawHotspotPositionById.set(hotspot.id, raw);
    transform.hotspotPositionById.set(hotspot.id, {
      x: transform.center.x + (raw.x - transform.center.x) * transform.globalScale,
      y: transform.center.y + (raw.y - transform.center.y) * transform.globalScale,
      z: transform.center.z + (raw.z - transform.center.z) * transform.globalScale,
    });
    transform.localScaleByHotspot.set(hotspot.id, 1);
    transform.localScaleMin = Math.min(transform.localScaleMin, 1);
  }
  // A same-checkpoint recovery may enrich membership after preparation starts.
  // Both the queued anchor and hidden formal slots share the first valid
  // transform for that checkpoint, rather than independently recomputing scale.
  registry.preparedPresentation = { checkpointId, transform };
  return {
    runKey: registry.runKey,
    snapshotId,
    registry,
    transform,
    updates: [],
    appended: 0,
    complete: false,
  };
}

type FormalHotspotStyle = { hotspot: App17GalaxyPayload["hotspots"][number]; color: string };

function prepareFormalPaper(
  prepared: GalaxyBirthPreparedHandoff,
  paper: App17GalaxyPayload["papers"][number],
  hotspotByTopic: Map<string, FormalHotspotStyle>,
) {
  const registry = prepared.registry;
  const index = formalPaperIndex(registry, paper);
  if (index < 0) return;
  const canonicalId = paper.rawPaperId || paper.scopedPaperId;
  const existing = registry.slots[index];
  const topicKey = `${paper.field}_${paper.topicId}`;
  const style = hotspotByTopic.get(topicKey);
  const hotspot = style?.hotspot;
  const targetColor = style?.color ?? paperHotspotTint(topicKey);
  const artRadiance = hashUnit(canonicalId, 0x72ad3521);
  const targetSize = registry.presentationAdapter ? 2.35 + artRadiance * 0.70
    : Math.max(1, Math.min(2.4, paper.size || 1.6));
  const formalAlpha = registry.presentationAdapter ? 0.58 + artRadiance * 0.30 : 0.62;
  if (existing) {
    if (existing.paperId !== paper.rawPaperId && existing.paperId !== paper.scopedPaperId) {
      registry.diagnostics.identityReplacementCount += 1;
      return;
    }
    prepared.updates.push({ index, hotspotId: hotspot?.id ?? existing.hotspotId, color: targetColor, size: targetSize });
  } else {
    const sourcePosition = { x: paper.x, y: paper.y, z: paper.z };
    const target = scaled(registry.presentationAdapter
      ? registry.presentationAdapter.paper(canonicalId, hotspot?.id ?? "", sourcePosition)
      : transformGalaxyBirthPaperPositionFromCenters(
      prepared.transform, hotspot?.id, { x: paper.x, y: paper.y, z: paper.z },
    ));
    // Allocate once into the existing buffer while the preview keeps playing.
    // Formal-only papers remain hidden until the density selector admits them.
    const created: MutablePaperSlot = {
      sourcePosition,
      paperId: canonicalId,
      particleIndex: index,
      hotspotId: hotspot?.id ?? "",
        // Only position/velocity are mutated in-place. Path/target objects are
        // replaced on a future preview update, so hidden stationary slots share
        // their immutable endpoint and avoid five allocations per formal paper.
        position: clonePosition(target), target, finalTarget: target,
      velocity: { x: 0, y: 0, z: 0 },
        pathStart: target, pathControlA: target, pathControlB: target,
      pathStartedAtMs: 0, pathDurationMs: 0,
      color: targetColor, targetColor,
      alpha: 0, baseAlpha: formalAlpha, targetAlpha: 0, settledAlpha: formalAlpha,
        densityAlpha: 0, detailVisible: false,
        motionSettled: true,
      size: targetSize, targetSize,
      embeddingState: "formal", formal: true,
      representative: false, previewMember: false,
      visibleAtMs: 0, condensationDurationMs: 1,
    };
    registry.slots[index] = created;
    registry.renderPapers.push(created);
    // Preparation may run ahead of the visual anchor: late representative
    // papers are allocated into reserved preview slots before they are shown.
    // They are still preview entities, not newly appended formal-only papers.
    if (!registry.reservedPreviewIndices.has(index)) prepared.appended += 1;
  }
  if (paper.rawPaperId) registry.paperIndexById.set(paper.rawPaperId, index);
  if (paper.scopedPaperId) registry.paperIndexById.set(paper.scopedPaperId, index);
}

function* prepareHandoffSteps(
  registry: GalaxyBirthCanvasRegistry,
  state: GalaxyBirthVisualStateV1,
  payload: App17GalaxyPayload,
): Generator<string, GalaxyBirthPreparedHandoff | null> {
  const prepared = yield* createHandoffPreparationSteps(registry, state, payload);
  if (!prepared) return null;
  const hotspotByTopic = new Map<string, FormalHotspotStyle>();
  for (const hotspot of payload.hotspots) {
    hotspotByTopic.set(`${hotspot.field}_${hotspot.topicId}`, { hotspot, color: paperHotspotTint(hotspot.id) });
    yield "hotspot-styles";
  }
  for (const paper of payload.papers) {
    prepareFormalPaper(prepared, paper, hotspotByTopic);
    yield "formal-papers";
  }
  prepared.complete = true;
  return prepared;
}

function yieldHandoffPreparation() {
  const scheduler = (globalThis as typeof globalThis & { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return scheduler?.yield ? scheduler.yield() : new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** Prepare identities and hidden formal slots cooperatively, ahead of convergence. */
export async function prepareGalaxyBirthHandoff(
  registry: GalaxyBirthCanvasRegistry,
  state: GalaxyBirthVisualStateV1,
  payload: App17GalaxyPayload,
  options: {
    now?: () => number;
    yieldControl?: () => Promise<void>;
    budgetMs?: number;
    isCurrent?: () => boolean;
  } = {},
): Promise<GalaxyBirthPreparedHandoff | null> {
  const now = options.now ?? (() => performance.now());
  const yieldControl = options.yieldControl ?? yieldHandoffPreparation;
  const budgetMs = Math.max(0.25, Math.min(4, options.budgetMs ?? 4));
  // Stop work well before the 4ms observed limit: allocation/GC and the next
  // indivisible operation need headroom. The entity cap also works with coarse
  // browser clocks. Actual overruns are recorded, never clamped out of metrics.
  const workBudgetMs = Math.min(1.2, budgetMs * 0.4);
  const maxUnitsPerSlice = 128;
  const started = now();
  const steps = prepareHandoffSteps(registry, state, payload);
  let sliceStarted = started;
  let maxSlice = 0;
  let slices = 1;
  let sliceUnits = 0;
  let workMs = 0;
  let overBudgetSlices = 0;
  let maxSliceStage = "validation";
  let currentStage = "validation";
  const recordSlice = () => {
    const elapsed = now() - sliceStarted;
    workMs += elapsed;
    if (elapsed > maxSlice) { maxSlice = elapsed; maxSliceStage = currentStage; }
    if (elapsed > budgetMs) overBudgetSlices += 1;
    registry.diagnostics.handoffPreparationMs = now() - started;
    registry.diagnostics.handoffPreparationWorkMs = workMs;
    registry.diagnostics.handoffPreparationMaxSliceMs = maxSlice;
    registry.diagnostics.handoffPreparationSlices = slices;
    registry.diagnostics.handoffPreparationOverBudgetSlices = overBudgetSlices;
    registry.diagnostics.handoffPreparationMaxSliceStage = maxSliceStage;
  };
  while (true) {
    if (options.isCurrent && !options.isCurrent()) { recordSlice(); return null; }
    const step = steps.next();
    if (step.done) { recordSlice(); return step.value; }
    currentStage = step.value;
    sliceUnits += 1;
    if (now() - sliceStarted >= workBudgetMs || sliceUnits >= maxUnitsPerSlice) {
      recordSlice();
      await yieldControl();
      sliceStarted = now();
      slices += 1;
      sliceUnits = 0;
    }
  }
}

/** No coordinate reset: preview identities and their settled display positions survive. */
export function finalizeGalaxyBirthHandoff(
  registry: GalaxyBirthCanvasRegistry,
  state: GalaxyBirthVisualStateV1,
  prepared: GalaxyBirthPreparedHandoff,
  nowMs: number,
) {
  if (!prepared.complete || prepared.registry !== registry || registry.runKey !== prepared.runKey
    || registry.runKey !== galaxyBirthRunKey(state.runKey)
    || !state.handoffReady || state.snapshotId !== prepared.snapshotId || registry.motionFrozen) return false;
  for (const update of prepared.updates) {
    const slot = registry.slots[update.index];
    if (!slot) continue;
    slot.targetColor = update.color;
    slot.targetSize = update.size;
    slot.formal = true;
    slot.hotspotId = update.hotspotId;
    // Keep the preview alpha as well as its transform; the style handoff must
    // not cause an all-library brightness step at the same location.
  }
  registry.temporary = false;
  registry.handoffStartedAtMs = nowMs;
  registry.diagnostics.appendedFormalPaperCount = prepared.appended;
  registry.diagnostics.handoffSnapshotId = prepared.snapshotId;
  registry.diagnostics.handoffError = "";
  registry.diagnostics.handoffState = "transitioning";
  return true;
}

/** Synchronous compatibility entry for small pure-state callers and audits. */
export function beginGalaxyBirthHandoff(
  registry: GalaxyBirthCanvasRegistry,
  state: GalaxyBirthVisualStateV1,
  payload: App17GalaxyPayload,
  nowMs: number,
) {
  const steps = prepareHandoffSteps(registry, state, payload);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value ? finalizeGalaxyBirthHandoff(registry, state, step.value, nowMs) : false;
}

/** Density selection owns opacity only; it never changes a paper's slot. */
export function setGalaxyBirthPaperDensity(
  registry: GalaxyBirthCanvasRegistry,
  alphaByPaperId: ReadonlyMap<string, number>,
  syncDisplayAlpha = false,
) {
  let changed = false;
  let visiblePaperCount = 0;
  for (const slot of registry.renderPapers) {
    const densityAlpha = Math.max(0, Math.min(1, alphaByPaperId.get(slot.paperId) ?? 0));
    const detailVisible = slot.previewMember || registry.diagnostics.handoffState === "complete"
      || registry.diagnostics.handoffState === "transitioning";
    if (slot.densityAlpha !== densityAlpha || slot.detailVisible !== detailVisible) changed = true;
    slot.densityAlpha = densityAlpha;
    slot.detailVisible = detailVisible;
    // Gate A selects after the final camera projection and before drawing.
    // Apply visibility immediately, without advancing condensation/motion/time.
    if (syncDisplayAlpha) {
      const alpha = detailVisible ? slot.baseAlpha * densityAlpha : 0;
      changed ||= slot.alpha !== alpha;
      slot.alpha = alpha;
      if (alpha > 0.01) visiblePaperCount += 1;
    }
  }
  if (syncDisplayAlpha) registry.diagnostics.visiblePaperCount = visiblePaperCount;
  return changed;
}

/** A layout toggle is not a new run/checkpoint: retain positions, velocity and slots. */
export function setGalaxyBirthPresentationAdapter(
  registry: GalaxyBirthCanvasRegistry,
  adapter: GalaxyBirthPresentationAdapter,
  nowMs: number,
  immediate = false,
) {
  if (registry.motionFrozen) return false;
  // Validate the entire new mapping before publishing it; a missing macro
  // hotspot must never leave a mixture of artistic and semantic coordinates.
  const hotspotTargets = new Map<string, GalaxyBirthPosition>();
  const paperTargets = new Map<string, GalaxyBirthPosition>();
  for (const hotspot of registry.hotspots.values()) {
    const raw = registry.presentationTransform.rawHotspotPositionById.get(hotspot.hotspotId);
    if (raw) hotspotTargets.set(hotspot.hotspotId, scaled(adapter.hotspot(hotspot.hotspotId, raw)));
  }
  for (const slot of registry.renderPapers) {
    if (slot.sourcePosition) paperTargets.set(slot.paperId, scaled(adapter.paper(slot.paperId, slot.hotspotId, slot.sourcePosition)));
  }
  registry.presentationAdapter = adapter;
  registry.diagnostics.presentationMode = adapter.mode;
  registry.diagnostics.sourceCoordinateFingerprint = adapter.sourceFingerprint;
  for (const hotspot of registry.hotspots.values()) {
    const target = hotspotTargets.get(hotspot.hotspotId);
    if (target) hotspot.position = target;
  }
  for (const slot of registry.renderPapers) {
    if (!slot.sourcePosition) continue;
    const target = paperTargets.get(slot.paperId)!;
    if (positionDistance(slot.finalTarget, target) < 1e-8) continue;
    const center = registry.hotspots.get(slot.hotspotId)?.position ?? target;
    const controls = pathControls(slot.paperId, slot.position, target, center);
    slot.pathStart = clonePosition(slot.position);
    slot.pathControlA = controls.controlA;
    slot.pathControlB = controls.controlB;
    slot.pathStartedAtMs = nowMs;
    slot.pathDurationMs = 1_200;
    slot.finalTarget = target;
    slot.motionSettled = false;
    if (immediate || !slot.detailVisible) {
      slot.position = clonePosition(target);
      slot.target = clonePosition(target);
      slot.velocity = { x: 0, y: 0, z: 0 };
      slot.pathDurationMs = 0;
      slot.motionSettled = true;
    }
  }
  return true;
}

export function markGalaxyBirthHandoffFailure(
  registry: GalaxyBirthCanvasRegistry,
  message: string,
) {
  registry.diagnostics.handoffState = "failed";
  registry.diagnostics.handoffError = message;
}

/** Explicit safe landing for skip/reduced-motion/settle-timeout, never polling. */
export function settleGalaxyBirthCanvas(registry: GalaxyBirthCanvasRegistry, reason: string) {
  if (registry.motionFrozen) return false;
  for (const slot of registry.renderPapers) {
    slot.position = clonePosition(slot.finalTarget);
    slot.target = clonePosition(slot.finalTarget);
    slot.velocity = { x: 0, y: 0, z: 0 };
    slot.motionSettled = true;
    slot.pathStartedAtMs = 0;
    slot.pathDurationMs = 0;
    slot.baseAlpha = slot.settledAlpha;
    slot.alpha = slot.detailVisible ? slot.settledAlpha * slot.densityAlpha : 0;
  }
  registry.diagnostics.positionP95WorldError = 0;
  registry.diagnostics.positionP95WorldSpeed = 0;
  registry.diagnostics.settledReason = reason;
  return true;
}

function approach(current: number, target: number, amount: number) {
  return Math.abs(target - current) <= 1e-5 ? target : current + (target - current) * amount;
}

export function advanceGalaxyBirthCanvas(
  registry: GalaxyBirthCanvasRegistry,
  deltaSeconds: number,
  nowMs: number,
  visualPaused: boolean,
) {
  if (visualPaused || registry.motionFrozen) return false;
  const dt = Math.max(0, Math.min(0.064, deltaSeconds));
  if (dt <= 0) return false;
  let changed = false;
  const durationSeconds = Math.max(1.2, registry.motionDurationMs / 1_000);
  const omega = Math.max(1.25, Math.min(4.2, 6 / durationSeconds));
  const maximumSpeed = Math.max(0.42, Math.min(1.8, 4.8 / durationSeconds));
  const maximumAcceleration = Math.max(0.8, Math.min(4.5, 9 / durationSeconds));
  const handoffProgress = registry.diagnostics.handoffState === "transitioning"
    ? Math.min(1, Math.max(0, (nowMs - registry.handoffStartedAtMs) / GALAXY_BIRTH_HANDOFF_MS))
    : 0;
  const movementSpeeds: number[] = [];
  const positionErrors: number[] = [];
  let settledMetricCount = 0;
  const collectMetrics = nowMs - registry.lastMetricsAtMs >= 100;
  const blend = 1 - Math.exp(-dt * (registry.diagnostics.handoffState === "transitioning" ? 12 : 3.2));
  let visiblePaperCount = 0;
  for (const slot of registry.renderPapers) {
    if (!slot.previewMember && slot.alpha === 0 && slot.densityAlpha === 0) continue;
    const previousX = slot.position.x;
    const previousY = slot.position.y;
    const previousZ = slot.position.z;
    const wasSettled = slot.motionSettled;
    if (!slot.motionSettled) {
      if (slot.pathStartedAtMs > 0 && slot.pathDurationMs > 0) {
        const rawPathProgress = Math.max(
          0,
          Math.min(1, (nowMs - slot.pathStartedAtMs) / slot.pathDurationMs),
        );
        const pathProgress = rawPathProgress * rawPathProgress * (3 - 2 * rawPathProgress);
        slot.target = bezierPoint(
          slot.pathStart,
          slot.pathControlA,
          slot.pathControlB,
          slot.finalTarget,
          pathProgress,
        );
        if (rawPathProgress >= 1) {
          slot.target = slot.finalTarget;
          slot.pathStartedAtMs = 0;
          slot.pathDurationMs = 0;
        }
      } else {
        slot.target = slot.finalTarget;
      }
      for (const axis of ["x", "y", "z"] as const) {
        const displacement = slot.position[axis] - slot.target[axis];
        const acceleration = Math.max(
          -maximumAcceleration,
          Math.min(maximumAcceleration, -2 * omega * slot.velocity[axis] - omega * omega * displacement),
        );
        slot.velocity[axis] += acceleration * dt;
        slot.velocity[axis] = Math.max(-maximumSpeed, Math.min(maximumSpeed, slot.velocity[axis]));
        const next = slot.position[axis] + slot.velocity[axis] * dt;
        if (next !== slot.position[axis]) changed = true;
        slot.position[axis] = next;
      }
      if (slot.pathDurationMs === 0
        && Math.abs(slot.position.x - slot.finalTarget.x) <= 1e-5
        && Math.abs(slot.position.y - slot.finalTarget.y) <= 1e-5
        && Math.abs(slot.position.z - slot.finalTarget.z) <= 1e-5
        && Math.abs(slot.velocity.x) <= 1e-5
        && Math.abs(slot.velocity.y) <= 1e-5
        && Math.abs(slot.velocity.z) <= 1e-5) {
        // A genuine safe landing, not a metrics shortcut: the stored position is
        // now exactly the transformed authoritative endpoint and velocity is zero.
        slot.position.x = slot.finalTarget.x;
        slot.position.y = slot.finalTarget.y;
        slot.position.z = slot.finalTarget.z;
        slot.velocity.x = 0;
        slot.velocity.y = 0;
        slot.velocity.z = 0;
        slot.motionSettled = true;
        changed = true;
      }
    }
    const condensationProgress = slot.visibleAtMs <= 0
      ? 1
      : Math.max(0, Math.min(1, (nowMs - slot.visibleAtMs) / Math.max(1, slot.condensationDurationMs)));
    const smoothCondensation = condensationProgress * condensationProgress * (3 - 2 * condensationProgress);
    slot.baseAlpha = approach(slot.baseAlpha, slot.settledAlpha * smoothCondensation, blend);
    slot.targetAlpha = slot.detailVisible ? slot.settledAlpha * smoothCondensation * slot.densityAlpha : 0;
    const nextAlpha = slot.detailVisible ? slot.baseAlpha * slot.densityAlpha : 0;
    const nextSize = approach(slot.size, slot.targetSize, blend);
    if (nextAlpha !== slot.alpha || nextSize !== slot.size) changed = true;
    slot.alpha = nextAlpha;
    slot.size = nextSize;
    if (slot.color !== slot.targetColor && (handoffProgress >= 1 || blend > 0.12)) {
      slot.color = slot.targetColor;
      changed = true;
    }
    if (slot.alpha > 0.01) visiblePaperCount += 1;
    if (collectMetrics) {
      if (wasSettled && slot.motionSettled) settledMetricCount += 1;
      else {
        movementSpeeds.push(Math.hypot(slot.position.x - previousX, slot.position.y - previousY,
          slot.position.z - previousZ) / Math.max(dt, 1e-6));
        positionErrors.push(positionDistance(slot.position, slot.finalTarget));
      }
    }
  }
  if (registry.diagnostics.handoffState === "transitioning" && handoffProgress >= 1) {
    registry.diagnostics.handoffState = "complete";
    changed = true;
  }
  if (collectMetrics) {
    positionErrors.sort((left, right) => left - right);
    const rank = Math.ceil((positionErrors.length + settledMetricCount) * 0.95) - 1 - settledMetricCount;
    registry.diagnostics.positionP95WorldError = rank >= 0 ? positionErrors[rank] ?? 0 : 0;
    movementSpeeds.sort((left, right) => left - right);
    registry.diagnostics.positionP95WorldSpeed = rank >= 0 ? movementSpeeds[rank] ?? 0 : 0;
    registry.lastMetricsAtMs = nowMs;
  }
  registry.diagnostics.visiblePaperCount = visiblePaperCount;
  return changed;
}

export function readGalaxyBirthCanvasFrame(registry: GalaxyBirthCanvasRegistry, options: { borrow?: boolean } = {}) {
  if (options.borrow) {
    // The renderer reads during one RAF and must not mutate these objects.
    // Avoid 25K object spreads and position allocations on every rendered frame.
    for (const slot of registry.renderPapers) slot.targetPosition = slot.finalTarget;
  }
  return {
    papers: options.borrow ? registry.renderPapers : registry.slots
      .filter((slot): slot is MutablePaperSlot => Boolean(slot))
      .map((slot) => ({ ...slot, targetPosition: clonePosition(slot.finalTarget) })),
    hotspots: Array.from(registry.hotspots.values()),
    lineage: registry.lineage,
    diagnostics: { ...registry.diagnostics },
  };
}
