import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mock } from "node:test";

import {
  GALAXY_BIRTH_VISUAL_STATE_VERSION,
  reduceGalaxyBirthVisualState,
} from "../src/lib/galaxyBirthVisualState.ts";
import { MODELING_PREVIEW_PROTOCOL_VERSION, selectNewerModelingPreview } from "../src/lib/modelingPreview.ts";
import { createModelingPreviewRuntimeController } from "../src/lib/modelingPreviewRuntime.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const counts = {
  paperTotal: 3,
  paperProcessed: 0,
  paperCached: 0,
  paperInferred: 0,
  visiblePapers: 0,
  protoHotspots: 0,
  assignments: 0,
  layouts: 0,
  lineage: 0,
  emittedEvents: 1,
  coalescedLayouts: 0,
  discardedEvents: 0,
};
const versions = {
  algorithm: "v20",
  layout: "semantic-layout-v1",
  projection: "projection-v1",
  embeddingModel: "e5",
  embeddingRevision: "r1",
  hotspotIdentity: "hotspot-identity-v1",
};

function snapshot(overrides = {}) {
  return {
    protocolVersion: MODELING_PREVIEW_PROTOCOL_VERSION,
    operationId: "pipeline-manual-1",
    databaseIdentity: "db-a",
    projectId: "project-default",
    inputLibraryRevision: 7,
    generation: 1,
    sequence: 1,
    stage: "text-preparation",
    temporary: true,
    status: "running",
    versions,
    counts,
    papers: [],
    hotspots: [],
    assignments: [],
    layouts: [],
    lineage: [],
    snapshotId: null,
    terminalReason: null,
    updatedAtMs: 1,
    ...overrides,
  };
}

function event(value, kind, overrides = {}) {
  return {
    ...value,
    kind,
    batch: { start: 0, end: value.papers.length, total: value.counts.paperTotal },
    ...overrides,
  };
}

const paperBatch = snapshot({
  sequence: 2,
  stage: "embedding",
  counts: { ...counts, paperProcessed: 2, paperCached: 1, paperInferred: 1, visiblePapers: 2, emittedEvents: 2 },
  papers: [
    { paperId: "paper-b", slot: "slot-20", embeddingState: "inferred", representative: false },
    { paperId: "paper-a", slot: "slot-10", embeddingState: "cached", representative: true },
  ],
});
let visual = reduceGalaxyBirthVisualState(null, { snapshot: paperBatch, lastEventKind: "paper-batch" });
assert.ok(visual);
assert.equal(visual.version, GALAXY_BIRTH_VISUAL_STATE_VERSION);
assert.deepEqual(visual.papers.map((paper) => paper.paperId), ["paper-a", "paper-b"]);
assert.deepEqual(visual.papers.map((paper) => paper.particleIndex), [0, 1]);
assert.equal(visual.diagnostics.identityReplacementCount, 0);

const indices = new Map(visual.papers.map((paper) => [paper.paperId, paper.particleIndex]));
const assigned = snapshot({
  ...paperBatch,
  sequence: 3,
  stage: "layout",
  counts: {
    ...paperBatch.counts,
    protoHotspots: 1,
    assignments: 2,
    layouts: 2,
    emittedEvents: 3,
  },
  hotspots: [{ hotspotId: "hotspot-1", label: "Initial", field: "AI", paperCount: 2 }],
  assignments: [
    { paperId: "paper-a", hotspotId: "hotspot-1" },
    { paperId: "paper-b", hotspotId: "hotspot-1" },
  ],
  layouts: [
    { entityKind: "paper", entityId: "paper-a", x: 1, y: 2, z: 3 },
    { entityKind: "hotspot", entityId: "hotspot-1", x: 4, y: 5, z: 6 },
  ],
});
visual = reduceGalaxyBirthVisualState(visual, { snapshot: assigned, lastEventKind: "layout-delta" });
assert.equal(visual.papers.find((paper) => paper.paperId === "paper-a")?.phase, "layout-ready");
assert.equal(visual.papers.find((paper) => paper.paperId === "paper-b")?.phase, "assigned");
assert.equal(visual.hotspots[0].targetPosition?.z, 6);
assert.deepEqual(new Map(visual.papers.map((paper) => [paper.paperId, paper.particleIndex])), indices);

