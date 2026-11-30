import type {
  ModelingPreviewCounts,
  ModelingPreviewEventKind,
  ModelingPreviewLayout,
  ModelingPreviewLayoutCheckpoint,
  SemanticModelingPreviewSnapshotV1,
} from "./modelingPreview.ts";
import type { PreviewUpdateMeta } from "./modelingPreviewRuntime.ts";

export const GALAXY_BIRTH_VISUAL_STATE_VERSION = "sidera-galaxy-birth-visual-state-v1";

export type GalaxyBirthRunKey = {
  databaseIdentity: string;
  projectId: string;
  operationId: string;
  inputLibraryRevision: number;
  generation: number;
};

export type GalaxyBirthPosition = {
  x: number;
  y: number;
  z: number;
};

export type GalaxyBirthPaperPhase = "paper-ready" | "assigned" | "layout-ready";

export type GalaxyBirthPaperEntity = {
  paperId: string;
  slot: string;
  particleIndex: number;
  embeddingState: string;
  representative: boolean;
  phase: GalaxyBirthPaperPhase;
  initialPosition: GalaxyBirthPosition;
  hotspotId?: string;
  targetPosition?: GalaxyBirthPosition;
};

export type GalaxyBirthHotspotEntity = {
  hotspotId: string;
  label: string;
  field: string;
  paperCount: number;
  targetPosition?: GalaxyBirthPosition;
};

export type GalaxyBirthLineageEntity = {
  key: string;
  fromHotspotId: string;
  toHotspotId: string;
  relationType: string;
  memberOverlap: number;
  identityKeyMatch: boolean;
};

export type GalaxyBirthVisualDiagnostics = {
  paperEntities: number;
  hotspotEntities: number;
  lineageEntities: number;
  identityReplacementCount: number;
  duplicatePaperCount: number;
  slotConflictCount: number;
  recoveryMergeCount: number;
};

export type GalaxyBirthVisualStateV1 = {
  version: typeof GALAXY_BIRTH_VISUAL_STATE_VERSION;
  runKey: GalaxyBirthRunKey;
  sequence: number;
  stage: string;
  status: string;
  temporary: boolean;
  terminal: boolean;
  handoffReady: boolean;
  /** Query provenance for diagnostics, never a visual reset instruction. */
  recoveredFromBackend: boolean;
  updateMeta?: PreviewUpdateMeta | null;
  sourceKind: ModelingPreviewEventKind | "snapshot-recovery" | null;
  snapshotId?: string;
  terminalReason?: string;
  layoutCheckpoint?: ModelingPreviewLayoutCheckpoint;
  counts: ModelingPreviewCounts;
  papers: GalaxyBirthPaperEntity[];
  hotspots: GalaxyBirthHotspotEntity[];
  lineage: GalaxyBirthLineageEntity[];
  diagnostics: GalaxyBirthVisualDiagnostics;
};

export type GalaxyBirthVisualStateInput = {
  snapshot: SemanticModelingPreviewSnapshotV1 | null;
  lastEventKind?: ModelingPreviewEventKind | null;
  recoveredFromBackend?: boolean;
  updateMeta?: PreviewUpdateMeta | null;
};

function runKeyFromSnapshot(snapshot: SemanticModelingPreviewSnapshotV1): GalaxyBirthRunKey {
  return {
    databaseIdentity: snapshot.databaseIdentity,
    projectId: snapshot.projectId,
    operationId: snapshot.operationId,
    inputLibraryRevision: snapshot.inputLibraryRevision,
    generation: snapshot.generation,
  };
}

export function galaxyBirthRunKey(runKey: GalaxyBirthRunKey) {
  return JSON.stringify([
    runKey.databaseIdentity,
    runKey.projectId,
    runKey.operationId,
    runKey.inputLibraryRevision,
    runKey.generation,
  ]);
}

function hashUnit(value: string, salt: number) {
  let hash = (2166136261 ^ salt) >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash / 0xffffffff;
}

export function galaxyBirthInitialPosition(paperId: string, slot: string): GalaxyBirthPosition {
  const seed = `${slot}:${paperId}`;
  const azimuth = hashUnit(seed, 0x9e3779b9) * Math.PI * 2;
  const vertical = hashUnit(seed, 0x85ebca6b) * 2 - 1;
  const radius = 0.72 + hashUnit(seed, 0xc2b2ae35) * 0.28;
  const planar = Math.sqrt(Math.max(0, 1 - vertical * vertical));
  return {
    x: Math.cos(azimuth) * planar * radius,
    y: vertical * radius,
    z: Math.sin(azimuth) * planar * radius,
  };
}

function positionFromLayout(layout: ModelingPreviewLayout | undefined) {
  return layout ? { x: layout.x, y: layout.y, z: layout.z } : undefined;
}

function isTerminalStatus(status: string) {
  return status === "committed"
    || status === "cancelled"
    || status === "failed"
    || status === "interrupted";
}

