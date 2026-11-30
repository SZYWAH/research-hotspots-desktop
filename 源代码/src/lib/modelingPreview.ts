export const MODELING_PREVIEW_LEGACY_PROTOCOL_VERSION = "sidera-modeling-preview-v1";
export const MODELING_PREVIEW_PROTOCOL_VERSION = "sidera-modeling-preview-v1.1";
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

export type ModelingPreviewLayoutCheckpoint = {
  id: number;
  processed: number;
  total: number;
  provisional: boolean;
  batchIndex: number;
  batchCount: number;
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
  protocolVersion: typeof MODELING_PREVIEW_PROTOCOL_VERSION | typeof MODELING_PREVIEW_LEGACY_PROTOCOL_VERSION;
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
  layoutCheckpoint?: ModelingPreviewLayoutCheckpoint | null;
  lineage: ModelingPreviewLineage[];
  snapshotId?: string | null;
  terminalReason?: string | null;
  updatedAtMs: number;
};

export type SemanticModelingPreviewSnapshotV1 = Omit<
  SemanticModelingPreviewEventV1,
  "kind" | "batch"
> & {
  pendingLayoutCheckpoint?: {
    checkpoint: ModelingPreviewLayoutCheckpoint;
    receivedBatches: number[];
    layouts: ModelingPreviewLayout[];
  } | null;
};