const repaired = snapshot({
  ...assigned,
  papers: [
    ...assigned.papers,
    { paperId: "paper-c", slot: "slot-30", embeddingState: "cached", representative: false },
  ],
  counts: { ...assigned.counts, paperProcessed: 3, paperCached: 2, visiblePapers: 3 },
});
visual = reduceGalaxyBirthVisualState(visual, {
  snapshot: repaired,
  recoveredFromBackend: true,
});
assert.equal(visual.papers.length, 3, "same-sequence authority repairs missing entities");
assert.equal(visual.papers.find((paper) => paper.paperId === "paper-a")?.particleIndex, indices.get("paper-a"));
assert.equal(visual.papers.find((paper) => paper.paperId === "paper-c")?.particleIndex, 2);
assert.equal(visual.sourceKind, "snapshot-recovery");
assert.equal(visual.diagnostics.recoveryMergeCount, 1);

const duplicateRepair = snapshot({
  ...repaired,
  papers: [...repaired.papers, repaired.papers[0]],
});
visual = reduceGalaxyBirthVisualState(visual, {
  snapshot: duplicateRepair,
  recoveredFromBackend: true,
});
assert.equal(visual.papers.length, 3, "duplicate paper IDs retain one visual owner");
assert.equal(visual.diagnostics.duplicatePaperCount, 1);
assert.equal(visual.papers.find((paper) => paper.paperId === "paper-a")?.particleIndex, indices.get("paper-a"));

const renamed = snapshot({
  ...repaired,
  sequence: 4,
  counts: { ...repaired.counts, lineage: 1, emittedEvents: 4 },
  hotspots: [{ hotspotId: "hotspot-1", label: "Renamed", field: "AI", paperCount: 3 }],
  lineage: [{
    fromHotspotId: "hotspot-0",
    toHotspotId: "hotspot-1",
    relationType: "continue",
    memberOverlap: 0.75,
    identityKeyMatch: true,
  }],
});
visual = reduceGalaxyBirthVisualState(visual, { snapshot: renamed, lastEventKind: "lineage-delta" });
assert.equal(visual.hotspots.length, 1);
assert.equal(visual.hotspots[0].label, "Renamed");
assert.equal(visual.lineage.length, 1);
assert.equal(visual.diagnostics.identityReplacementCount, 0);

const committed = snapshot({
  ...renamed,
  sequence: 5,
  stage: "complete",
  status: "committed",
  temporary: false,
  snapshotId: "v20-snapshot-1",
  counts: { ...renamed.counts, emittedEvents: 5 },
});
const committedVisual = reduceGalaxyBirthVisualState(visual, { snapshot: committed, lastEventKind: "commit" });
assert.equal(committedVisual?.handoffReady, true);
assert.equal(committedVisual?.terminal, true);
assert.equal(reduceGalaxyBirthVisualState(committedVisual, { snapshot: renamed }), committedVisual, "older state cannot rewind terminal state");

for (const status of ["cancelled", "failed"]) {
  const terminal = snapshot({ operationId: `agent-${status}`, status, stage: status, sequence: 2 });
  const state = reduceGalaxyBirthVisualState(null, { snapshot: terminal, lastEventKind: status });
  assert.equal(state?.terminal, true);
  assert.equal(state?.handoffReady, false);
  assert.equal(state?.papers.length, 0, `${status} does not synthesize entities`);
}

