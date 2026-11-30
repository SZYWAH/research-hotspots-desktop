import type { App17GalaxyPayload } from "../types.ts";
import { MODELING_PREVIEW_PROTOCOL_VERSION, type SemanticModelingPreviewSnapshotV1 } from "./modelingPreview.ts";

export const GALAXY_BIRTH_CONTINUITY_REVIEW_SIZE = {
  papers: 25_463, hotspots: 160, preview: 6_401, ordinary: 4_096,
} as const;

/** Synthetic, deterministic protocol-shaped review data. No user library IO. */
export function createGalaxyBirthContinuityReviewFixture(generation = 1) {
  const size = GALAXY_BIRTH_CONTINUITY_REVIEW_SIZE;
  const paperId = (index: number) => `review-paper-${String(index).padStart(5, "0")}`;
  const hotspotId = (index: number) => `review-hotspot-${String(index).padStart(3, "0")}`;
  const formalHotspots: App17GalaxyPayload["hotspots"] = Array.from({ length: size.hotspots }, (_, index) => {
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    const radius = 300 + (index % 19) * 18;
    return {
      id: hotspotId(index), field: `Review field ${index % 15}`, topicId: index,
      title: `开发热点 ${index + 1}`, label: `开发热点 ${index + 1}`, summary: "确定性开发夹具，非真实建模结果", trend: "Stable",
      paperCount: Math.floor((size.papers - 1 - index) / size.hotspots) + 1,
      x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, z: Math.sin(index * 0.71) * 180,
      color: "#c6d8e8", size: 12, keywords: [],
    };
  });
  const formalPapers: App17GalaxyPayload["papers"] = Array.from({ length: size.papers }, (_, index) => {
    const hotspot = formalHotspots[index % size.hotspots]!;
    const member = Math.floor(index / size.hotspots);
    const angle = member * Math.PI * (3 - Math.sqrt(5));
    const radius = 12 + (member % 23) * 0.55;
    return {
      rawPaperId: paperId(index), scopedPaperId: `review-scope:${paperId(index)}`,
      field: hotspot.field, topicId: hotspot.topicId,
      x: hotspot.x + Math.cos(angle) * radius, y: hotspot.y + Math.sin(angle) * radius,
      z: hotspot.z + Math.sin(member * 0.91) * radius * 0.6,
      color: "#e8f0f8", size: 1.7,
    };
  });
  const papers = formalPapers.slice(0, size.preview).map((paper, index) => ({
    paperId: paper.rawPaperId, slot: `slot-${String(index).padStart(5, "0")}`,
    embeddingState: index % 3 === 0 ? "inferred" : "cached", representative: index >= size.ordinary,
  }));
  const counts = {
    paperTotal: size.papers, paperProcessed: size.papers, paperCached: 16_975, paperInferred: 8_488,
    visiblePapers: size.preview, protoHotspots: size.hotspots, assignments: size.papers,
    layouts: 0, lineage: 0, emittedEvents: 1, coalescedLayouts: 0, discardedEvents: 0,
  };
  const base: SemanticModelingPreviewSnapshotV1 = {
    protocolVersion: MODELING_PREVIEW_PROTOCOL_VERSION,
    operationId: `development-continuity-review-${generation}`, databaseIdentity: "development-in-memory-only",
    projectId: "development-review", inputLibraryRevision: 1, generation, sequence: 1,
    stage: "cache-check", status: "running", temporary: true,
    versions: { algorithm: "development-review-v20", layout: "semantic-layout-v1", projection: "review-pca3",
      embeddingModel: "review-only", embeddingRevision: "fixture", hotspotIdentity: "hotspot-identity-v1" },
    counts: { ...counts, visiblePapers: size.ordinary }, papers: papers.slice(0, size.ordinary),
    hotspots: formalHotspots.map((hotspot) => ({ hotspotId: hotspot.id, label: hotspot.label, field: hotspot.field, paperCount: hotspot.paperCount })),
    assignments: papers.slice(0, size.ordinary).map((paper, index) => ({ paperId: paper.paperId, hotspotId: hotspotId(index % size.hotspots) })),
    layouts: [], lineage: [], snapshotId: null, terminalReason: null, updatedAtMs: 0,
  };
  const complete: SemanticModelingPreviewSnapshotV1 = {
    ...base, sequence: 2, stage: "complete", status: "committed", temporary: false, updatedAtMs: 2_500,
    counts: { ...counts, layouts: size.preview + size.hotspots, emittedEvents: 2 }, papers,
    assignments: papers.map((paper, index) => ({ paperId: paper.paperId, hotspotId: hotspotId(index % size.hotspots) })),
    layouts: [
      ...formalPapers.slice(0, size.preview).map((paper) => ({ entityKind: "paper", entityId: paper.rawPaperId, x: paper.x, y: paper.y, z: paper.z })),
      ...formalHotspots.map((hotspot) => ({ entityKind: "hotspot", entityId: hotspot.id, x: hotspot.x, y: hotspot.y, z: hotspot.z })),
    ],
    layoutCheckpoint: { id: 1, processed: size.papers, total: size.papers, provisional: false, batchIndex: 25, batchCount: 26 },
    snapshotId: `development-review-snapshot-${generation}`,
  };
  const payload: App17GalaxyPayload = {
    ready: true, message: "开发回放，非实时建模", source: "development-fixture", mode: "galaxy", generatedAt: "development-fixture",
    snapshotId: complete.snapshotId ?? undefined, paperCount: size.papers, hotspotCount: size.hotspots, topicCount: size.hotspots,
    fields: Array.from(new Set(formalHotspots.map((hotspot) => hotspot.field))), papers: formalPapers, hotspots: formalHotspots,
  };
  return { base, complete, payload, size };
}
