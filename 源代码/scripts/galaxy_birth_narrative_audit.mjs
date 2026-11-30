import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  GALAXY_BIRTH_NARRATIVE_CHAOS_MS,
  GALAXY_BIRTH_NARRATIVE_CONDENSING_MS,
  GALAXY_BIRTH_NARRATIVE_FAST_RUN_BUDGET_MS,
  GALAXY_BIRTH_NARRATIVE_MAX_ANCHOR_MS,
  GALAXY_BIRTH_NARRATIVE_MIN_ANCHOR_MS,
  GALAXY_BIRTH_NARRATIVE_SINGLE_FINAL_MS,
  GALAXY_BIRTH_NARRATIVE_STABILIZING_MS,
  GALAXY_BIRTH_NARRATIVE_STATE_VERSION,
  advanceGalaxyBirthNarrative,
  createGalaxyBirthNarrativeState,
  galaxyBirthNarrativeReadyForHandoff,
  ingestGalaxyBirthNarrativeState,
  skipGalaxyBirthNarrative,
} from "../src/lib/galaxyBirthNarrativeState.ts";
import { createGalaxyBirthDevelopmentReviewFrames } from "../src/lib/galaxyBirthReviewFixture.ts";
import { createGalaxyBirthCameraState, solveGalaxyBirthCameraFit } from "../src/lib/galaxyBirthCameraState.ts";

const reviewFrames = createGalaxyBirthDevelopmentReviewFrames();
const base = reviewFrames.find((frame) => frame.stage === "assignments") ?? reviewFrames[0];
let narrative = createGalaxyBirthNarrativeState(base, 0).state;

for (let checkpointId = 1; checkpointId <= 12; checkpointId += 1) {
  const terminal = checkpointId === 12;
  const state = {
    ...base,
    sequence: base.sequence + checkpointId,
    stage: terminal ? "complete" : "incremental-layout",
    status: terminal ? "committed" : "running",
    terminal,
    handoffReady: terminal,
    temporary: !terminal,
    snapshotId: terminal ? "snapshot-narrative-audit" : undefined,
    layoutCheckpoint: {
      id: checkpointId,
      processed: checkpointId,
      total: 12,
      provisional: !terminal,
      batchIndex: 0,
      batchCount: 1,
    },
    papers: base.papers.map((paper, index) => ({
      ...paper,
      targetPosition: {
        x: checkpointId * 10 + index,
        y: checkpointId * 3 - index,
        z: checkpointId + index * 0.5,
      },
    })),
  };
  const ingested = ingestGalaxyBirthNarrativeState(narrative, state, checkpointId * 2);
  assert.equal(ingested.accepted, true);
  assert.equal(ingested.applyState, null, "real checkpoints queue instead of replacing the visible target immediately");
  narrative = ingested.state;
}

assert.equal(narrative.authoritativeCheckpointId, 12);
assert.equal(narrative.visualCheckpointId, 0);
assert.equal(narrative.queuedAnchors.length, 12);
assert.equal(galaxyBirthNarrativeReadyForHandoff(narrative), false);

let nowMs = 100;
const appliedCheckpointIds = [];
const durations = [];
nowMs = GALAXY_BIRTH_NARRATIVE_CHAOS_MS + GALAXY_BIRTH_NARRATIVE_CONDENSING_MS + 1;
while (narrative.activeAnchor || narrative.queuedAnchors.length > 0) {
  let advanced = advanceGalaxyBirthNarrative(narrative, nowMs, false);
  narrative = advanced.state;
  if (advanced.applyState) {
    appliedCheckpointIds.push(advanced.applyState.layoutCheckpoint.id);
    durations.push(narrative.activeAnchor.durationMs);
  }
  if (narrative.activeAnchor) {
    nowMs += narrative.activeAnchor.durationMs + 1;
    advanced = advanceGalaxyBirthNarrative(narrative, nowMs, false);
    narrative = advanced.state;
    assert.equal(advanced.anchorCompleted, true);
    nowMs += 1;
  }
}

assert.deepEqual(appliedCheckpointIds, Array.from({ length: 12 }, (_, index) => index + 1));
assert.ok(durations.every((duration) => duration >= GALAXY_BIRTH_NARRATIVE_MIN_ANCHOR_MS));
assert.ok(durations.every((duration) => duration <= GALAXY_BIRTH_NARRATIVE_MAX_ANCHOR_MS));
const totalDuration = durations.reduce((sum, duration) => sum + duration, 0);
assert.ok(totalDuration >= 18_000 && totalDuration <= 30_000);
assert.ok(Math.abs(totalDuration - GALAXY_BIRTH_NARRATIVE_FAST_RUN_BUDGET_MS) < 50);
assert.equal(galaxyBirthNarrativeReadyForHandoff(narrative), false, "final stabilization remains visible after the last anchor");
narrative = advanceGalaxyBirthNarrative(
  narrative,
  narrative.stabilizingEndsAtMs + 1,
  false,
).state;
assert.equal(galaxyBirthNarrativeReadyForHandoff(narrative), true);