const agentRun = snapshot({ operationId: "agent-operation-1", generation: 2, papers: paperBatch.papers });
const agentVisual = reduceGalaxyBirthVisualState(committedVisual, { snapshot: agentRun, lastEventKind: "start" });
assert.equal(agentVisual?.runKey.operationId, "agent-operation-1");
assert.equal(agentVisual?.papers[0].particleIndex, 0, "new run resets the allocation registry");
const switchedBack = reduceGalaxyBirthVisualState(agentVisual, {
  snapshot: snapshot({ operationId: "pipeline-manual-2", generation: 3, papers: [paperBatch.papers[1]] }),
  lastEventKind: "start",
});
assert.equal(switchedBack?.papers.length, 1);
assert.equal(switchedBack?.papers[0].particleIndex, 0, "A-B-A does not retain the previous owner");

const capacityPapers = Array.from({ length: 4097 }, (_, index) => ({
  paperId: `paper-${String(index).padStart(4, "0")}`,
  slot: `slot-${String(index).padStart(4, "0")}`,
  embeddingState: "cached",
  representative: index === 4096,
}));
const capacityVisual = reduceGalaxyBirthVisualState(null, {
  snapshot: snapshot({
    operationId: "capacity-run",
    counts: { ...counts, paperTotal: 4097, paperProcessed: 4097, paperCached: 4097, visiblePapers: 4097 },
    papers: capacityPapers,
  }),
});
assert.equal(capacityVisual?.papers.length, 4097, "adapter does not apply a second truncation");
assert.equal(new Set(capacityVisual?.papers.map((paper) => paper.particleIndex)).size, 4097);
assert.equal(capacityVisual?.diagnostics.identityReplacementCount, 0);

let eventHandler;
let listenCalls = 0;
let unlistenCalls = 0;
let queryCalls = 0;
const authoritativeGap = snapshot({
  ...repaired,
  sequence: 4,
  counts: { ...repaired.counts, emittedEvents: 4 },
});
const queryQueue = [paperBatch, authoritativeGap];
const controller = createModelingPreviewRuntimeController({
  databaseDir: "D:/library-a",
  projectId: "project-default",
  scopeKey: "scope-a",
  uiThrottleMs: 0,
  recoveryIntervalMs: 60_000,
}, {
  querySnapshot: async () => {
    queryCalls += 1;
    return queryQueue.shift() ?? authoritativeGap;
  },
  listen: async (handler) => {
    listenCalls += 1;
    eventHandler = handler;
    return () => { unlistenCalls += 1; };
  },
});
const observed = [];
controller.subscribe((state) => observed.push(state));
controller.start();
controller.start();
await tick();
assert.equal(listenCalls, 1, "idempotent start creates one event listener");
assert.equal(controller.getState().snapshot?.sequence, 2);
assert.equal(controller.getState().recoveredFromBackend, true);
eventHandler(event(paperBatch, "paper-batch", { projectId: "foreign-project", sequence: 3 }));
assert.equal(controller.getState().snapshot?.sequence, 2, "foreign project is ignored");
eventHandler(event(paperBatch, "paper-batch", { databaseIdentity: "db-foreign", sequence: 3 }));
assert.equal(controller.getState().snapshot?.sequence, 2, "foreign database is ignored");
eventHandler(event(repaired, "paper-batch", { sequence: 4 }));
await tick();
assert.ok(queryCalls >= 2, "sequence gap triggers authoritative recovery");
assert.equal(controller.getState().snapshot?.papers.length, 3);
eventHandler(event(committed, "commit"));
assert.equal(controller.getState().snapshot?.status, "committed");
controller.dispose();
controller.dispose();
assert.equal(unlistenCalls, 1, "listener release is idempotent");
assert.ok(observed.length > 0);

let remountUnlisten = 0;
const remountController = createModelingPreviewRuntimeController({
  databaseDir: "D:/library-a",
  projectId: "project-default",
  scopeKey: "scope-a",
  uiThrottleMs: 0,
  recoveryIntervalMs: 60_000,
}, {
  querySnapshot: async () => committed,
  listen: async () => () => { remountUnlisten += 1; },
});
remountController.start();
await tick();
assert.equal(remountController.getState().snapshot?.status, "committed", "remount restores the authoritative backend snapshot");
assert.equal(remountController.getState().recoveredFromBackend, true);
remountController.dispose();
assert.equal(remountUnlisten, 1);