export function reduceGalaxyBirthVisualState(
  current: GalaxyBirthVisualStateV1 | null,
  input: GalaxyBirthVisualStateInput,
): GalaxyBirthVisualStateV1 | null {
  const snapshot = input.snapshot;
  if (!snapshot) return null;
  const runKey = runKeyFromSnapshot(snapshot);
  const sameRun = current
    && galaxyBirthRunKey(current.runKey) === galaxyBirthRunKey(runKey);
  if (sameRun && snapshot.sequence < current.sequence) return current;
  if (sameRun && input.updateMeta && input.updateMeta === current.updateMeta) return current;

  const previousPapers = new Map(
    sameRun ? current.papers.map((paper) => [paper.paperId, paper]) : [],
  );
  const incomingPapers = new Map<string, (typeof snapshot.papers)[number]>();
  let duplicatePaperCount = 0;
  snapshot.papers.forEach((paper) => {
    if (incomingPapers.has(paper.paperId)) duplicatePaperCount += 1;
    incomingPapers.set(paper.paperId, paper);
  });
  const assignments = new Map(snapshot.assignments.map((item) => [item.paperId, item.hotspotId]));
  const layouts = new Map(snapshot.layouts.map((layout) => [`${layout.entityKind}:${layout.entityId}`, layout]));
  const papers = new Map(previousPapers);
  let nextParticleIndex = sameRun && current.papers.length > 0
    ? Math.max(...current.papers.map((paper) => paper.particleIndex)) + 1
    : 0;
  let slotConflictCount = 0;

  const orderedIncomingPapers = Array.from(incomingPapers.values()).sort((left, right) => (
    left.slot.localeCompare(right.slot) || left.paperId.localeCompare(right.paperId)
  ));
  orderedIncomingPapers.forEach((paper) => {
    const previous = previousPapers.get(paper.paperId);
    if (previous && previous.slot !== paper.slot) slotConflictCount += 1;
    const hotspotId = assignments.get(paper.paperId) ?? previous?.hotspotId;
    const targetPosition = positionFromLayout(layouts.get(`paper:${paper.paperId}`))
      ?? previous?.targetPosition;
    const phase: GalaxyBirthPaperPhase = targetPosition
      ? "layout-ready"
      : hotspotId
        ? "assigned"
        : "paper-ready";
    papers.set(paper.paperId, {
      paperId: paper.paperId,
      slot: previous?.slot ?? paper.slot,
      particleIndex: previous?.particleIndex ?? nextParticleIndex++,
      embeddingState: paper.embeddingState,
      representative: paper.representative,
      phase,
      initialPosition: previous?.initialPosition ?? galaxyBirthInitialPosition(paper.paperId, paper.slot),
      hotspotId,
      targetPosition,
    });
  });

  const previousHotspots = new Map(
    sameRun ? current.hotspots.map((hotspot) => [hotspot.hotspotId, hotspot]) : [],
  );
  const hotspots = new Map(previousHotspots);
  snapshot.hotspots.forEach((hotspot) => {
    hotspots.set(hotspot.hotspotId, {
      hotspotId: hotspot.hotspotId,
      label: hotspot.label,
      field: hotspot.field,
      paperCount: hotspot.paperCount,
      targetPosition: positionFromLayout(layouts.get(`hotspot:${hotspot.hotspotId}`))
        ?? previousHotspots.get(hotspot.hotspotId)?.targetPosition,
    });
  });

  const previousLineage = new Map(
    sameRun ? current.lineage.map((item) => [item.key, item]) : [],
  );
  const lineage = new Map(previousLineage);
  snapshot.lineage.forEach((item) => {
    const key = `${item.fromHotspotId}:${item.toHotspotId}:${item.relationType}`;
    lineage.set(key, { key, ...item });
  });

  const paperEntities = Array.from(papers.values()).sort((left, right) => left.particleIndex - right.particleIndex);
  const hotspotEntities = Array.from(hotspots.values()).sort((left, right) => left.hotspotId.localeCompare(right.hotspotId));
  const lineageEntities = Array.from(lineage.values()).sort((left, right) => left.key.localeCompare(right.key));
  const identityReplacementCount = sameRun
    ? current.diagnostics.identityReplacementCount
    : 0;
  const recoveryMergeCount = (sameRun ? current.diagnostics.recoveryMergeCount : 0)
    + (input.recoveredFromBackend && sameRun ? 1 : 0);

  return {
    version: GALAXY_BIRTH_VISUAL_STATE_VERSION,
    runKey,
    sequence: snapshot.sequence,
    stage: snapshot.stage,
    status: snapshot.status,
    temporary: snapshot.temporary,
    terminal: isTerminalStatus(snapshot.status),
    handoffReady: snapshot.status === "committed" && !snapshot.temporary,
    recoveredFromBackend: Boolean(input.recoveredFromBackend),
    updateMeta: input.updateMeta ?? null,
    sourceKind: input.recoveredFromBackend
      ? "snapshot-recovery"
      : input.lastEventKind ?? null,
    snapshotId: snapshot.snapshotId ?? undefined,
    terminalReason: snapshot.terminalReason ?? undefined,
    layoutCheckpoint: snapshot.layoutCheckpoint ?? undefined,
    counts: snapshot.counts,
    papers: paperEntities,
    hotspots: hotspotEntities,
    lineage: lineageEntities,
    diagnostics: {
      paperEntities: paperEntities.length,
      hotspotEntities: hotspotEntities.length,
      lineageEntities: lineageEntities.length,
      identityReplacementCount,
      duplicatePaperCount,
      slotConflictCount,
      recoveryMergeCount,
    },
  };
}