const duplicate = ingestGalaxyBirthNarrativeState(narrative, narrative.authoritativeState, nowMs + 10);
assert.equal(duplicate.state.queuedAnchors.length, 0, "duplicate checkpoint is not replayed");
const old = ingestGalaxyBirthNarrativeState(narrative, { ...base, sequence: 1 }, nowMs + 20);
assert.equal(old.accepted, false, "out-of-order state is rejected");

const liveCheckpoint = {
  ...base,
  sequence: 90,
  layoutCheckpoint: { id: 1, processed: 4, total: 12, provisional: true, batchIndex: 0, batchCount: 1 },
};
let pausedNarrative = createGalaxyBirthNarrativeState(base, 0).state;
pausedNarrative = ingestGalaxyBirthNarrativeState(pausedNarrative, liveCheckpoint, 1).state;
pausedNarrative = advanceGalaxyBirthNarrative(
  pausedNarrative,
  GALAXY_BIRTH_NARRATIVE_CHAOS_MS + GALAXY_BIRTH_NARRATIVE_CONDENSING_MS + 1,
  false,
).state;
const activeStartedAt = pausedNarrative.activeAnchor.startedAtMs;
pausedNarrative = advanceGalaxyBirthNarrative(pausedNarrative, activeStartedAt + 1_000, true).state;
assert.equal(pausedNarrative.activeAnchor.startedAtMs, activeStartedAt + 1_000, "visual pause freezes the narrative clock");

const recovered = createGalaxyBirthNarrativeState(liveCheckpoint, 2_000, { recovered: true });
assert.equal(recovered.state.visualCheckpointId, 1);
assert.equal(recovered.state.queuedAnchors.length, 0);
assert.equal(recovered.state.recoveredWithoutReplay, true);
assert.equal(recovered.applyState.layoutCheckpoint.id, 1);

const skipped = skipGalaxyBirthNarrative(pausedNarrative, 2_500);
assert.equal(skipped.state.skipped, true);
assert.equal(skipped.state.skipReason, "user-skip");
assert.equal(skipped.state.queuedAnchors.length, 0);
assert.equal(skipped.applyState.sequence, pausedNarrative.authoritativeState.sequence);

const singleFinal = {
  ...base,
  sequence: base.sequence + 100,
  stage: "complete",
  status: "committed",
  terminal: true,
  handoffReady: true,
  temporary: false,
  snapshotId: "snapshot-single-final-audit",
  layoutCheckpoint: {
    id: 1,
    processed: 12,
    total: 12,
    provisional: false,
    batchIndex: 0,
    batchCount: 1,
  },
  papers: base.papers.map((paper, index) => ({
    ...paper,
    targetPosition: {
      x: paper.hotspotId === "review-hotspot-a" ? -500 - index * 8 : 500 + index * 8,
      y: index * 5,
      z: -index * 3,
    },
  })),
};
let fastNarrative = createGalaxyBirthNarrativeState(base, 0).state;
fastNarrative = ingestGalaxyBirthNarrativeState(fastNarrative, singleFinal, 25).state;
let fastAdvance = advanceGalaxyBirthNarrative(
  fastNarrative,
  GALAXY_BIRTH_NARRATIVE_CHAOS_MS + GALAXY_BIRTH_NARRATIVE_CONDENSING_MS + 1,
  false,
);
fastNarrative = fastAdvance.state;
assert.equal(fastAdvance.applyState.layoutCheckpoint.id, 1);
assert.equal(fastNarrative.activeAnchor.durationMs, GALAXY_BIRTH_NARRATIVE_SINGLE_FINAL_MS);
const polledAnchorStartedAt = fastNarrative.activeAnchor.startedAtMs;
const polled = ingestGalaxyBirthNarrativeState(fastNarrative,
  { ...singleFinal, recoveredFromBackend: true, sequence: singleFinal.sequence + 1 },
  polledAnchorStartedAt + 2_000, { recovered: true });
assert.equal(polled.state.phase, "attracting", "a committed query cannot advance the camera to stabilization while attraction is playing");
assert.equal(polled.state.activeAnchor.startedAtMs, polledAnchorStartedAt,
  "periodic query provenance does not restart or skip the active path");
const terminalDuringAttraction = ingestGalaxyBirthNarrativeState(polled.state,
  { ...singleFinal, sequence: singleFinal.sequence + 2, status: "cancelled", handoffReady: false },
  polledAnchorStartedAt + 2_001);