// Exercise the real two-second polling path through runtime -> visual state.
// Synchronization diagnostics may change; unchanged authority must not produce
// a new visual state or replay the current checkpoint.
mock.timers.enable({ apis: ["setInterval"] });
let pollAuthority = structuredClone(assigned);
let pollVisual = null;
const pollController = createModelingPreviewRuntimeController({
  databaseDir: "D:/library-a", projectId: "project-default", scopeKey: "poll-scope", uiThrottleMs: 0,
}, {
  querySnapshot: async () => structuredClone(pollAuthority),
  listen: async () => () => {},
});
try {
  pollController.subscribe((next) => {
    pollVisual = reduceGalaxyBirthVisualState(pollVisual, {
      snapshot: next.snapshot,
      lastEventKind: next.lastEventKind,
      recoveredFromBackend: next.recoveredFromBackend,
      updateMeta: next.updateMeta,
    });
  });
  pollController.start();
  await tick();
  const firstPollSnapshot = pollController.getState().snapshot;
  const firstPollMeta = pollController.getState().updateMeta;
  const firstPollVisual = pollVisual;
  assert.equal(firstPollMeta.reason, "initial-subscription");
  mock.timers.tick(2_000);
  await tick();
  assert.equal(pollController.getState().snapshot, firstPollSnapshot, "equivalent query retains authoritative reference");
  assert.equal(pollController.getState().updateMeta, firstPollMeta, "periodic diagnostics do not increment visual updateId");
  assert.equal(pollVisual, firstPollVisual, "two-second poll does not recreate the visible state");
  pollAuthority = { ...structuredClone(assigned), updatedAtMs: 999, papers: [...assigned.papers].reverse() };
  await pollController.queryNow("periodic-poll");
  assert.equal(pollVisual, firstPollVisual, "query ordering and timestamps are not visual changes");

  pollAuthority = { ...structuredClone(repaired), layoutCheckpoint: {
    id: 1, processed: 3, total: 3, provisional: false, batchIndex: 0, batchCount: 1,
  } };
  await pollController.queryNow("sequence-gap");
  const repairedPollMeta = pollController.getState().updateMeta;
  assert.equal(repairedPollMeta.reason, "sequence-gap");
  assert.equal(repairedPollMeta.change, "checkpoint");
  assert.equal(repairedPollMeta.updateId, firstPollMeta.updateId + 1);
  assert.equal(pollVisual.papers.length, 3, "same-sequence query still repairs missing entities");
  assert.equal(pollVisual.papers.find((paper) => paper.paperId === "paper-a").particleIndex, indices.get("paper-a"));
  const repairedPollVisual = pollVisual;
  await pollController.queryNow("periodic-poll");
  assert.equal(pollVisual, repairedPollVisual, "the repaired checkpoint is not replayed by a repeated query");
} finally {
  pollController.dispose();
  mock.timers.reset();
}

// An authoritative query at the same sequence can complete a missing batch,
// while a query containing only the older completed checkpoint must preserve
// a newer in-flight batch already delivered by events.
const completeCheckpoint = { id: 1, processed: 3, total: 3, provisional: false, batchIndex: 1, batchCount: 2 };
const pendingSnapshot = snapshot({
  ...repaired,
  sequence: 9,
  layouts: [],
  pendingLayoutCheckpoint: { checkpoint: completeCheckpoint, receivedBatches: [1], layouts: assigned.layouts.slice(1) },
});
assert.equal(selectNewerModelingPreview(pendingSnapshot, { ...pendingSnapshot, pendingLayoutCheckpoint: null }), pendingSnapshot,
  "a query exposing only complete checkpoints preserves a newer in-flight event batch");
const completedSnapshot = selectNewerModelingPreview(pendingSnapshot, {
  ...pendingSnapshot, layouts: assigned.layouts, layoutCheckpoint: completeCheckpoint, pendingLayoutCheckpoint: null,
});
assert.equal(completedSnapshot.pendingLayoutCheckpoint, null);
assert.equal(completedSnapshot.layouts.length, 2, "same-sequence authority atomically publishes the complete checkpoint");
assert.equal(selectNewerModelingPreview(committed, { ...committed, status: "running", temporary: true }), committed,
  "same-sequence late running state cannot undo a terminal result");
