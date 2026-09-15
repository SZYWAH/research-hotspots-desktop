export const MODELING_PREVIEW_PROTOCOL_VERSION = "sidera-modeling-preview-v1";
export const MODELING_PREVIEW_EVENT_NAME = "sidera-semantic-modeling-preview-v1";
export const MODELING_PREVIEW_UI_THROTTLE_MS = 150;

export type ModelingPreviewEventKind =
  | "start"
  | "paper-batch"
  | "proto-hotspot-batch"
  | "assignment-delta"
  | "layout-delta"
  | "lineage-delta"
  | "commit"
  | "cancelled"
  | "failed";

export type ModelingPreviewCounts = {
  paperTotal: number;
  paperProcessed: number;
  paperCached: number;
  paperInferred: number;
  visiblePapers: number;
  protoHotspots: number;
  assignments: number;
  layouts: number;
  lineage: number;
  emittedEvents: number;
  coalescedLayouts: number;
  discardedEvents: number;
};

export type ModelingPreviewPaper = {
  paperId: string;
  slot: string;
  embeddingState: string;
  representative: boolean;
};

export type ModelingPreviewHotspot = {
  hotspotId: string;
  label: string;
  field: string;
  paperCount: number;
};

export type ModelingPreviewAssignment = {
  paperId: string;
  hotspotId: string;
};

export type ModelingPreviewLayout = {
  entityKind: "paper" | "hotspot" | string;
  entityId: string;
  x: number;
  y: number;
  z: number;
};

export type ModelingPreviewLineage = {
  fromHotspotId: string;
  toHotspotId: string;
  relationType: string;
  memberOverlap: number;
  identityKeyMatch: boolean;
};

export type ModelingPreviewVersions = {
  algorithm: string;
  layout: string;
  projection: string;
  embeddingModel: string;
  embeddingRevision: string;
  hotspotIdentity: string;
};

export type SemanticModelingPreviewEventV1 = {
  protocolVersion: typeof MODELING_PREVIEW_PROTOCOL_VERSION;
  operationId: string;
  databaseIdentity: string;
  projectId: string;
  inputLibraryRevision: number;
  generation: number;
  sequence: number;
  kind: ModelingPreviewEventKind;
  stage: string;
  batch: { start: number; end: number; total: number };
  temporary: boolean;
  status: string;
  versions: ModelingPreviewVersions;
  counts: ModelingPreviewCounts;
  papers: ModelingPreviewPaper[];
  hotspots: ModelingPreviewHotspot[];
  assignments: ModelingPreviewAssignment[];
  layouts: ModelingPreviewLayout[];
  lineage: ModelingPreviewLineage[];
  snapshotId?: string | null;
  terminalReason?: string | null;
  updatedAtMs: number;
};

export type SemanticModelingPreviewSnapshotV1 = Omit<
  SemanticModelingPreviewEventV1,
  "kind" | "batch"
>;

function mergeByKey<T>(current: T[], incoming: T[], key: (value: T) => string) {
  if (incoming.length === 0) return current;
  const merged = new Map(current.map((value) => [key(value), value]));
  incoming.forEach((value) => merged.set(key(value), value));
  return Array.from(merged.values()).sort((left, right) => key(left).localeCompare(key(right)));
}

export function previewSnapshotFromEvent(
  event: SemanticModelingPreviewEventV1,
): SemanticModelingPreviewSnapshotV1 {
  const { kind: _kind, batch: _batch, ...snapshot } = event;
  return snapshot;
}

export function reduceModelingPreview(
  current: SemanticModelingPreviewSnapshotV1 | null,
  event: SemanticModelingPreviewEventV1,
): SemanticModelingPreviewSnapshotV1 | null {
  if (
    event.protocolVersion !== MODELING_PREVIEW_PROTOCOL_VERSION
    || !event.operationId
    || event.sequence <= 0
  ) return current;

  if (event.kind === "start") {
    if (current && event.databaseIdentity === current.databaseIdentity && event.projectId === current.projectId) {
      if (event.generation < current.generation) return current;
      if (event.generation === current.generation && event.sequence <= current.sequence) return current;
    }
    return previewSnapshotFromEvent(event);
  }

  if (!current) return null;
  if (isTerminalModelingPreview(current)) {
    return {
      ...current,
      counts: {
        ...current.counts,
        discardedEvents: current.counts.discardedEvents + 1,
      },
    };
  }
  const sameRun = event.operationId === current.operationId
    && event.databaseIdentity === current.databaseIdentity
    && event.projectId === current.projectId
    && event.inputLibraryRevision === current.inputLibraryRevision
    && event.generation === current.generation;
  if (!sameRun || event.sequence <= current.sequence) {
    return {
      ...current,
      counts: {
        ...current.counts,
        discardedEvents: current.counts.discardedEvents + 1,
      },
    };
  }

  return {
    ...previewSnapshotFromEvent(event),
    papers: mergeByKey(current.papers, event.papers, (paper) => paper.paperId),
    hotspots: mergeByKey(current.hotspots, event.hotspots, (hotspot) => hotspot.hotspotId),
    assignments: mergeByKey(current.assignments, event.assignments, (assignment) => assignment.paperId),
    layouts: mergeByKey(current.layouts, event.layouts, (layout) => `${layout.entityKind}:${layout.entityId}`),
    lineage: mergeByKey(
      current.lineage,
      event.lineage,
      (item) => `${item.fromHotspotId}:${item.toHotspotId}:${item.relationType}`,
    ),
  };
}

export function isTerminalModelingPreview(
  preview: SemanticModelingPreviewSnapshotV1 | null | undefined,
) {
  return Boolean(preview && ["committed", "cancelled", "failed", "interrupted"].includes(preview.status));
}

export function selectNewerModelingPreview(
  current: SemanticModelingPreviewSnapshotV1 | null,
  incoming: SemanticModelingPreviewSnapshotV1,
) {
  if (!current) return incoming;
  const sameScope = current.databaseIdentity === incoming.databaseIdentity
    && current.projectId === incoming.projectId;
  if (!sameScope) return incoming;
  if (incoming.generation > current.generation) return incoming;
  // Queries return the complete authoritative entity set. Even at the same
  // sequence it can repair entities lost from a missed delta before that event.
  if (incoming.generation === current.generation
    && incoming.operationId === current.operationId
    && incoming.inputLibraryRevision === current.inputLibraryRevision
    && incoming.sequence >= current.sequence) return incoming;
  return current;
}

export function needsModelingPreviewRecovery(
  current: SemanticModelingPreviewSnapshotV1 | null,
  event: SemanticModelingPreviewEventV1,
) {
  if (!current) return true;
  const sameScope = event.databaseIdentity === current.databaseIdentity && event.projectId === current.projectId;
  return sameScope && (event.generation > current.generation
    || (event.generation === current.generation
      && event.operationId === current.operationId
      && event.inputLibraryRevision === current.inputLibraryRevision
      && event.sequence > current.sequence + 1));
}
