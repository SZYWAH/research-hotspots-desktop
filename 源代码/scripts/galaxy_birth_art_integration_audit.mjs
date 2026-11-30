import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mock } from "node:test";
import { createGalaxyBirthArtReviewFixture } from "../src/lib/galaxyBirthArtReviewFixture.ts";
import {
  createGalaxyBirthArtisticLayoutFromPayload,
  mapGalaxyBirthArtisticPaperPosition,
} from "../src/lib/galaxyBirthArtisticLayout.ts";
import { createModelingPreviewRuntimeController } from "../src/lib/modelingPreviewRuntime.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";
import {
  GALAXY_BIRTH_ART_SAMPLE_TIMING,
  advanceGalaxyBirthNarrative,
  createGalaxyBirthNarrativeState,
  galaxyBirthNarrativeReadyForHandoff,
  ingestGalaxyBirthNarrativeState,
} from "../src/lib/galaxyBirthNarrativeState.ts";
import {
  advanceGalaxyBirthPlaybackClock,
  createGalaxyBirthPlaybackClock,
} from "../src/lib/galaxyBirthPlaybackClock.ts";
import {
  GALAXY_BIRTH_COORDINATE_SCALE,
  advanceGalaxyBirthCanvas,
  createGalaxyBirthCanvasRegistry,
  finalizeGalaxyBirthHandoff,
  prepareGalaxyBirthHandoff,
  reconcileGalaxyBirthPreview,
  setGalaxyBirthPresentationAdapter,
} from "../src/lib/galaxyBirthCanvasState.ts";

// Pure Node integration, no WebGL/renderer/window/database/embedding work. A
// geometrically real, anonymized V20 fixture is still a development replay,
// never evidence of real-time modeling or native visual/performance acceptance.
const fixture = createGalaxyBirthArtReviewFixture();
assert.deepEqual(fixture.size, { papers: 25_463, hotspots: 160, preview: 6_401, ordinary: 4_096 });
assert.deepEqual(GALAXY_BIRTH_ART_SAMPLE_TIMING, {
  chaosMs: 4_000, condensingMs: 7_000, singleFinalMs: 17_000,
  stabilizingMs: 7_000, budgetMs: 35_000,
});
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sourceDigest = digest(fixture);
const layout = createGalaxyBirthArtisticLayoutFromPayload(fixture.payload);
const copyPosition = (position) => ({ x: position.x, y: position.y, z: position.z });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const rawById = new Map(fixture.payload.papers.map((paper) => [paper.rawPaperId, paper]));

