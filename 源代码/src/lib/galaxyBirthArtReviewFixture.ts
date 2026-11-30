import geometry from "./fixtures/galaxy-birth-art-review-v1.json" with { type: "json" };
import type { App17GalaxyPayload } from "../types.ts";
import {
  MODELING_PREVIEW_PROTOCOL_VERSION,
  type ModelingPreviewLineage,
  type ModelingPreviewPaper,
  type SemanticModelingPreviewSnapshotV1,
} from "./modelingPreview.ts";

// The seventh field retains the stored summary count for source auditing;
// row[2] is the exact number of V20 memberships used for scale/primary choice.
type HotspotRow = [string, number, number, number, number, number, number];
type PaperRow = [string, number, number, number, number, number | null, string, boolean];
type LineageRow = [string, string, string, number, boolean];

export const GALAXY_BIRTH_ART_REVIEW_METADATA = geometry.metadata;
export const GALAXY_BIRTH_ART_REVIEW_SIZE = {
  papers: geometry.metadata.paperCount,
  hotspots: geometry.metadata.hotspotCount,
  preview: geometry.metadata.previewCount,
  ordinary: geometry.metadata.ordinarySampleCount,
} as const;

/**
 * Fixed geometry from a read-only V20 copy, not synthetic clusters. No database
 * IO, original IDs, titles, abstracts, credentials or filesystem paths at runtime.
 * This models a completed-data visual replay, not observed live cache/inference.
 * Keep this module behind the DEV review entry's dynamic import.
 */
export function createGalaxyBirthArtReviewFixture(generation = 1) {
  const metadata = GALAXY_BIRTH_ART_REVIEW_METADATA;
  const size = GALAXY_BIRTH_ART_REVIEW_SIZE;
  const hotspotRows = geometry.hotspots as HotspotRow[];
  const paperRows = geometry.papers as PaperRow[];
  const lineageRows = geometry.lineage as LineageRow[];
  const formalHotspots: App17GalaxyPayload["hotspots"] = hotspotRows.map((row, index) => ({
    id: row[0], field: `匿名领域 ${row[1] + 1}`, topicId: index,
    title: `真实热点 ${index + 1}`, label: `真实热点 ${index + 1}`,
    summary: "只读 V20 真实几何 · 已完成数据回放", trend: "Stable",
    paperCount: row[2], x: row[3], y: row[4], z: row[5],
    color: "#c8cee8", size: 12, keywords: [],
  }));
  const formalPapers: App17GalaxyPayload["papers"] = paperRows.map((row) => {
    const hotspot = formalHotspots[row[1]]!;
    return {
      rawPaperId: row[0], scopedPaperId: `art-review:${row[0]}`,
      field: hotspot.field, topicId: hotspot.topicId,
      x: row[2], y: row[3], z: row[4], color: "#edf0fc", size: 1.7,
    };
  });
  const selectedRows = paperRows.filter((row) => row[7] || row[5] !== null);
  const ordinaryRows = selectedRows.filter((row) => row[7]);
  const previewPaper = (row: PaperRow, final: boolean): ModelingPreviewPaper => ({
    paperId: row[0], slot: row[6], embeddingState: "ready",
    representative: final && row[5] !== null,
  });
  const assignment = (row: PaperRow) => ({ paperId: row[0], hotspotId: formalHotspots[row[1]]!.id });
  const lineage: ModelingPreviewLineage[] = lineageRows.map((row) => ({
    fromHotspotId: row[0], toHotspotId: row[1], relationType: row[2],
    memberOverlap: row[3], identityKeyMatch: row[4],
  }));
  const snapshotId = metadata.snapshotIdentity;
  const counts = {
    paperTotal: size.papers, paperProcessed: size.papers,
    // Historical embedding provenance is not present in V20, do not invent it.
    paperCached: 0, paperInferred: 0, visiblePapers: size.preview,
    protoHotspots: size.hotspots, assignments: size.papers, layouts: 0,
    lineage: 0, emittedEvents: 1, coalescedLayouts: 0, discardedEvents: 0,
  };
  const base: SemanticModelingPreviewSnapshotV1 = {
    protocolVersion: MODELING_PREVIEW_PROTOCOL_VERSION,
    operationId: `development-art-review-${generation}`,
    databaseIdentity: "development-anonymous-v20-geometry",
    projectId: "development-art-review", inputLibraryRevision: metadata.libraryRevision,
    generation, sequence: 1, stage: "text-preparation", status: "running", temporary: true,
    versions: { ...metadata.versions },
    counts: { ...counts, paperProcessed: 0, visiblePapers: size.ordinary },
    papers: ordinaryRows.map((row) => previewPaper(row, false)),
    hotspots: formalHotspots.map((hotspot) => ({
      hotspotId: hotspot.id, label: hotspot.label, field: hotspot.field, paperCount: hotspot.paperCount,
    })),
    assignments: ordinaryRows.map(assignment), layouts: [], lineage: [],
    snapshotId: null, terminalReason: null, updatedAtMs: 0,
  };
  const complete: SemanticModelingPreviewSnapshotV1 = {
    ...base, sequence: 2, stage: "complete", status: "committed", temporary: false,
    counts: { ...counts, layouts: size.preview + size.hotspots, lineage: lineage.length, emittedEvents: 2 },
    papers: selectedRows.map((row) => previewPaper(row, true)),
    assignments: selectedRows.map(assignment),
    layouts: [
      ...selectedRows.map((row) => ({ entityKind: "paper", entityId: row[0], x: row[2], y: row[3], z: row[4] })),
      ...formalHotspots.map((hotspot) => ({ entityKind: "hotspot", entityId: hotspot.id, x: hotspot.x, y: hotspot.y, z: hotspot.z })),
    ],
    lineage, snapshotId, updatedAtMs: 11_000,
    layoutCheckpoint: {
      id: 1, processed: size.papers, total: size.papers, provisional: false,
      batchIndex: Math.ceil((size.preview + size.hotspots) / 256) - 1,
      batchCount: Math.ceil((size.preview + size.hotspots) / 256),
    },
  };
  const payload: App17GalaxyPayload = {
    ready: true, message: "开发样片 · 已完成数据回放 · 非实时建模",
    source: "development-real-geometry-fixture", mode: "galaxy", generatedAt: "fixed-readonly-v20-snapshot",
    snapshotId, paperCount: size.papers, hotspotCount: size.hotspots, topicCount: size.hotspots,
    fields: Array.from(new Set(formalHotspots.map((hotspot) => hotspot.field))),
    papers: formalPapers, hotspots: formalHotspots,
    paperLayoutVersion: metadata.versions.layout, paperLayoutCoordinateSpace: "global",
    paperLayoutScaleMode: "shared", paperLayoutSharedScale: 1,
    projectionVersion: metadata.versions.projection,
    embeddingModelId: metadata.versions.embeddingModel,
    embeddingModelRevision: metadata.versions.embeddingRevision,
    hotspotIdentityVersion: metadata.versions.hotspotIdentity,
  };
  return { base, complete, payload, size, metadata };
}
