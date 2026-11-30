import {
  MODELING_PREVIEW_PROTOCOL_VERSION,
  reduceModelingPreview,
  type ModelingPreviewCounts,
  type SemanticModelingPreviewEventV1,
} from "./modelingPreview.ts";
import {
  reduceGalaxyBirthVisualState,
  type GalaxyBirthVisualStateV1,
} from "./galaxyBirthVisualState.ts";

const EMPTY_COUNTS: ModelingPreviewCounts = {
  paperTotal: 12,
  paperProcessed: 0,
  paperCached: 0,
  paperInferred: 0,
  visiblePapers: 0,
  protoHotspots: 0,
  assignments: 0,
  layouts: 0,
  lineage: 0,
  emittedEvents: 0,
  coalescedLayouts: 0,
  discardedEvents: 0,
};

const PAPER_IDS = Array.from({ length: 12 }, (_, index) => `review-paper-${index + 1}`);

function event(
  sequence: number,
  kind: SemanticModelingPreviewEventV1["kind"],
  stage: string,
  patch: Partial<SemanticModelingPreviewEventV1> = {},
): SemanticModelingPreviewEventV1 {
  return {
    protocolVersion: MODELING_PREVIEW_PROTOCOL_VERSION,
    operationId: "development-review-operation",
    databaseIdentity: "development-review-database",
    projectId: "development-review-project",
    inputLibraryRevision: 7,
    generation: 1,
    sequence,
    kind,
    stage,
    batch: { start: 0, end: 0, total: 12 },
    temporary: true,
    status: "running",
    versions: {
      algorithm: "development-review-v1",
      layout: "semantic-layout-v1",
      projection: "local-pca3-v1",
      embeddingModel: "review-model",
      embeddingRevision: "review-revision",
      hotspotIdentity: "hotspot-identity-v1",
    },
    counts: { ...EMPTY_COUNTS, emittedEvents: sequence },
    papers: [],
    hotspots: [],
    assignments: [],
    layouts: [],
    lineage: [],
    snapshotId: null,
    terminalReason: null,
    updatedAtMs: sequence * 150,
    ...patch,
  };
}

export const GALAXY_BIRTH_DEVELOPMENT_REVIEW_EVENTS: SemanticModelingPreviewEventV1[] = [
  event(1, "start", "text-preparation"),
  event(2, "paper-batch", "text-preparation", {
    batch: { start: 0, end: 12, total: 12 },
    counts: { ...EMPTY_COUNTS, paperProcessed: 12, visiblePapers: 12, emittedEvents: 2 },
    papers: PAPER_IDS.map((paperId, index) => ({
      paperId,
      slot: `slot-${String(index).padStart(3, "0")}`,
      embeddingState: "pending",
      representative: index === 0 || index === 6,
    })),
  }),
  event(3, "paper-batch", "embedding", {
    batch: { start: 0, end: 12, total: 12 },
    counts: { ...EMPTY_COUNTS, paperProcessed: 12, paperCached: 7, paperInferred: 5, visiblePapers: 12, emittedEvents: 3 },
    papers: PAPER_IDS.map((paperId, index) => ({
      paperId,
      slot: `slot-${String(index).padStart(3, "0")}`,
      embeddingState: index < 7 ? "cached" : "inferred",
      representative: index === 0 || index === 6,
    })),
  }),
  event(4, "proto-hotspot-batch", "proto-hotspots", {
    counts: { ...EMPTY_COUNTS, paperProcessed: 12, paperCached: 7, paperInferred: 5, visiblePapers: 12, protoHotspots: 2, emittedEvents: 4 },
    hotspots: [
      { hotspotId: "review-hotspot-a", label: "语义检索", field: "Computer Science", paperCount: 6 },
      { hotspotId: "review-hotspot-b", label: "知识图谱", field: "Artificial Intelligence", paperCount: 6 },
    ],
  }),
  event(5, "assignment-delta", "assignments", {
    counts: { ...EMPTY_COUNTS, paperProcessed: 12, paperCached: 7, paperInferred: 5, visiblePapers: 12, protoHotspots: 2, assignments: 12, emittedEvents: 5 },
    assignments: PAPER_IDS.map((paperId, index) => ({
      paperId,
      hotspotId: index < 6 ? "review-hotspot-a" : "review-hotspot-b",
    })),
  }),
  event(6, "layout-delta", "layout", {
    counts: { ...EMPTY_COUNTS, paperProcessed: 12, paperCached: 7, paperInferred: 5, visiblePapers: 12, protoHotspots: 2, assignments: 12, layouts: 14, emittedEvents: 6 },
    layouts: [
      { entityKind: "hotspot", entityId: "review-hotspot-a", x: -520, y: -40, z: 40 },
      { entityKind: "hotspot", entityId: "review-hotspot-b", x: 520, y: 40, z: -40 },
      ...PAPER_IDS.map((paperId, index) => {
        const side = index < 6 ? -1 : 1;
        const local = index % 6;
        return {
          entityKind: "paper",
          entityId: paperId,
          x: side * (430 + local * 42),
          y: (local - 2.5) * 120,
          z: ((local % 3) - 1) * 145,
        };
      }),
    ],
    layoutCheckpoint: {
      id: 1,
      processed: 12,
      total: 12,
      provisional: false,
      batchIndex: 0,
      batchCount: 1,
    },
  }),
  event(7, "lineage-delta", "hotspot-lineage", {
    counts: { ...EMPTY_COUNTS, paperProcessed: 12, paperCached: 7, paperInferred: 5, visiblePapers: 12, protoHotspots: 2, assignments: 12, layouts: 14, lineage: 1, emittedEvents: 7 },
    lineage: [{
      fromHotspotId: "review-hotspot-a",
      toHotspotId: "review-hotspot-b",
      relationType: "continuation",
      memberOverlap: 0.42,
      identityKeyMatch: false,
    }],
  }),
  event(8, "layout-delta", "committing", {
    temporary: true,
    status: "committing",
    counts: { ...EMPTY_COUNTS, paperProcessed: 12, paperCached: 7, paperInferred: 5, visiblePapers: 12, protoHotspots: 2, assignments: 12, layouts: 14, lineage: 1, emittedEvents: 8 },
  }),
];

export function createGalaxyBirthDevelopmentReviewFrames() {
  let preview = null;
  let visual: GalaxyBirthVisualStateV1 | null = null;
  const frames: GalaxyBirthVisualStateV1[] = [];
  for (const nextEvent of GALAXY_BIRTH_DEVELOPMENT_REVIEW_EVENTS) {
    preview = reduceModelingPreview(preview, nextEvent);
    visual = reduceGalaxyBirthVisualState(visual, {
      snapshot: preview,
      lastEventKind: nextEvent.kind,
      recoveredFromBackend: false,
    });
    if (visual) frames.push(visual);
  }
  return frames;
}
