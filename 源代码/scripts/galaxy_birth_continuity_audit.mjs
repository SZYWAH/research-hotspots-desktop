import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { mock } from "node:test";
import { MODELING_PREVIEW_PROTOCOL_VERSION } from "../src/lib/modelingPreview.ts";
import { createModelingPreviewRuntimeController } from "../src/lib/modelingPreviewRuntime.ts";
import { galaxyBirthRunKey, reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";
import {
  advanceGalaxyBirthNarrative,
  createGalaxyBirthNarrativeState,
  galaxyBirthNarrativeReadyForHandoff,
  ingestGalaxyBirthNarrativeState,
} from "../src/lib/galaxyBirthNarrativeState.ts";
import { advanceGalaxyBirthPlaybackClock, createGalaxyBirthPlaybackClock } from "../src/lib/galaxyBirthPlaybackClock.ts";
import {
  advanceGalaxyBirthCanvas,
  createGalaxyBirthCanvasRegistry,
  finalizeGalaxyBirthHandoff,
  prepareGalaxyBirthHandoff,
  readGalaxyBirthCanvasFrame,
  reconcileGalaxyBirthPreview,
  setGalaxyBirthPaperDensity,
} from "../src/lib/galaxyBirthCanvasState.ts";
import { advanceGalaxyBirthDensity, createGalaxyBirthDensityState } from "../src/lib/galaxyBirthDensity.ts";
import { transformGalaxyBirthPaperPositionFromCenters } from "../src/lib/galaxyBirthPresentationTransform.ts";

const PAPER_TOTAL = 25_463;
const HOTSPOT_TOTAL = 160;
const PREVIEW_TOTAL = 6_401;
const ORDINARY_PREVIEW_TOTAL = 4_096;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const paperId = (index) => `paper-${String(index).padStart(5, "0")}`;
const hotspotId = (index) => `hotspot-${String(index).padStart(3, "0")}`;

// Source-only integration checks complement the executed pure-state chain.
// The legacy hotspot shader consumes ambientTimeSeconds too, so freezing only
// the new dust/particle code would leave visible protostar breathing unpaused.
const canvasSource = readFileSync(new URL("../src/components/App17GalaxyCanvas.tsx", import.meta.url), "utf8");
assert.match(canvasSource, /if\s*\(birthRegistry\)\s*\{[^{}]*ambientTimeSeconds\s*=\s*birthStaticGate\s*\?\s*0\s*:\s*birthTick\.nowMs\s*\/\s*1_000\s*;[^{}]*applyAmbientVisuals\(\)/,
  "observer uses shared playback clock; static review explicitly freezes protostar time");
assert.match(canvasSource, /const\s+ambientTimelineActive\s*=\s*!birthRegistry\s*&&\s*!reduceMotion/,
  "legacy wall-clock ambient advancement must exclude the observer");

// Deterministic in-memory data, never copied from or written to the user's library.
const formalHotspots = Array.from({ length: HOTSPOT_TOTAL }, (_, index) => {
  const angle = index * Math.PI * (3 - Math.sqrt(5));
  const radius = 300 + (index % 19) * 18;
  return {
    id: hotspotId(index), field: `Field ${index % 15}`, topicId: index,
    title: `Hotspot ${index}`, label: `Hotspot ${index}`, summary: "", trend: "stable",
    paperCount: Math.floor((PAPER_TOTAL - 1 - index) / HOTSPOT_TOTAL) + 1,
    x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, z: Math.sin(index * 0.71) * 180,
    color: "#c6d8e8", size: 12, keywords: [],
  };
});
const formalPapers = Array.from({ length: PAPER_TOTAL }, (_, index) => {
  const hotspot = formalHotspots[index % HOTSPOT_TOTAL];
  const member = Math.floor(index / HOTSPOT_TOTAL);
  const angle = member * Math.PI * (3 - Math.sqrt(5));
  const radius = 12 + (member % 23) * 0.55;
  return {
    rawPaperId: paperId(index), scopedPaperId: `scope:${paperId(index)}`,
    field: hotspot.field, topicId: hotspot.topicId,
    x: hotspot.x + Math.cos(angle) * radius,
    y: hotspot.y + Math.sin(angle) * radius,
    z: hotspot.z + Math.sin(member * 0.91) * radius * 0.6,
    color: "#e8f0f8", size: 1.7,
  };
});
const papers = formalPapers.slice(0, PREVIEW_TOTAL).map((paper, index) => ({
  paperId: paper.rawPaperId, slot: `slot-${String(index).padStart(5, "0")}`,
  embeddingState: "cached", representative: index >= ORDINARY_PREVIEW_TOTAL,
}));
const assignments = papers.map((paper, index) => ({ paperId: paper.paperId, hotspotId: hotspotId(index % HOTSPOT_TOTAL) }));
const hotspots = formalHotspots.map((hotspot) => ({
  hotspotId: hotspot.id, label: hotspot.label, field: hotspot.field, paperCount: hotspot.paperCount,
}));
const counts = {
  paperTotal: PAPER_TOTAL, paperProcessed: PAPER_TOTAL, paperCached: PAPER_TOTAL, paperInferred: 0,
  visiblePapers: PREVIEW_TOTAL, protoHotspots: HOTSPOT_TOTAL, assignments: PAPER_TOTAL,
  layouts: 0, lineage: 0, emittedEvents: 1, coalescedLayouts: 0, discardedEvents: 0,
};
const base = {
  protocolVersion: MODELING_PREVIEW_PROTOCOL_VERSION, operationId: "pipeline-continuity-25k",
  databaseIdentity: "in-memory-continuity-fixture", projectId: "project-default", inputLibraryRevision: 3,
  generation: 1, sequence: 1, stage: "cache-check", status: "running", temporary: true,
  versions: { algorithm: "v20", layout: "semantic-layout-v1", projection: "projection-v1", embeddingModel: "e5", embeddingRevision: "r1", hotspotIdentity: "hotspot-identity-v1" },
  counts, papers, hotspots, assignments, layouts: [], lineage: [], snapshotId: null, terminalReason: null, updatedAtMs: 1,
};
function checkpoint(id, sequence, provisional) {
  const multiplier = provisional ? 0.8 + id * 0.055 : 1;
  return {
    ...base, sequence, stage: provisional ? "incremental-layout" : "committing", updatedAtMs: sequence,
    counts: { ...counts, layouts: PREVIEW_TOTAL + HOTSPOT_TOTAL, emittedEvents: sequence },
    layouts: [
      ...formalPapers.slice(0, PREVIEW_TOTAL).map((paper) => ({ entityKind: "paper", entityId: paper.rawPaperId, x: paper.x * multiplier, y: paper.y * multiplier, z: paper.z * multiplier })),
      ...formalHotspots.map((hotspot) => ({ entityKind: "hotspot", entityId: hotspot.id, x: hotspot.x * multiplier, y: hotspot.y * multiplier, z: hotspot.z * multiplier })),
    ],
    layoutCheckpoint: { id, processed: provisional ? Math.min(PAPER_TOTAL, id * 8_192) : PAPER_TOTAL, total: PAPER_TOTAL, provisional, batchIndex: 25, batchCount: 26 },
  };
}
const finalCheckpoint = checkpoint(3, 4, false);
const committed = { ...finalCheckpoint, sequence: 5, stage: "complete", status: "committed", temporary: false, snapshotId: "continuity-snapshot-25k" };
const payload = {
  ready: true, message: "ready", source: "sqlite-cache", mode: "nebula", generatedAt: "fixture",
  snapshotId: committed.snapshotId, paperCount: PAPER_TOTAL, hotspotCount: HOTSPOT_TOTAL, topicCount: HOTSPOT_TOTAL,
  fields: Array.from(new Set(formalHotspots.map((hotspot) => hotspot.field))), papers: formalPapers, hotspots: formalHotspots,
};
const payloadDigestBefore = digest(payload);
const snapshotDigestBefore = digest(committed);
let authority = base;
let visual = null;
let narrative = null;
let registry = null;
let eventHandler;
let queryCount = 0;
let visualUpdates = 0;
let unlistenCount = 0;
let wallNowMs = 0;
const clock = createGalaxyBirthPlaybackClock(0, 0);
const appliedCheckpoints = [];
const retainedVisualIndices = new Map();

const runtime = createModelingPreviewRuntimeController({
  databaseDir: "in-memory://continuity-fixture", projectId: base.projectId, scopeKey: "continuity", uiThrottleMs: 0, recoveryIntervalMs: 2_000,
}, {
  querySnapshot: async () => { queryCount += 1; return structuredClone(authority); },
  listen: async (handler) => { eventHandler = handler; return () => { unlistenCount += 1; }; },
});
runtime.subscribe((runtimeState) => {
  const next = reduceGalaxyBirthVisualState(visual, {
    snapshot: runtimeState.snapshot,
    lastEventKind: runtimeState.lastEventKind,
    recoveredFromBackend: runtimeState.recoveredFromBackend,
    updateMeta: runtimeState.updateMeta,
  });
  if (!next || next === visual) return;
  visualUpdates += 1;
  visual = next;
  if (!narrative) {
    const created = createGalaxyBirthNarrativeState(next, clock.nowMs, { mode: "live-run" });
    narrative = created.state;
    registry = createGalaxyBirthCanvasRegistry(created.applyState ?? next, clock.nowMs);
    for (const paper of next.papers) retainedVisualIndices.set(paper.paperId, paper.particleIndex);
    return;
  }
  const ingested = ingestGalaxyBirthNarrativeState(narrative, next, clock.nowMs, {
    // Deliberately retain query provenance here: even this compatibility value
    // may not trigger a live-run reset in the narrative or registry.
    recovered: runtimeState.recoveredFromBackend,
  });
  narrative = ingested.state;
  if (ingested.applyState) reconcileGalaxyBirthPreview(registry, ingested.applyState, {
    nowMs: clock.nowMs, motionDurationMs: narrative.activeAnchor?.durationMs,
  });
});
function frame(deltaMs = 64, paused = false, hidden = false) {
  wallNowMs += deltaMs;
  advanceGalaxyBirthPlaybackClock(clock, wallNowMs, { paused, hidden });
  const advanced = advanceGalaxyBirthNarrative(narrative, clock.nowMs, paused || hidden);
  narrative = advanced.state;
  if (advanced.applyState) {
    appliedCheckpoints.push(advanced.applyState.layoutCheckpoint?.id ?? 0);
    reconcileGalaxyBirthPreview(registry, advanced.applyState, { nowMs: clock.nowMs, motionDurationMs: narrative.activeAnchor?.durationMs });
  }
  advanceGalaxyBirthCanvas(registry, clock.deltaSeconds, clock.nowMs, paused || hidden);
}
function animate(milliseconds) {
  let remaining = milliseconds;
  while (remaining > 0) {
    const delta = Math.min(64, remaining);
    frame(delta);
    remaining -= delta;
  }
}
async function poll() {
  mock.timers.tick(2_000);
  await tick();
}
const firstPositions = () => registry.slots.slice(0, 16).map((slot) => ({ ...slot.position }));

mock.timers.enable({ apis: ["setInterval"] });
try {
  runtime.start();
  await tick();
  assert.equal(visual.papers.length, PREVIEW_TOTAL);
  assert.equal(registry.capacity, PAPER_TOTAL);
  assert.equal(narrative.recoveredWithoutReplay, false, "a query-started live view is not hydrated");
  const initialVisual = visual;
  const initialSnapshot = runtime.getState().snapshot;
  animate(2_000);
  await poll();
  assert.equal(visual, initialVisual, "an unchanged two-second query produces no visual update");
  assert.equal(runtime.getState().snapshot, initialSnapshot);
  authority = checkpoint(1, 2, true);
  await poll();
  assert.deepEqual(narrative.queuedAnchors.map((anchor) => anchor.checkpointId), [1]);
  assert.equal(registry.diagnostics.layoutCheckpointId, 0, "query checkpoint queues instead of jumping positions");
  const queuedVisual = visual;
  const queuedPosition = firstPositions();
  await poll();
  assert.equal(visual, queuedVisual);
  assert.deepEqual(firstPositions(), queuedPosition);
  assert.deepEqual(narrative.queuedAnchors.map((anchor) => anchor.checkpointId), [1]);

  animate(7_000);
  assert.equal(narrative.activeAnchor.checkpointId, 1);
  const anchorStarted = narrative.activeAnchor.startedAtMs;
  const anchorDuration = narrative.activeAnchor.durationMs;
  const activePositions = firstPositions();
  await poll();
  assert.equal(narrative.activeAnchor.startedAtMs, anchorStarted);
  assert.equal(narrative.activeAnchor.durationMs, anchorDuration);
  assert.deepEqual(firstPositions(), activePositions, "duplicate authority does not perform immediate placement");

  authority = { ...checkpoint(1, 3, true), stage: "embedding" };
  await runtime.queryNow("explicit-refresh");
  assert.equal(narrative.activeAnchor.startedAtMs, anchorStarted, "same-checkpoint metadata cannot restart its path");
  assert.equal(narrative.activeAnchor.durationMs, anchorDuration);
  assert.deepEqual(firstPositions(), activePositions);

  const beforeLongFrame = clock.nowMs;
  frame(2_000);
  assert.equal(clock.deltaMs, 64);
  assert.equal(clock.nowMs - beforeLongFrame, 64, "long frame is not added to the narrative/path wall clock");
  assert.equal(narrative.activeAnchor.checkpointId, 1);
  assert.ok(registry.slots.some((slot) => slot && Math.hypot(slot.position.x - slot.finalTarget.x, slot.position.y - slot.finalTarget.y, slot.position.z - slot.finalTarget.z) > 0.1));

  frame(16, true);
  const pausedNow = clock.nowMs;
  const pausedPositions = firstPositions();
  const pausedAnchor = narrative.activeAnchor.startedAtMs;
  frame(10_000, true);
  assert.equal(clock.nowMs, pausedNow);
  assert.deepEqual(firstPositions(), pausedPositions);
  frame(16, false);
  assert.equal(clock.deltaMs, 0, "resume consumes no hidden pause interval");
  assert.equal(narrative.activeAnchor.startedAtMs, pausedAnchor);
  assert.deepEqual(firstPositions(), pausedPositions);
  frame(16, false, true);
  frame(10_000, false, true);
  frame(16, false, false);
  assert.equal(clock.deltaMs, 0);
  assert.deepEqual(firstPositions(), pausedPositions);

  authority = checkpoint(2, 4, true);
  await runtime.queryNow("sequence-gap");
  assert.equal(narrative.activeAnchor.checkpointId, 1);
  assert.deepEqual(narrative.queuedAnchors.map((anchor) => anchor.checkpointId), [2]);
  authority = { ...finalCheckpoint, sequence: 5 };
  await poll();
  assert.deepEqual(narrative.queuedAnchors.map((anchor) => anchor.checkpointId), [2, 3]);
  authority = { ...committed, sequence: 6 };
  eventHandler({ ...authority, kind: "commit", batch: { start: 0, end: 0, total: PAPER_TOTAL }, papers: [], hotspots: [], assignments: [], layouts: [], lineage: [] });
  assert.equal(visual.handoffReady, true);
  assert.equal(galaxyBirthNarrativeReadyForHandoff(narrative), false);
  assert.deepEqual(narrative.queuedAnchors.map((anchor) => anchor.checkpointId), [2, 3]);
  const afterCommitVisual = visual;
  await poll();
  assert.equal(visual, afterCommitVisual);
  assert.deepEqual(narrative.queuedAnchors.map((anchor) => anchor.checkpointId), [2, 3]);

  const positionsBeforePrepare = firstPositions();
  let preparationNow = 0;
  let preparationYields = 0;
  const prepared = await prepareGalaxyBirthHandoff(registry, visual, payload, {
    now: () => (preparationNow += 0.002), budgetMs: 4,
    yieldControl: async () => { preparationYields += 1; }, isCurrent: () => true,
  });
  assert.ok(prepared?.complete);
  assert.ok(preparationYields >= 10, "25K preparation yields repeatedly instead of one synchronous traversal");
  assert.deepEqual(firstPositions(), positionsBeforePrepare, "preparing formal data cannot reset visible preview positions");
  assert.equal(registry.slots.filter(Boolean).length, PAPER_TOTAL);
  assert.equal(registry.slots.filter((slot) => slot && !slot.previewMember).length, PAPER_TOTAL - PREVIEW_TOTAL);
  assert.ok(registry.slots.filter((slot) => slot && !slot.previewMember).every((slot) => slot.alpha === 0 && slot.densityAlpha === 0));
  assert.equal(registry.diagnostics.identityReplacementCount, 0);

  let completionSlices = 0;
  while (!galaxyBirthNarrativeReadyForHandoff(narrative) && completionSlices < 30) {
    animate(1_000);
    if (completionSlices % 2 === 0) await poll();
    completionSlices += 1;
  }
  assert.equal(galaxyBirthNarrativeReadyForHandoff(narrative), true);
  assert.deepEqual(appliedCheckpoints, [1, 2, 3], "every complete real checkpoint remains in order across polls and commit");
  const preHandoffPositions = firstPositions();
  assert.equal(finalizeGalaxyBirthHandoff(registry, visual, prepared, clock.nowMs), true);
  assert.deepEqual(firstPositions(), preHandoffPositions, "atomic style handoff has zero coordinate reset");
  for (const [id, index] of retainedVisualIndices) assert.equal(registry.paperIndexById.get(id), index);

  const density = createGalaxyBirthDensityState(galaxyBirthRunKey(visual.runKey), clock.nowMs);
  const densityPoints = readGalaxyBirthCanvasFrame(registry).papers.map((paper) => ({
    paperId: paper.paperId, x: paper.particleIndex % 10, y: Math.floor(paper.particleIndex / 10) % 10,
    inViewport: true, representative: paper.representative, previewMember: paper.previewMember,
  }));
  let densityNow = clock.nowMs;
  const densityIndicesBefore = new Map(registry.paperIndexById);
  for (let step = 0; step < 9; step += 1) {
    densityNow += 64;
    setGalaxyBirthPaperDensity(registry, advanceGalaxyBirthDensity(density, densityPoints, densityNow, { allowFormal: false }));
    advanceGalaxyBirthCanvas(registry, 0.064, densityNow, false);
  }
  assert.ok(registry.slots.filter((slot) => slot && !slot.previewMember).every((slot) => slot.densityAlpha === 0 && slot.alpha === 0), "unpreviewed formal papers stay hidden in global view");
  assert.ok(density.visibleCount <= PREVIEW_TOTAL - ORDINARY_PREVIEW_TOTAL + 16, "normal preview papers are density-capped while representatives remain");
  assert.ok(densityPoints.filter((point) => point.representative).every((point) => density.alphaByPaperId.get(point.paperId) === 1));

  // Near view admits formal detail only when screen separation makes it readable;
  // repeated LOD changes are opacity changes, never particle identity replacement.
  const detailPoints = densityPoints.map((point, index) => ({ ...point, x: (index % 200) * 4, y: Math.floor(index / 200) * 4 }));
  for (let step = 0; step < 9; step += 1) {
    densityNow += 64;
    setGalaxyBirthPaperDensity(registry, advanceGalaxyBirthDensity(density, detailPoints, densityNow, { allowFormal: true }));
    advanceGalaxyBirthCanvas(registry, 0.064, densityNow, false);
  }
  assert.ok(registry.slots.some((slot) => slot && !slot.previewMember && slot.alpha > 0));
  assert.deepEqual(registry.paperIndexById, densityIndicesBefore);
  assert.equal(registry.diagnostics.identityReplacementCount, 0);
  assert.equal(visual.diagnostics.identityReplacementCount, 0);
  assert.equal(digest(payload), payloadDigestBefore, "presentation and handoff do not alter original formal coordinates/hash");
  assert.equal(digest(committed), snapshotDigestBefore, "authoritative raw snapshot is immutable");

  // Explicit new-view hydration has the separate, deliberate immediate path.
  const hydratedNarrative = createGalaxyBirthNarrativeState(visual, 0, { mode: "hydrate-latest" });
  const hydratedRegistry = createGalaxyBirthCanvasRegistry(hydratedNarrative.applyState, 0, { hydrateLatest: true });
  assert.equal(hydratedNarrative.state.queuedAnchors.length, 0);
  assert.equal(hydratedNarrative.state.visualCheckpointId, 3);
  assert.ok(hydratedRegistry.slots.filter(Boolean).every((slot) => JSON.stringify(slot.position) === JSON.stringify(slot.finalTarget)));

  // Preparation can run ahead of the visual queue. Reverse formal order so
  // first-free allocation cannot accidentally agree with future preview slots.
  const firstBatch = {
    ...base, papers: base.papers.slice(0, ORDINARY_PREVIEW_TOTAL),
    assignments: base.assignments.slice(0, ORDINARY_PREVIEW_TOTAL),
  };
  const firstBatchVisual = reduceGalaxyBirthVisualState(null, { snapshot: firstBatch });
  const lateRegistry = createGalaxyBirthCanvasRegistry(firstBatchVisual, 0);
  const lateFinalVisual = reduceGalaxyBirthVisualState(firstBatchVisual, { snapshot: committed });
  const reversePayload = { ...payload, papers: [...payload.papers].reverse() };
  const latePrepared = await prepareGalaxyBirthHandoff(lateRegistry, lateFinalVisual, reversePayload, {
    yieldControl: async () => {},
  });
  assert.ok(latePrepared?.complete);
  assert.equal(lateRegistry.diagnostics.layoutCheckpointId, 0);
  assert.ok(lateRegistry.slots.filter((slot) => slot && !slot.previewMember).every((slot) => slot.alpha === 0));
  reconcileGalaxyBirthPreview(lateRegistry, lateFinalVisual, { nowMs: 12_000 });
  for (const paper of lateFinalVisual.papers) {
    assert.equal(lateRegistry.paperIndexById.get(paper.paperId), paper.particleIndex,
      "early formal preparation must reserve even not-yet-played representative indices");
    assert.equal(lateRegistry.slots[paper.particleIndex].previewMember, true);
  }
  assert.equal(lateRegistry.presentationTransform.sourceCoordinateFingerprint,
    latePrepared.transform.sourceCoordinateFingerprint,
    "future final checkpoint and preprepared formal papers use one presentation transform");
  const formalById = new Map(formalPapers.map((paper) => [paper.rawPaperId, paper]));
  const formalHotspotByTopic = new Map(formalHotspots.map((hotspot) => [`${hotspot.field}_${hotspot.topicId}`, hotspot]));
  for (const slot of lateRegistry.slots) {
    if (!slot || slot.previewMember) continue;
    const paper = formalById.get(slot.paperId);
    const hotspot = formalHotspotByTopic.get(`${paper.field}_${paper.topicId}`);
    const expected = transformGalaxyBirthPaperPositionFromCenters(lateRegistry.presentationTransform,
      hotspot.id, { x: paper.x, y: paper.y, z: paper.z });
    for (const axis of ["x", "y", "z"]) assert.ok(Math.abs(slot.finalTarget[axis] - expected[axis] * 0.0047) < 1e-10,
      "formal-only hidden targets share the played checkpoint's display coordinates");
  }
  assert.equal(lateRegistry.diagnostics.identityReplacementCount, 0);
  assert.equal(finalizeGalaxyBirthHandoff(lateRegistry, lateFinalVisual, latePrepared, 30_000), true);
  assert.equal(digest(payload), payloadDigestBefore);

  // A missed paper delta is different from an anchor not yet being played:
  // commit carries the complete count, but the same-sequence authority query
  // still needs to repair the entity set before any formal slots are allocated.
  const partialCommit = { ...committed,
    papers: committed.papers.slice(0, ORDINARY_PREVIEW_TOTAL),
    assignments: committed.assignments.slice(0, ORDINARY_PREVIEW_TOTAL),
  };
  const partialCommitVisual = reduceGalaxyBirthVisualState(firstBatchVisual, { snapshot: partialCommit });
  const repairRegistry = createGalaxyBirthCanvasRegistry(firstBatchVisual, 0);
  const repairIndicesBefore = new Map(repairRegistry.paperIndexById);
  const repairPositionsBefore = readGalaxyBirthCanvasFrame(repairRegistry).papers.map((paper) => ({ ...paper.position }));
  const rejectedPreparation = await prepareGalaxyBirthHandoff(repairRegistry, partialCommitVisual, reversePayload);
  assert.equal(rejectedPreparation, null, "incomplete committed preview must recover authority before preparation");
  assert.deepEqual(repairRegistry.paperIndexById, repairIndicesBefore);
  assert.deepEqual(readGalaxyBirthCanvasFrame(repairRegistry).papers.map((paper) => ({ ...paper.position })), repairPositionsBefore);
  assert.equal(repairRegistry.slots.filter(Boolean).length, ORDINARY_PREVIEW_TOTAL);
  const repairedFinalVisual = reduceGalaxyBirthVisualState(partialCommitVisual, {
    snapshot: committed, recoveredFromBackend: true,
  });
  assert.equal(repairedFinalVisual.sequence, partialCommitVisual.sequence);
  assert.equal(repairedFinalVisual.papers.length, PREVIEW_TOTAL);
  const repairedPrepared = await prepareGalaxyBirthHandoff(repairRegistry, repairedFinalVisual, reversePayload, {
    yieldControl: async () => {},
  });
  assert.ok(repairedPrepared?.complete);
  reconcileGalaxyBirthPreview(repairRegistry, repairedFinalVisual, { nowMs: 12_000 });
  for (const paper of repairedFinalVisual.papers) assert.equal(repairRegistry.paperIndexById.get(paper.paperId), paper.particleIndex);
  assert.equal(repairRegistry.diagnostics.identityReplacementCount, 0);
  assert.equal(repairRegistry.presentationTransform.sourceCoordinateFingerprint, repairedPrepared.transform.sourceCoordinateFingerprint);

  console.log(JSON.stringify({
    status: "PASS", scope: "runtime-visual-narrative-registry-in-memory-integration",
    fixture: { formalPapers: PAPER_TOTAL, hotspots: HOTSPOT_TOTAL, previewPapers: PREVIEW_TOTAL, ordinaryPreview: ORDINARY_PREVIEW_TOTAL, representatives: PREVIEW_TOTAL - ORDINARY_PREVIEW_TOTAL },
    polling: { intervalMs: 2_000, queries: queryCount, visualUpdates, unchangedQueriesCreateVisualUpdates: false },
    checkpointOrder: appliedCheckpoints, longWallFrameMs: 2_000, maximumPlaybackDeltaMs: 64, pausedWallIntervalMs: 10_000,
    handoff: { preparationYields, appendedHiddenPapers: PAPER_TOTAL - PREVIEW_TOTAL, coordinateResetCount: 0 },
    identityReplacementCount: registry.diagnostics.identityReplacementCount,
    finalSnapshotCoordinatesUnchanged: true, explicitHydrationWithoutReplay: true,
    lateRepresentativePreparation: { initialPreview: ORDINARY_PREVIEW_TOTAL, finalPreview: PREVIEW_TOTAL, reversedFormalOrder: true, exactParticleIndicesRetained: true, sharedTransform: true },
    sameSequenceAuthorityRepair: { incompletePrepareDeferred: true, slotsUnchangedUntilRepair: true, repairedPaperCount: PREVIEW_TOTAL },
    canvasSourceIntegration: { legacyAmbientClockExcluded: true, protostarUsesPlaybackClock: true },
    nativeVisualAcceptance: "UNVERIFIED", performanceBenchmark: "UNVERIFIED",
  }, null, 2));
} finally {
  runtime.dispose();
  mock.timers.reset();
}
assert.equal(unlistenCount, 1);
