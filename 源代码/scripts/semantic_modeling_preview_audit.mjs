import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  MODELING_PREVIEW_EVENT_NAME,
  MODELING_PREVIEW_PROTOCOL_VERSION,
  MODELING_PREVIEW_UI_THROTTLE_MS,
  reduceModelingPreview,
  selectNewerModelingPreview,
} from "../src/lib/modelingPreview.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [rustCore, rustDesktop, agentRuntime, desktopBridge, app, previewRuntime, researchStore] = await Promise.all([
  readFile(path.join(root, "src-tauri/core/src/modeling_preview.rs"), "utf8"),
  readFile(path.join(root, "src-tauri/src/lib.rs"), "utf8"),
  readFile(path.join(root, "src-tauri/src/agent_runtime.rs"), "utf8"),
  readFile(path.join(root, "src/lib/desktop.ts"), "utf8"),
  readFile(path.join(root, "src/App.tsx"), "utf8"),
  readFile(path.join(root, "src/lib/modelingPreviewRuntime.ts"), "utf8"),
  readFile(path.join(root, "src/data/researchStore.ts"), "utf8"),
]);

assert.equal(MODELING_PREVIEW_UI_THROTTLE_MS, 150);
assert.match(rustCore, /MODELING_PREVIEW_SAMPLE_LIMIT: usize = 4_096/);
assert.match(rustCore, /MODELING_PREVIEW_BATCH_LIMIT: usize = 256/);
assert.match(rustDesktop, /get_semantic_modeling_preview/);
assert.match(rustDesktop, /SEMANTIC_MODELING_INPUT_DRIFT/);
assert.match(rustDesktop, /write_snapshot_transaction[\s\S]*finish_semantic_modeling_preview/);
assert.match(agentRuntime, /modeling_permit[\s\S]*prepare_library_cluster_with_control/);
assert.match(agentRuntime, /commit_tool_success_generated[\s\S]*commit_semantic_modeling_preview/);
assert.match(desktopBridge, /operationId/);
assert.match(desktopBridge, /listenSemanticModelingPreview/);
assert.match(previewRuntime, /Subscribe first so no event can slip/);
assert.match(previewRuntime, /checkpointEndedIncomplete/);
assert.match(app, /useModelingPreviewRuntime/);
assert.match(app, /已从后端恢复/);
assert.match(app, /data-modeling-preview-protocol/);
assert.match(researchStore, /应用进程已重启，先前的本地建模任务已中断/);

const base = {
  protocolVersion: MODELING_PREVIEW_PROTOCOL_VERSION,
  operationId: "operation-current",
  databaseIdentity: "db-current",
  projectId: "project-default",
  inputLibraryRevision: 4,
  generation: 2,
  sequence: 1,
  kind: "start",
  stage: "text-preparation",
  batch: { start: 0, end: 0, total: 2 },
  temporary: true,
  status: "running",
  versions: {
    algorithm: "v20",
    layout: "layout",
    projection: "projection",
    embeddingModel: "model",
    embeddingRevision: "revision",
    hotspotIdentity: "identity",
  },
  counts: {
    paperTotal: 2,
    paperProcessed: 0,
    paperCached: 0,
    paperInferred: 0,
    visiblePapers: 2,
    protoHotspots: 0,
    assignments: 0,
    layouts: 0,
    lineage: 0,
    emittedEvents: 1,
    coalescedLayouts: 0,
    discardedEvents: 0,
  },
  papers: [],
  hotspots: [],
  assignments: [],
  layouts: [],
  lineage: [],
  snapshotId: null,
  terminalReason: null,
  updatedAtMs: 1,
};