assert.equal(terminalDuringAttraction.state.activeAnchor, null);
assert.equal(terminalDuringAttraction.state.queuedAnchors.length, 0);
assert.equal(advanceGalaxyBirthNarrative(terminalDuringAttraction.state, polledAnchorStartedAt + 50_000, false).applyState, null);
const firstQuery = createGalaxyBirthNarrativeState(singleFinal, 0, { mode: "live-run" });
assert.equal(firstQuery.state.queuedAnchors.length, 1, "query-first cache-fast tasks keep their real final anchor queued");
assert.ok(firstQuery.applyState.papers.every((paper) => paper.targetPosition === undefined));
const skipBeforeFinal = skipGalaxyBirthNarrative(createGalaxyBirthNarrativeState(base, 0).state, 1);
const arrivesAfterSkip = ingestGalaxyBirthNarrativeState(skipBeforeFinal.state, singleFinal, 2);
assert.equal(arrivesAfterSkip.state.skipped, true);
assert.equal(arrivesAfterSkip.state.visualCheckpointId, 1);
assert.equal(arrivesAfterSkip.state.queuedAnchors.length, 0);
assert.equal(galaxyBirthNarrativeReadyForHandoff(arrivesAfterSkip.state), true);
fastAdvance = advanceGalaxyBirthNarrative(
  fastNarrative,
  fastNarrative.activeAnchor.startedAtMs + GALAXY_BIRTH_NARRATIVE_SINGLE_FINAL_MS + 1,
  false,
);
fastNarrative = fastAdvance.state;
assert.equal(fastNarrative.phase, "stabilizing");
fastNarrative = advanceGalaxyBirthNarrative(
  fastNarrative,
  fastNarrative.stabilizingEndsAtMs + 1,
  false,
).state;
assert.equal(galaxyBirthNarrativeReadyForHandoff(fastNarrative), true);
assert.equal(
  GALAXY_BIRTH_NARRATIVE_CHAOS_MS
    + GALAXY_BIRTH_NARRATIVE_CONDENSING_MS
    + GALAXY_BIRTH_NARRATIVE_SINGLE_FINAL_MS
    + GALAXY_BIRTH_NARRATIVE_STABILIZING_MS,
  25_000,
  "single-checkpoint fast runs retain a 25 second visual narrative",
);

const [canvasSource, canvasStateSource, appSource] = await Promise.all([
  readFile("src/components/App17GalaxyCanvas.tsx", "utf8"),
  readFile("src/lib/galaxyBirthCanvasState.ts", "utf8"),
  readFile("src/App.tsx", "utf8"),
]);
assert.match(canvasSource, /GalaxyBirthAmbientNonSemantic/);
assert.match(canvasSource, /ambient-non-semantic/);
assert.match(canvasSource, /Math\.min\(2_048/);
assert.match(canvasSource, /object\.raycast = \(\) => undefined/);
assert.match(canvasSource, /paper03PreviewLoadCount: 0/);
assert.match(canvasSource, /solar05PreviewLoadCount: 0/);
assert.match(canvasStateSource, /hsl\(\$\{hue\} 16% 88%\)/);
assert.doesNotMatch(canvasStateSource, /hsl\(\$\{hue\} 68% 68%\)/);
assert.match(canvasSource, /solveGalaxyBirthCameraFit/);
assert.equal(createGalaxyBirthCameraState("restored", { phase: "complete" }).mode, "primary");
const ring = Array.from({ length: 100 }, (_, index) => ({ x: 0, y: Math.cos(index * Math.PI / 50), z: Math.sin(index * Math.PI / 50) }));
const closeFit = solveGalaxyBirthCameraFit({ positions: ring, center: { x: 0, y: 0, z: 0 }, azimuth: 0, elevation: 0,
  fovDegrees: 45, aspect: 16 / 9, mode: "primary" });
assert.ok(closeFit.coverageP90 >= 0.45 && closeFit.coverageP90 <= 0.55,
  "completed restored views resolve an actual near-view projection, not an old source-code constant");
assert.match(appSource, /立即完成动画/);
assert.match(appSource, /计算检查点/);
assert.match(appSource, /视觉检查点/);
assert.match(appSource, /环境尘埃.*非数据/);
assert.match(appSource, /detailedAssetMode="native"/);
assert.match(appSource, /查看全局/);
assert.match(appSource, /返回主热点/);

console.log(JSON.stringify({
  status: "PASS",
  protocol: GALAXY_BIRTH_NARRATIVE_STATE_VERSION,
  checkpoints: appliedCheckpointIds,
  fastRunVisualDurationMs: totalDuration,
  singleCheckpointVisualDurationMs: 25_000,
  narrativePhases: ["chaos", "condensing", "attracting", "stabilizing", "complete"],
  ambientDust: { maximum: 2_048, semanticRole: "ambient-non-semantic", pickable: false },
  paperIdentityReplacementCount: 0,
  previewDetailedAssets: { Paper03: 0, Solar05: 0 },
  camera: { attraction: "multi-hotspot-global", final: "primary-hotspot-closeup", primaryCoverage: closeFit.coverageP90 },
}, null, 2));