for (const terminalStatus of ["committed", "cancelled", "failed"]) {
  const terminalSnapshot = { ...committed, status: terminalStatus, snapshotId: terminalStatus === "committed" ? committed.snapshotId : null };
  for (const incomingStatus of ["committed", "cancelled", "failed"]) {
    if (incomingStatus === terminalStatus) continue;
    assert.equal(selectNewerModelingPreview(terminalSnapshot, {
      ...terminalSnapshot, status: incomingStatus, sequence: terminalSnapshot.sequence + 1,
    }), terminalSnapshot, "an authority response cannot exchange terminal outcomes in the same run");
  }
}
assert.equal(selectNewerModelingPreview(committed, { ...committed, snapshotId: "wrong-terminal-snapshot", sequence: committed.sequence + 1 }), committed,
  "a terminal authority response cannot change the committed snapshot identity");
assert.equal(selectNewerModelingPreview(committed, { ...committed, snapshotId: null }), committed,
  "a partial authority response cannot erase a committed snapshot identity");
const terminalRepair = selectNewerModelingPreview(committed, { ...committed, papers: [...committed.papers, { ...committed.papers[0], paperId: "terminal-repaired-paper", slot: 999 }] });
assert.equal(terminalRepair.papers.length, committed.papers.length + 1,
  "same-terminal same-sequence authority may still repair missing entities");

let lateEventHandler;
let resolveLateQuery;
let slowQuery = false;
let lateAuthority = paperBatch;
const lateController = createModelingPreviewRuntimeController({
  databaseDir: "D:/library-a", projectId: "project-default", scopeKey: "late-scope", uiThrottleMs: 0, recoveryIntervalMs: 60_000,
}, {
  querySnapshot: async () => slowQuery
    ? new Promise((resolve) => { resolveLateQuery = resolve; })
    : structuredClone(lateAuthority),
  listen: async (handler) => { lateEventHandler = handler; return () => {}; },
});
try {
  const lateObserved = [];
  lateController.subscribe((next) => lateObserved.push(next.snapshot?.operationId));
  lateController.start();
  await tick();
  slowQuery = true;
  const oldQuery = lateController.queryNow("periodic-poll");
  await tick();
  const newRun = snapshot({ operationId: "agent-operation-new", generation: 2 });
  lateEventHandler(event(newRun, "start"));
  const afterNewRun = lateObserved.length;
  slowQuery = false;
  lateAuthority = newRun;
  resolveLateQuery({ ...committed, sequence: 999 });
  await oldQuery;
  await tick();
  assert.equal(lateController.getState().snapshot.operationId, newRun.operationId,
    "query issued before a new operation cannot reintroduce an older run");
  assert.ok(lateObserved.slice(afterNewRun).every((operationId) => operationId === newRun.operationId));
  const newRunMeta = lateController.getState().updateMeta;
  slowQuery = true;
  const beforeCommitQuery = lateController.queryNow("periodic-poll");
  await tick();
  const newCommit = { ...newRun, sequence: 2, status: "committed", temporary: false, snapshotId: "new-snapshot" };
  lateEventHandler(event(newCommit, "commit"));
  const committedMeta = lateController.getState().updateMeta;
  slowQuery = false;
  resolveLateQuery(newRun);
  await beforeCommitQuery;
  assert.equal(lateController.getState().snapshot.status, "committed");
  assert.equal(lateController.getState().updateMeta, committedMeta, "late pre-commit query produces no visual update");
  assert.ok(committedMeta.updateId > newRunMeta.updateId);
} finally {
  lateController.dispose();
}