const started = reduceModelingPreview(null, base);
assert.ok(started);
const paperEvent = {
  ...base,
  sequence: 2,
  kind: "paper-batch",
  counts: { ...base.counts, paperProcessed: 1, paperCached: 1, emittedEvents: 2 },
  papers: [{ paperId: "paper-1", slot: "slot-1", embeddingState: "cached", representative: false }],
};
const withPaper = reduceModelingPreview(started, paperEvent);
assert.equal(withPaper?.papers.length, 1);
assert.equal(withPaper?.counts.paperCached, 1);
const checkpointBatch0 = {
  ...base,
  sequence: 3,
  kind: "layout-delta",
  stage: "incremental-layout",
  layouts: [{ entityKind: "paper", entityId: "paper-1", x: 1, y: 2, z: 3 }],
  layoutCheckpoint: { id: 1, processed: 256, total: 512, provisional: true, batchIndex: 0, batchCount: 2 },
};
const checkpointPending = reduceModelingPreview(withPaper, checkpointBatch0);
assert.equal(checkpointPending?.layouts.length, 0, "an incomplete checkpoint never exposes mixed coordinates");
assert.equal(checkpointPending?.pendingLayoutCheckpoint?.receivedBatches.length, 1);
const checkpointComplete = reduceModelingPreview(checkpointPending, {
  ...checkpointBatch0,
  sequence: 4,
  layouts: [{ entityKind: "hotspot", entityId: "hotspot-1", x: 4, y: 5, z: 6 }],
  layoutCheckpoint: { ...checkpointBatch0.layoutCheckpoint, batchIndex: 1 },
});
assert.equal(checkpointComplete?.layouts.length, 2, "all checkpoint batches publish atomically");
assert.equal(checkpointComplete?.layoutCheckpoint?.id, 1);
assert.equal(checkpointComplete?.pendingLayoutCheckpoint, null);
const duplicate = reduceModelingPreview(withPaper, paperEvent);
assert.equal(duplicate?.sequence, 2);
assert.equal(duplicate?.counts.discardedEvents, 1);
const oldRun = reduceModelingPreview(withPaper, {
  ...paperEvent,
  operationId: "operation-old",
  sequence: 3,
});
assert.equal(oldRun?.operationId, "operation-current");
const oldRevision = reduceModelingPreview(withPaper, {
  ...paperEvent,
  inputLibraryRevision: 3,
  sequence: 3,
});
assert.equal(oldRevision?.inputLibraryRevision, 4);
const oldGeneration = reduceModelingPreview(withPaper, {
  ...paperEvent,
  generation: 1,
  sequence: 3,
});
assert.equal(oldGeneration?.generation, 2);
const foreignDatabase = reduceModelingPreview(withPaper, {
  ...paperEvent,
  databaseIdentity: "db-foreign",
  sequence: 3,
});
assert.equal(foreignDatabase?.databaseIdentity, "db-current");
const paused = reduceModelingPreview(withPaper, {
  ...base,
  sequence: 4,
  kind: "paper-batch",
  stage: "paused",
  status: "paused",
  counts: { ...withPaper.counts, emittedEvents: 4 },
});
assert.equal(paused?.status, "paused");
const resumed = reduceModelingPreview(paused, {
  ...base,
  sequence: 6,
  kind: "paper-batch",
  stage: "embedding",
  status: "running",
  counts: { ...paused.counts, emittedEvents: 6 },
});
assert.equal(resumed?.sequence, 6, "latest event updates counts; missing entities require a snapshot query");
const committed = reduceModelingPreview(withPaper, {
  ...base,
  sequence: 3,
  kind: "commit",
  stage: "complete",
  temporary: false,
  status: "committed",
  counts: { ...withPaper.counts, emittedEvents: 3 },
  snapshotId: "snapshot-1",
});
assert.equal(committed?.status, "committed");
assert.equal(committed?.temporary, false);
const lateAfterCommit = reduceModelingPreview(committed, {
  ...paperEvent,
  sequence: 4,
});
assert.equal(lateAfterCommit?.status, "committed");
assert.equal(lateAfterCommit?.sequence, 3);
assert.equal(selectNewerModelingPreview(committed, started), committed);
const recoveredAfterGap = {
  ...resumed,
  sequence: 9,
  counts: { ...resumed.counts, emittedEvents: 9 },
};
assert.equal(selectNewerModelingPreview(resumed, recoveredAfterGap).sequence, 9);
const cancelledStart = reduceModelingPreview(null, {
  ...base,
  operationId: "operation-cancelled",
  generation: 3,
});
const cancelled = reduceModelingPreview(cancelledStart, {
  ...base,
  operationId: "operation-cancelled",
  generation: 3,
  sequence: 2,
  kind: "cancelled",
  stage: "cancelled",
  status: "cancelled",
  terminalReason: "SEMANTIC_MODELING_CANCELLED",
});
assert.equal(cancelled?.status, "cancelled");
assert.equal(cancelled?.temporary, true);
const failedStart = reduceModelingPreview(null, {
  ...base,
  operationId: "operation-failed",
  generation: 4,
});
const failed = reduceModelingPreview(failedStart, {
  ...base,
  operationId: "operation-failed",
  generation: 4,
  sequence: 2,
  kind: "failed",
  stage: "failed",
  status: "failed",
  terminalReason: "SEMANTIC_MODELING_BACKEND_FAILED",
});
assert.equal(failed?.status, "failed");
assert.equal(failed?.temporary, true);
assert.equal(MODELING_PREVIEW_EVENT_NAME, "sidera-semantic-modeling-preview-v1");

console.log(JSON.stringify({
  status: "PASS",
  protocol: MODELING_PREVIEW_PROTOCOL_VERSION,
  uiThrottleMs: MODELING_PREVIEW_UI_THROTTLE_MS,
  reducerCases: [
    "start",
    "duplicate",
    "old-run",
    "old-revision",
    "old-generation",
    "database-switch",
    "pause-resume",
    "atomic-layout-checkpoint",
    "incomplete-checkpoint-recovery",
    "event-gap-recovery",
    "cancelled",
    "failed",
    "commit",
    "terminal-late-event",
    "recovery-selection",
  ],
}, null, 2));