function supportedProtocolVersion(version: string) {
  return version === MODELING_PREVIEW_PROTOCOL_VERSION
    || version === MODELING_PREVIEW_LEGACY_PROTOCOL_VERSION;
}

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
    !supportedProtocolVersion(event.protocolVersion)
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

  const nextBase = previewSnapshotFromEvent(event);
  let layouts = current.layouts;
  let layoutCheckpoint = current.layoutCheckpoint;
  let pendingLayoutCheckpoint = current.pendingLayoutCheckpoint ?? null;
  if (event.layoutCheckpoint) {
    const checkpoint = event.layoutCheckpoint;
    const completedId = current.layoutCheckpoint?.id ?? 0;
    if (checkpoint.id > completedId && checkpoint.batchCount > 0 && checkpoint.batchIndex < checkpoint.batchCount) {
      if (pendingLayoutCheckpoint?.checkpoint.id !== checkpoint.id) {
        pendingLayoutCheckpoint = {
          checkpoint,
          receivedBatches: [],
          layouts: [],
        };
      }
      if (!pendingLayoutCheckpoint.receivedBatches.includes(checkpoint.batchIndex)) {
        pendingLayoutCheckpoint = {
          checkpoint,
          receivedBatches: [...pendingLayoutCheckpoint.receivedBatches, checkpoint.batchIndex].sort((a, b) => a - b),
          layouts: mergeByKey(
            pendingLayoutCheckpoint.layouts,
            event.layouts,
            (layout) => `${layout.entityKind}:${layout.entityId}`,
          ),
        };
      }
      if (pendingLayoutCheckpoint.receivedBatches.length === checkpoint.batchCount) {
        layouts = pendingLayoutCheckpoint.layouts;
        layoutCheckpoint = checkpoint;
        pendingLayoutCheckpoint = null;
      }
    }
  } else if (event.layouts.length > 0) {
    layouts = mergeByKey(current.layouts, event.layouts, (layout) => `${layout.entityKind}:${layout.entityId}`);
  }

  return {
    ...nextBase,
    papers: mergeByKey(current.papers, event.papers, (paper) => paper.paperId),
    hotspots: mergeByKey(current.hotspots, event.hotspots, (hotspot) => hotspot.hotspotId),
    assignments: mergeByKey(current.assignments, event.assignments, (assignment) => assignment.paperId),
    layouts,
    layoutCheckpoint,
    pendingLayoutCheckpoint,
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

function equalPreviewRecord(left: object | null | undefined, right: object | null | undefined) {
  if (left === right || (!left && !right)) return true;
  if (!left || !right) return false;
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const keys = Object.keys(leftRecord);
  return keys.length === Object.keys(rightRecord).length
    && keys.every((key) => Object.is(leftRecord[key], rightRecord[key]));
}

function sharePreviewEntities<T extends object>(
  current: T[],
  incoming: T[],
  key: (value: T) => string,
) {
  if (current === incoming) return current;
  if (current.length !== incoming.length) return incoming;
  if (current.every((value, index) => equalPreviewRecord(value, incoming[index]))) return current;
  const byKey = new Map(current.map((value) => [key(value), value]));
  // Duplicate IDs are not interchangeable with a complete authoritative set.
  if (byKey.size !== current.length || new Set(incoming.map(key)).size !== incoming.length) return incoming;
  return incoming.every((value) => equalPreviewRecord(byKey.get(key(value)), value)) ? current : incoming;
}

function shareEquivalentPreviewSnapshot(
  current: SemanticModelingPreviewSnapshotV1,
  incoming: SemanticModelingPreviewSnapshotV1,
) {
  const papers = sharePreviewEntities(current.papers, incoming.papers, (value) => value.paperId);
  const hotspots = sharePreviewEntities(current.hotspots, incoming.hotspots, (value) => value.hotspotId);
  const assignments = sharePreviewEntities(current.assignments, incoming.assignments, (value) => value.paperId);
  const layouts = sharePreviewEntities(current.layouts, incoming.layouts, (value) => `${value.entityKind}:${value.entityId}`);
  const lineage = sharePreviewEntities(current.lineage, incoming.lineage, (value) => `${value.fromHotspotId}:${value.toHotspotId}:${value.relationType}`);
  const counts = equalPreviewRecord(current.counts, incoming.counts) ? current.counts : incoming.counts;
  const versions = equalPreviewRecord(current.versions, incoming.versions) ? current.versions : incoming.versions;
  const layoutCheckpoint = equalPreviewRecord(current.layoutCheckpoint, incoming.layoutCheckpoint)
    ? current.layoutCheckpoint
    : incoming.layoutCheckpoint;
  // The query contains complete layouts only. Do not discard an event batch
  // already received for a newer, still incomplete checkpoint.
  const pendingLayoutCheckpoint = !isTerminalModelingPreview(incoming)
    && current.pendingLayoutCheckpoint
    && current.pendingLayoutCheckpoint.checkpoint.id > (incoming.layoutCheckpoint?.id ?? 0)
      ? current.pendingLayoutCheckpoint
      : incoming.pendingLayoutCheckpoint ?? null;
  const next = { ...incoming, papers, hotspots, assignments, layouts, lineage, counts, versions, layoutCheckpoint, pendingLayoutCheckpoint };
  const unchanged = papers === current.papers && hotspots === current.hotspots
    && assignments === current.assignments && layouts === current.layouts && lineage === current.lineage
    && counts === current.counts && versions === current.versions && layoutCheckpoint === current.layoutCheckpoint
    && (pendingLayoutCheckpoint ?? null) === (current.pendingLayoutCheckpoint ?? null)
    && incoming.sequence === current.sequence && incoming.stage === current.stage
    && incoming.status === current.status && incoming.temporary === current.temporary
    && incoming.protocolVersion === current.protocolVersion
    && (incoming.snapshotId ?? null) === (current.snapshotId ?? null)
    && (incoming.terminalReason ?? null) === (current.terminalReason ?? null);
  // A fresh query timestamp alone is not a new visual update.
  return unchanged ? current : next;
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
    && incoming.sequence >= current.sequence) {
    if (isTerminalModelingPreview(current)) {
      // A run has exactly one terminal outcome. A late authority response may
      // repair its entities, but must not replace that outcome or committed ID.
      if (incoming.status !== current.status) return current;
      if (current.snapshotId && incoming.snapshotId !== current.snapshotId) return current;
    }
    return shareEquivalentPreviewSnapshot(current, incoming);
  }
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