// A contiguous commit may advertise representatives whose paper batch was
// missed. Terminal status stops normal polling, but must not strand that gap.
mock.timers.enable({ apis: ["setInterval"] });
let terminalEventHandler;
let terminalAuthority = assigned;
let terminalQueryCalls = 0;
const terminalController = createModelingPreviewRuntimeController({
  databaseDir: "D:/library-a", projectId: "project-default", scopeKey: "terminal-repair", uiThrottleMs: 0,
}, {
  querySnapshot: async () => { terminalQueryCalls += 1; return structuredClone(terminalAuthority); },
  listen: async (handler) => { terminalEventHandler = handler; return () => {}; },
});
try {
  terminalController.start();
  await tick();
  terminalAuthority = { ...repaired, sequence: assigned.sequence + 1, status: "committed", temporary: false, snapshotId: "terminal-complete" };
  terminalEventHandler(event(terminalAuthority, "commit", { papers: [], hotspots: [], assignments: [], layouts: [], lineage: [] }));
  await tick();
  assert.equal(terminalQueryCalls, 2, "incomplete terminal event triggers an immediate authority repair");
  assert.equal(terminalController.getState().snapshot.papers.length, 3);
  assert.equal(terminalController.getState().updateMeta.reason, "terminal-repair");
  mock.timers.tick(20_000);
  await tick();
  assert.equal(terminalQueryCalls, 2, "complete terminal state does not keep polling");
} finally {
  terminalController.dispose();
  mock.timers.reset();
}

mock.timers.enable({ apis: ["setInterval"] });
let boundedQueries = 0;
let boundedAuthority = { ...committed, papers: [], counts: { ...committed.counts, visiblePapers: 3 } };
const boundedController = createModelingPreviewRuntimeController({
  databaseDir: "D:/library-a", projectId: "project-default", scopeKey: "bounded-terminal-repair", uiThrottleMs: 0,
}, {
  querySnapshot: async () => { boundedQueries += 1; return structuredClone(boundedAuthority); },
  listen: async () => () => {},
});
try {
  boundedController.start();
  await tick();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    mock.timers.tick(2_000);
    await tick();
  }
  assert.equal(boundedQueries, 4, "one initial query plus at most three automatic terminal repairs");
  boundedAuthority = { ...boundedAuthority, papers: repaired.papers };
  await boundedController.queryNow("explicit-refresh");
  assert.equal(boundedQueries, 5, "explicit user refresh remains available after automatic repair budget");
  assert.equal(boundedController.getState().snapshot.papers.length, 3);
} finally {
  boundedController.dispose();
  mock.timers.reset();
}

const hookSource = await readFile(path.join(root, "src/lib/useModelingPreviewRuntime.ts"), "utf8");
const appSource = await readFile(path.join(root, "src/App.tsx"), "utf8");
assert.match(hookSource, /const runtimeLeases = new Map/);
assert.match(hookSource, /Defer disposal through the StrictMode cleanup\/remount window/);
assert.match(appSource, /useModelingPreviewRuntime\(/);
assert.doesNotMatch(appSource.slice(appSource.indexOf("function PipelineView")), /listenSemanticModelingPreview/);
assert.match(appSource, /data-galaxy-birth-identity-replacements/);

console.log(JSON.stringify({
  status: "PASS",
  protocol: MODELING_PREVIEW_PROTOCOL_VERSION,
  visualState: GALAXY_BIRTH_VISUAL_STATE_VERSION,
  manualAndAgentOperations: "PASS",
  stableParticleOwnership: "PASS",
  identityReplacementCount: 0,
  authoritativeRecovery: "PASS",
  periodicPollPreservesVisualState: "PASS",
  sameSequenceCheckpointRepair: "PASS",
  lateQueryIsolation: "PASS",
  boundedTerminalRepair: "PASS",
  strictModeLeaseAndIdempotentListener: "PASS",
  terminalStates: ["commit", "cancelled", "failed"],
  capacity: { ordinary: 4096, representatives: 1, retained: 4097 },
  canvasIntegration: "PASS_SEPARATE_GALAXY_BIRTH_CANVAS_AUDIT",
}, null, 2));