// Test adapter uses the same actual artistic mapper as the sample, with a
// deterministic non-semantic birth position. Adapter outputs are raw V20 units
// for targets and Canvas units for birth; Canvas performs the one .0047 scale.
const birth = (paperId) => {
  let seed = 2166136261;
  for (const character of paperId) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619) >>> 0;
  const angle = (seed / 0xffffffff) * Math.PI * 2;
  return { x: Math.cos(angle) * 0.8, y: Math.sin(angle) * 0.6, z: (seed % 97) / 97 - 0.5 };
};
const adapter = (mode) => ({
  mode, sourceFingerprint: layout.sourceFingerprint,
  paper: (paperId, hotspotId, raw) => mapGalaxyBirthArtisticPaperPosition(layout, {
    paperId, hotspotId, targetPosition: raw,
  }, mode),
  hotspot: (_hotspotId, raw) => copyPosition(raw),
  birth,
});
const artisticAdapter = adapter("artistic-spiral");
const semanticAdapter = adapter("semantic");
const finalRunning = {
  ...fixture.complete, status: "running", temporary: true, stage: "committing", snapshotId: null,
};
// A single missing representative simulates a lost batch entity. Counts and
// the complete layout checkpoint remain authoritative at the same sequence.
const repairPaper = finalRunning.papers.find((paper) => !fixture.base.papers.some((base) => base.paperId === paper.paperId));
assert.ok(repairPaper);
let authority = fixture.base;
let visual = null;
let narrative = null;
let registry = null;
let eventHandler;
let wallNowMs = 0;
let listenerCount = 0;
let unlistenCount = 0;
let queryCount = 0;
let visualUpdateCount = 0;
let frames = 0;
const clock = createGalaxyBirthPlaybackClock();
const startedAnchors = [];
const observedPhases = new Set();
const runtime = createModelingPreviewRuntimeController({
  databaseDir: "in-memory://art-real-geometry-integration", projectId: fixture.base.projectId,
  scopeKey: "art-real-geometry-integration", uiThrottleMs: 0, recoveryIntervalMs: 2_000,
}, {
  querySnapshot: async () => { queryCount += 1; return structuredClone(authority); },
  listen: async (handler) => {
    listenerCount += 1;
    eventHandler = handler;
    return () => { unlistenCount += 1; };
  },
});
const unsubscribe = runtime.subscribe((state) => {
  const next = reduceGalaxyBirthVisualState(visual, {
    snapshot: state.snapshot, lastEventKind: state.lastEventKind,
    recoveredFromBackend: state.recoveredFromBackend, updateMeta: state.updateMeta,
  });
  if (!next || next === visual) return;
  visual = next;
  visualUpdateCount += 1;
  if (!narrative) {
    const initialized = createGalaxyBirthNarrativeState(next, clock.nowMs, {
      mode: "live-run", timing: GALAXY_BIRTH_ART_SAMPLE_TIMING,
    });
    narrative = initialized.state;
    registry = createGalaxyBirthCanvasRegistry(initialized.applyState ?? next, clock.nowMs, {
      presentationAdapter: artisticAdapter,
    });
  } else {
    const ingested = ingestGalaxyBirthNarrativeState(narrative, next, clock.nowMs, {
      // Query provenance remains deliberately present: it must never reset an
      // existing live view, including its adapter or the 35-second timing.
      recovered: state.recoveredFromBackend,
    });
    narrative = ingested.state;
    if (ingested.applyState) reconcileGalaxyBirthPreview(registry, ingested.applyState, {
      nowMs: clock.nowMs, motionDurationMs: narrative.activeAnchor?.durationMs,
    });
  }
});
function frame(wallDeltaMs, options = {}) {
  wallNowMs += wallDeltaMs;
  advanceGalaxyBirthPlaybackClock(clock, wallNowMs, options);
  const previousAnchor = narrative.activeAnchor;
  const advanced = advanceGalaxyBirthNarrative(narrative, clock.nowMs, Boolean(options.paused || options.hidden));
  narrative = advanced.state;
  if (!previousAnchor && narrative.activeAnchor) startedAnchors.push({
    checkpointId: narrative.activeAnchor.checkpointId,
    startedAtMs: narrative.activeAnchor.startedAtMs,
    durationMs: narrative.activeAnchor.durationMs,
  });
  if (advanced.applyState) reconcileGalaxyBirthPreview(registry, advanced.applyState, {
    nowMs: clock.nowMs, motionDurationMs: narrative.activeAnchor?.durationMs,
  });
  advanceGalaxyBirthCanvas(registry, clock.deltaSeconds, clock.nowMs, Boolean(options.paused || options.hidden));
  observedPhases.add(narrative.phase);
  frames += 1;
}
function animateTo(playbackMs) {
  assert.ok(playbackMs >= clock.nowMs);
  while (clock.nowMs < playbackMs) frame(Math.min(64, playbackMs - clock.nowMs));
}
const positions = () => registry.renderPapers.map((paper) => copyPosition(paper.position));
const velocities = () => registry.renderPapers.map((paper) => copyPosition(paper.velocity));
const timingIdentity = () => ({
  startedAtMs: narrative.startedAtMs, chaosEndsAtMs: narrative.chaosEndsAtMs,
  condensingEndsAtMs: narrative.condensingEndsAtMs,
  active: narrative.activeAnchor && {
    id: narrative.activeAnchor.checkpointId, startedAtMs: narrative.activeAnchor.startedAtMs,
    durationMs: narrative.activeAnchor.durationMs,
  },
  queued: narrative.queuedAnchors.map((anchor) => anchor.checkpointId),
});
async function periodicPoll() {
  const before = timingIdentity();
  const beforePositions = positions();
  const beforeVelocities = velocities();
  mock.timers.tick(2_000);
  await tick();
  assert.deepEqual(timingIdentity(), before, "a two-second query cannot consume/restart the visual path");
  assert.deepEqual(positions(), beforePositions, "polling cannot place particles immediately");
  assert.deepEqual(velocities(), beforeVelocities, "polling cannot zero live velocity");
}

