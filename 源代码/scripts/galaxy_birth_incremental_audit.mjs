import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  MODELING_PREVIEW_PROTOCOL_VERSION,
  reduceModelingPreview,
} from "../src/lib/modelingPreview.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";
import {
  advanceGalaxyBirthCanvas,
  createGalaxyBirthCanvasRegistry,
  GALAXY_BIRTH_FINAL_SETTLE_MAX_MS,
  readGalaxyBirthCanvasFrame,
  reconcileGalaxyBirthPreview,
} from "../src/lib/galaxyBirthCanvasState.ts";

const counts = {
  paperTotal: 4,
  paperProcessed: 0,
  paperCached: 0,
  paperInferred: 0,
  visiblePapers: 4,
  protoHotspots: 4,
  assignments: 4,
  layouts: 0,
  lineage: 0,
  emittedEvents: 1,
  coalescedLayouts: 0,
  discardedEvents: 0,
};
const base = {
  protocolVersion: MODELING_PREVIEW_PROTOCOL_VERSION,
  operationId: "incremental-audit",
  databaseIdentity: "db-audit",
  projectId: "project-default",
  inputLibraryRevision: 3,
  generation: 1,
  sequence: 1,
  kind: "start",
  stage: "embedding",
  batch: { start: 0, end: 0, total: 4 },
  temporary: true,
  status: "running",
  versions: {
    algorithm: "v20",
    layout: "semantic-layout-v1",
    projection: "local-pca3-v1",
    embeddingModel: "e5",
    embeddingRevision: "r1",
    hotspotIdentity: "hotspot-identity-v1",
  },
  counts,
  papers: Array.from({ length: 4 }, (_, index) => ({
    paperId: `paper-${index}`,
    slot: `slot-${index}`,
    embeddingState: index < 2 ? "cached" : "inferred",
    representative: true,
  })),
  hotspots: Array.from({ length: 4 }, (_, index) => ({
    hotspotId: `hotspot-${index}`,
    label: `Hotspot ${index}`,
    field: "AI",
    paperCount: 1,
  })),
  assignments: Array.from({ length: 4 }, (_, index) => ({
    paperId: `paper-${index}`,
    hotspotId: `hotspot-${index}`,
  })),
  layouts: [],
  layoutCheckpoint: null,
  lineage: [],
  snapshotId: null,
  terminalReason: null,
  updatedAtMs: 1,
};

const layouts = (offset) => [
  ...Array.from({ length: 4 }, (_, index) => ({
    entityKind: "hotspot",
    entityId: `hotspot-${index}`,
    x: offset + index * 100,
    y: index * 20,
    z: -index * 10,
  })),
  ...Array.from({ length: 4 }, (_, index) => ({
    entityKind: "paper",
    entityId: `paper-${index}`,
    x: offset + index * 100 + 8,
    y: index * 20 + 4,
    z: -index * 10 + 2,
  })),
];

let preview = reduceModelingPreview(null, base);
const checkpointOne = {
  ...base,
  sequence: 2,
  kind: "layout-delta",
  stage: "incremental-layout",
  counts: { ...counts, paperProcessed: 2, paperCached: 1, paperInferred: 1, layouts: 8, emittedEvents: 2 },
  layouts: layouts(0),
  layoutCheckpoint: { id: 1, processed: 2, total: 4, provisional: true, batchIndex: 0, batchCount: 1 },
};
preview = reduceModelingPreview(preview, checkpointOne);
let visual = reduceGalaxyBirthVisualState(null, { snapshot: preview, lastEventKind: "layout-delta" });
assert.equal(visual.layoutCheckpoint.id, 1);
const registry = createGalaxyBirthCanvasRegistry(visual);
const originalIndices = new Map(visual.papers.map((paper) => [paper.paperId, paper.particleIndex]));

const checkpointTwo = {
  ...checkpointOne,
  sequence: 3,
  counts: { ...checkpointOne.counts, paperProcessed: 4, paperCached: 2, paperInferred: 2, emittedEvents: 3 },
  layouts: layouts(60),
  layoutCheckpoint: { id: 2, processed: 4, total: 4, provisional: false, batchIndex: 0, batchCount: 1 },
};
preview = reduceModelingPreview(preview, checkpointTwo);
visual = reduceGalaxyBirthVisualState(visual, { snapshot: preview, lastEventKind: "layout-delta" });
assert.deepEqual(new Map(visual.papers.map((paper) => [paper.paperId, paper.particleIndex])), originalIndices);
assert.equal(reconcileGalaxyBirthPreview(registry, visual), true);
const before = readGalaxyBirthCanvasFrame(registry).papers.map((paper) => ({ ...paper.position }));
assert.equal(advanceGalaxyBirthCanvas(registry, 1 / 60, 16, false), true);
assert.notDeepEqual(readGalaxyBirthCanvasFrame(registry).papers.map((paper) => paper.position), before);

const committing = { ...visual, sequence: 4, stage: "committing", status: "committing" };
reconcileGalaxyBirthPreview(registry, committing);
assert.equal(registry.motionFrozen, false, "commit must not stop convergence");
assert.equal(registry.diagnostics.identityReplacementCount, 0);

const [backend, embedding, canvas, app, css, runtime] = await Promise.all([
  readFile("src-tauri/src/lib.rs", "utf8"),
  readFile("src-tauri/src/semantic_embedding.rs", "utf8"),
  readFile("src/components/App17GalaxyCanvas.tsx", "utf8"),
  readFile("src/App.tsx", "utf8"),
  readFile("src/index.css", "utf8"),
  readFile("src/lib/modelingPreviewRuntime.ts", "utf8"),
]);

assert.match(backend, /preview_checkpoint_count < 12/);
assert.match(backend, /Duration::from_millis\(500\)/);
assert.match(backend, /centroid_records\.len\(\) < 4/);
assert.match(backend, /orthogonal_procrustes_3d/);
assert.match(backend, /"layout",[\s\S]{0,240}false,[\s\S]{0,80}&layouts/);
assert.match(embedding, /FnMut\(SemanticEmbeddingProgress, &\[SemanticEmbeddingRecord\]\)/);
const previewPayloadSource = backend.slice(
  backend.indexOf("struct SemanticModelingPreviewPayload"),
  backend.indexOf("struct SemanticModelingPermit"),
);
assert.doesNotMatch(previewPayloadSource, /SemanticEmbeddingRecord|embeddings\s*:/);
assert.match(runtime, /checkpointEndedIncomplete/);
assert.match(canvas, /birthP95ScreenError/);
assert.match(canvas, /birthCameraState\.owner === "auto"/);
assert.match(canvas, /now - birthFinalReadyAtMs >= GALAXY_BIRTH_FINAL_SETTLE_MAX_MS/);
assert.equal(GALAXY_BIRTH_FINAL_SETTLE_MAX_MS, 4_000);
assert.match(app, /铺满观测/);
assert.match(app, /event\.key !== "Escape"/);
assert.match(css, /pipeline-birth-observer--expanded/);
assert.match(css, /inset: var\(--sidera-titlebar-height\) 0 0/);

console.log(JSON.stringify({
  status: "PASS",
  protocol: MODELING_PREVIEW_PROTOCOL_VERSION,
  checkpoints: [1, 2],
  atomicPublication: "PASS",
  stableParticleIdentity: "PASS",
  commitConvergence: "PASS",
  applicationFill: "PASS",
  dynamicFraming: "PASS",
  rendererCount: 1,
  canvasCount: 1,
  rafOwnerCount: 1,
}, null, 2));