mock.timers.enable({ apis: ["setInterval"] });
try {
  runtime.start();
  runtime.start();
  await tick();
  assert.equal(listenerCount, 1, "shared runtime start is idempotent");
  assert.equal(visual.papers.length, fixture.size.ordinary);
  assert.equal(registry.capacity, fixture.size.papers);
  assert.equal(narrative.recoveredWithoutReplay, false, "query-first live intent must still animate");
  assert.equal(narrative.chaosEndsAtMs, 4_000);
  assert.equal(narrative.condensingEndsAtMs, 11_000);
  const initialIndices = new Map(registry.paperIndexById);
  animateTo(2_000);
  await periodicPoll();
  authority = {
    ...finalRunning,
    papers: finalRunning.papers.filter((paper) => paper.paperId !== repairPaper.paperId),
    assignments: finalRunning.assignments.filter((item) => item.paperId !== repairPaper.paperId),
  };
  await runtime.queryNow("sequence-gap");
  assert.deepEqual(narrative.queuedAnchors.map((anchor) => anchor.checkpointId), [1]);
  assert.equal(registry.diagnostics.layoutCheckpointId, 0);
  assert.equal(visual.papers.length, fixture.size.preview - 1);
  const repairUpdateId = runtime.getState().updateMeta.updateId;
  authority = finalRunning;
  await runtime.queryNow("incomplete-checkpoint");
  assert.equal(visual.sequence, finalRunning.sequence);
  assert.equal(visual.papers.length, fixture.size.preview);
  assert.ok(runtime.getState().updateMeta.updateId > repairUpdateId);
  assert.deepEqual(narrative.queuedAnchors.map((anchor) => anchor.checkpointId), [1]);
  assert.equal(registry.diagnostics.layoutCheckpointId, 0, "repair adds truth without prematurely showing its endpoint");

  animateTo(3_999);
  assert.equal(narrative.phase, "chaos");
  animateTo(4_000);
  assert.equal(narrative.phase, "condensing");
  await periodicPoll();
  for (const at of [6_000, 8_000, 10_000]) { animateTo(at); await periodicPoll(); }
  animateTo(10_999);
  assert.equal(narrative.phase, "condensing");
  animateTo(11_000);
  assert.equal(narrative.phase, "attracting");
  assert.equal(narrative.activeAnchor.durationMs, 17_000);
  assert.equal(registry.motionDurationMs, 17_000, "the Canvas must not clamp the sample back to an old shorter path");
  assert.equal(registry.renderPapers.length, fixture.size.preview);
  for (const [id, index] of initialIndices) assert.equal(registry.paperIndexById.get(id), index);
  animateTo(12_000);
  await periodicPoll();

  const beforeLongFrame = clock.nowMs;
  frame(2_000);
  assert.equal(clock.nowMs - beforeLongFrame, 64, "two seconds of wall stall consume only one bounded visual tick");
  assert.equal(narrative.activeAnchor.startedAtMs, 11_000);
  assert.ok(registry.renderPapers.some((slot) => distance(slot.position, slot.finalTarget) > 0.01));
  frame(16, { paused: true });
  const pauseNow = clock.nowMs;
  const pausePositions = positions();
  const pauseVelocity = velocities();
  const pauseTiming = timingIdentity();
  frame(10_000, { paused: true });
  assert.equal(clock.nowMs, pauseNow);
  assert.deepEqual(positions(), pausePositions);
  assert.deepEqual(velocities(), pauseVelocity);
  assert.deepEqual(timingIdentity(), pauseTiming);
  frame(16);
  assert.equal(clock.deltaMs, 0, "resume does not catch up the paused wall interval");
  frame(10_000, { hidden: true });
  assert.equal(clock.nowMs, pauseNow);
  frame(16);
  assert.equal(clock.deltaMs, 0, "visibility resume does not catch up hidden time");

  animateTo(14_000);
  await periodicPoll();
  const liveTiming = timingIdentity();
  const livePositions = positions();
  // A second mounted consumer hydrates itself, not the application-level source
  // or the first view's active attraction path.
  const restored = createGalaxyBirthNarrativeState(visual, 0, {
    mode: "hydrate-latest", timing: GALAXY_BIRTH_ART_SAMPLE_TIMING,
  });
  const restoredRegistry = createGalaxyBirthCanvasRegistry(restored.applyState, 0, {
    hydrateLatest: true, presentationAdapter: artisticAdapter,
  });
  assert.equal(restored.state.queuedAnchors.length, 0);
  assert.equal(restored.state.recoveredWithoutReplay, true);
  assert.equal(restored.state.visualCheckpointId, 1);
  assert.ok(restoredRegistry.renderPapers.every((slot) => distance(slot.position, slot.finalTarget) === 0));
  assert.deepEqual(timingIdentity(), liveTiming);
  assert.deepEqual(positions(), livePositions);
  assert.equal(listenerCount, 1);

  authority = { ...finalRunning, sequence: 3, stage: "committing", updatedAtMs: 15_000 };
  const beforeMetadata = timingIdentity();
  await runtime.queryNow("explicit-refresh");
  assert.deepEqual(timingIdentity(), beforeMetadata, "metadata-only changes keep the 17-second path");
  for (const at of [16_000, 18_000, 20_000]) { animateTo(at); await periodicPoll(); }
  authority = { ...fixture.complete, sequence: 4, updatedAtMs: 20_000 };
  eventHandler({
    ...authority, kind: "commit", batch: { start: 0, end: 0, total: fixture.size.papers },
    papers: [], hotspots: [], assignments: [], layouts: [], lineage: [],
  });
  assert.equal(visual.handoffReady, true);
  assert.equal(galaxyBirthNarrativeReadyForHandoff(narrative), false);
  assert.equal(narrative.activeAnchor.startedAtMs, 11_000);
  const beforePostCommitQuery = timingIdentity();
  await runtime.queryNow("explicit-refresh");
  assert.deepEqual(timingIdentity(), beforePostCommitQuery, "post-commit authority does not skip the remainder");
  for (const at of [22_000, 24_000, 26_000]) { animateTo(at); await periodicPoll(); }
  animateTo(27_999);
  assert.equal(narrative.phase, "attracting");
  animateTo(28_000);
  assert.equal(narrative.phase, "stabilizing");
  assert.equal(narrative.stabilizingEndsAtMs, 35_000);
  assert.equal(galaxyBirthNarrativeReadyForHandoff(narrative), false);
  for (const at of [30_000, 32_000, 34_000]) { animateTo(at); await periodicPoll(); }
  animateTo(34_999);
  assert.equal(galaxyBirthNarrativeReadyForHandoff(narrative), false);
  animateTo(35_000);
  assert.equal(galaxyBirthNarrativeReadyForHandoff(narrative), true);
  assert.deepEqual(startedAnchors, [{ checkpointId: 1, startedAtMs: 11_000, durationMs: 17_000 }]);
  assert.deepEqual([...observedPhases], ["chaos", "condensing", "attracting", "stabilizing"]);
  assert.ok(queryCount >= 15, "actual runtime subscription and two-second queries traversed the animation");
  assert.equal(registry.diagnostics.firstFrameJumpCount, 0);

  const allIndices = new Map(registry.paperIndexById);
  const slotReferences = new Map(registry.renderPapers.map((slot) => [slot.paperId, slot]));
  for (const slot of registry.renderPapers) {
    const expected = artisticAdapter.paper(slot.paperId, slot.hotspotId, rawById.get(slot.paperId));
    for (const axis of ["x", "y", "z"]) assert.ok(Math.abs(slot.finalTarget[axis]
      - expected[axis] * GALAXY_BIRTH_COORDINATE_SCALE) < 1e-10, "artistic endpoint scales exactly once");
  }
  const beforeTogglePositions = positions();
  const beforeToggleVelocity = velocities();
  assert.equal(setGalaxyBirthPresentationAdapter(registry, semanticAdapter, clock.nowMs), true);
  assert.deepEqual(positions(), beforeTogglePositions, "layout toggle cannot jump the current displayed positions");
  assert.deepEqual(velocities(), beforeToggleVelocity, "layout toggle preserves current velocity");
  assert.deepEqual(registry.paperIndexById, allIndices);
  for (const slot of registry.renderPapers) {
    assert.equal(slot, slotReferences.get(slot.paperId), "adapter switch updates the existing slot object");
    const raw = rawById.get(slot.paperId);
    for (const axis of ["x", "y", "z"]) assert.ok(Math.abs(slot.finalTarget[axis]
      - raw[axis] * GALAXY_BIRTH_COORDINATE_SCALE) < 1e-10, "semantic target is the exact raw coordinate");
  }
  animateTo(35_512);
  const inFlightPositions = positions();
  const inFlightVelocity = velocities();
  assert.equal(setGalaxyBirthPresentationAdapter(registry, artisticAdapter, clock.nowMs), true);
  assert.deepEqual(positions(), inFlightPositions);
  assert.deepEqual(velocities(), inFlightVelocity);
  assert.deepEqual(registry.paperIndexById, allIndices, "A-to-B-to-A cannot replace any particle identity");

  const beforePreparePositions = positions();
  let yielded = 0;
  let preparationTick = 0;
  const prepared = await prepareGalaxyBirthHandoff(registry, visual, fixture.payload, {
    now: () => (preparationTick += 0.002), budgetMs: 4,
    yieldControl: async () => { yielded += 1; }, isCurrent: () => true,
  });
  assert.ok(prepared?.complete);
  assert.ok(yielded > 1, "real 25K formal data preparation remains sliced");
  assert.equal(registry.renderPapers.length, fixture.size.papers);
  assert.deepEqual(registry.renderPapers.slice(0, fixture.size.preview).map((slot) => copyPosition(slot.position)), beforePreparePositions);
  assert.ok(registry.renderPapers.filter((slot) => !slot.previewMember)
    .every((slot) => slot.alpha === 0 && slot.densityAlpha === 0));
  const allPreparedPositions = positions();
  assert.equal(finalizeGalaxyBirthHandoff(registry, visual, prepared, clock.nowMs), true);
  assert.deepEqual(positions(), allPreparedPositions, "handoff changes formal identity/style without repositioning");
  for (const [id, index] of allIndices) assert.equal(registry.paperIndexById.get(id), index);
  for (const slot of registry.renderPapers) {
    const expected = artisticAdapter.paper(slot.paperId, slot.hotspotId, rawById.get(slot.paperId));
    for (const axis of ["x", "y", "z"]) assert.ok(Math.abs(slot.finalTarget[axis]
      - expected[axis] * GALAXY_BIRTH_COORDINATE_SCALE) < 1e-10, "formal-only and preview members share one adapter");
  }
  assert.equal(digest(fixture), sourceDigest, "source IDs, raw coordinates, assignments, payload and metadata remain immutable");
  assert.equal(registry.diagnostics.identityReplacementCount, 0);
  assert.equal(visual.diagnostics.identityReplacementCount, 0);
  assert.equal(registry.diagnostics.slotConflictCount, 0);
  console.log(JSON.stringify({
    audit: "galaxy-birth-art-integration", result: "PASS", fixture: fixture.size,
    source: "read-only-real-v20-geometry-development-replay", playbackMs: 35_000,
    queryCount, visualUpdateCount, listenerCount, frames, startedAnchors,
    longFrameClampedMs: 64, pauseAndHiddenCatchupMs: 0,
    sameSequenceRepair: "PASS", secondViewHydrationIsolation: "PASS",
    adapterRoundTripStableSlots: "PASS", rawFixtureUnchanged: true,
    identityReplacementCount: 0, nativeVisualAcceptance: "UNVERIFIED", gpuPerformance: "UNVERIFIED",
  }, null, 2));
} finally {
  unsubscribe();
  unsubscribe();
  runtime.dispose();
  runtime.dispose();
  mock.timers.reset();
}
assert.equal(unlistenCount, 1, "repeat cleanup releases the one event listener exactly once");
