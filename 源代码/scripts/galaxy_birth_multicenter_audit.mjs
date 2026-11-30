import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  GALAXY_BIRTH_AUTO_EXPAND_VERSION,
  armGalaxyBirthAutoExpand,
  clearArmedGalaxyBirthAutoExpand,
  createGalaxyBirthAutoExpandState,
  dismissGalaxyBirthAutoExpand,
  observeGalaxyBirthRun,
} from "../src/lib/galaxyBirthAutoExpand.ts";
import {
  advanceGalaxyBirthCanvas,
  createGalaxyBirthCanvasRegistry,
  readGalaxyBirthCanvasFrame,
  reconcileGalaxyBirthPreview,
} from "../src/lib/galaxyBirthCanvasState.ts";
import {
  GALAXY_BIRTH_NARRATIVE_CHAOS_MS,
  GALAXY_BIRTH_NARRATIVE_CONDENSING_MS,
  GALAXY_BIRTH_NARRATIVE_SINGLE_FINAL_MS,
  advanceGalaxyBirthNarrative,
  createGalaxyBirthNarrativeState,
  ingestGalaxyBirthNarrativeState,
} from "../src/lib/galaxyBirthNarrativeState.ts";
import {
  GALAXY_BIRTH_PRESENTATION_TRANSFORM_VERSION,
  createGalaxyBirthPresentationTransform,
  transformGalaxyBirthPaperPositionFromCenters,
} from "../src/lib/galaxyBirthPresentationTransform.ts";
import { GALAXY_BIRTH_VISUAL_STATE_VERSION } from "../src/lib/galaxyBirthVisualState.ts";

const hotspotPositions = [
  [-720, -360, -80],
  [680, -320, 120],
  [-520, 520, 180],
  [620, 500, -160],
];
const hotspots = hotspotPositions.map(([x, y, z], index) => ({
  hotspotId: `hotspot-${index + 1}`,
  label: `Hotspot ${index + 1}`,
  field: `Field ${index + 1}`,
  paperCount: 8,
  targetPosition: { x, y, z },
}));
const papers = Array.from({ length: 32 }, (_, index) => {
  const hotspotIndex = Math.floor(index / 8);
  const hotspot = hotspots[hotspotIndex];
  const local = index % 8;
  const angle = (local / 8) * Math.PI * 2;
  return {
    paperId: `paper-${String(index + 1).padStart(2, "0")}`,
    slot: `slot-${String(index + 1).padStart(2, "0")}`,
    particleIndex: index,
    embeddingState: index % 2 === 0 ? "cached" : "inferred",
    representative: local === 0,
    phase: "layout-ready",
    initialPosition: {
      x: Math.cos(angle) * (0.75 + hotspotIndex * 0.05),
      y: Math.sin(angle) * (0.75 + hotspotIndex * 0.05),
      z: (local - 3.5) * 0.04,
    },
    hotspotId: hotspot.hotspotId,
    targetPosition: {
      x: hotspot.targetPosition.x + Math.cos(angle) * (14 + local * 1.5),
      y: hotspot.targetPosition.y + Math.sin(angle) * (12 + local * 1.2),
      z: hotspot.targetPosition.z + (local - 3.5) * 4,
    },
  };
});
const counts = {
  paperTotal: papers.length,
  paperProcessed: papers.length,
  paperCached: 16,
  paperInferred: 16,
  visiblePapers: papers.length,
  protoHotspots: hotspots.length,
  assignments: papers.length,
  layouts: papers.length + hotspots.length,
  lineage: 0,
  emittedEvents: 10,
  coalescedLayouts: 0,
  discardedEvents: 0,
};
const runKey = {
  databaseIdentity: "multicenter-audit-db",
  projectId: "project-default",
  operationId: "multicenter-audit-operation",
  inputLibraryRevision: 3,
  generation: 1,
};
const initialState = {
  version: GALAXY_BIRTH_VISUAL_STATE_VERSION,
  runKey,
  sequence: 9,
  stage: "assignments",
  status: "running",
  temporary: true,
  terminal: false,
  handoffReady: false,
  recoveredFromBackend: false,
  sourceKind: "assignment-delta",
  counts: { ...counts, layouts: 0 },
  papers: papers.map(({ targetPosition, ...paper }) => ({ ...paper, phase: "assigned" })),
  hotspots: hotspots.map(({ targetPosition, ...hotspot }) => hotspot),
  lineage: [],
  diagnostics: {
    paperEntities: papers.length,
    hotspotEntities: hotspots.length,
    lineageEntities: 0,
    identityReplacementCount: 0,
    duplicatePaperCount: 0,
    slotConflictCount: 0,
    recoveryMergeCount: 0,
  },
};
const finalState = {
  ...initialState,
  sequence: 10,
  stage: "complete",
  status: "committed",
  temporary: false,
  terminal: true,
  handoffReady: true,
  sourceKind: "commit",
  snapshotId: "project-default:v20:multicenter-audit",
  counts,
  papers,
  hotspots,
  layoutCheckpoint: {
    id: 1,
    processed: papers.length,
    total: papers.length,
    provisional: false,
    batchIndex: 0,
    batchCount: 1,
  },
};

const rawCoordinatesBefore = JSON.stringify({
  hotspots: finalState.hotspots.map((hotspot) => hotspot.targetPosition),
  papers: finalState.papers.map((paper) => paper.targetPosition),
});
const transform = createGalaxyBirthPresentationTransform(finalState);
assert.equal(transform.version, GALAXY_BIRTH_PRESENTATION_TRANSFORM_VERSION);
assert.equal(transform.hotspotPositionById.size, 4);
assert.ok(transform.globalScale > 1);
assert.ok(transform.localScaleMin >= 1.6);
for (const hotspot of hotspots) {
  const rawPapers = papers.filter((paper) => paper.hotspotId === hotspot.hotspotId);
  const transformed = rawPapers.map((paper) => transformGalaxyBirthPaperPositionFromCenters(
    transform,
    paper.hotspotId,
    paper.targetPosition,
    hotspot.targetPosition,
  ));
  const rawRadius = Math.max(...rawPapers.map((paper) => Math.hypot(
    paper.targetPosition.x - hotspot.targetPosition.x,
    paper.targetPosition.y - hotspot.targetPosition.y,
    paper.targetPosition.z - hotspot.targetPosition.z,
  )));
  const transformedCenter = transform.hotspotPositionById.get(hotspot.hotspotId);
  const transformedRadius = Math.max(...transformed.map((paper) => Math.hypot(
    paper.x - transformedCenter.x,
    paper.y - transformedCenter.y,
    paper.z - transformedCenter.z,
  )));
  assert.ok(transformedRadius > rawRadius, "dense hotspot paper spacing is presentation-expanded");
}
assert.equal(JSON.stringify({
  hotspots: finalState.hotspots.map((hotspot) => hotspot.targetPosition),
  papers: finalState.papers.map((paper) => paper.targetPosition),
}), rawCoordinatesBefore, "presentation transform never mutates authoritative V20 coordinates");

let narrative = createGalaxyBirthNarrativeState(initialState, 0).state;
narrative = ingestGalaxyBirthNarrativeState(narrative, finalState, 50).state;
let advance = advanceGalaxyBirthNarrative(
  narrative,
  GALAXY_BIRTH_NARRATIVE_CHAOS_MS + GALAXY_BIRTH_NARRATIVE_CONDENSING_MS + 1,
  false,
);
narrative = advance.state;
assert.equal(advance.applyState.layoutCheckpoint.id, 1);
assert.equal(narrative.activeAnchor.durationMs, GALAXY_BIRTH_NARRATIVE_SINGLE_FINAL_MS);

const registry = createGalaxyBirthCanvasRegistry(initialState, 0);
assert.equal(reconcileGalaxyBirthPreview(registry, advance.applyState, {
  nowMs: 8_501,
  motionDurationMs: narrative.activeAnchor.durationMs,
}), true);
for (let frameIndex = 0; frameIndex < 900; frameIndex += 1) {
  advanceGalaxyBirthCanvas(registry, 1 / 60, 8_501 + frameIndex * (1_000 / 60), false);
}
const frame = readGalaxyBirthCanvasFrame(registry);
assert.equal(frame.hotspots.length, 4, "one-checkpoint fixture exposes all real attraction centers simultaneously");
assert.equal(registry.diagnostics.identityReplacementCount, 0);
assert.equal(registry.diagnostics.interpolationMode, "presentation-interpolation");
for (const hotspot of frame.hotspots) {
  const owned = frame.papers.filter((paper) => paper.hotspotId === hotspot.hotspotId);
  assert.equal(owned.length, 8);
  const ownMeanDistance = owned.reduce((sum, paper) => sum + Math.hypot(
    paper.position.x - hotspot.position.x,
    paper.position.y - hotspot.position.y,
    paper.position.z - hotspot.position.z,
  ), 0) / owned.length;
  const otherCenters = frame.hotspots.filter((candidate) => candidate.hotspotId !== hotspot.hotspotId);
  const nearestOtherMeanDistance = Math.min(...otherCenters.map((candidate) => (
    owned.reduce((sum, paper) => sum + Math.hypot(
      paper.position.x - candidate.position.x,
      paper.position.y - candidate.position.y,
      paper.position.z - candidate.position.z,
    ), 0) / owned.length
  )));
  assert.ok(ownMeanDistance < nearestOtherMeanDistance, "papers move toward their assigned hotspot rather than one screen center");
}

let autoExpand = createGalaxyBirthAutoExpandState();
autoExpand = armGalaxyBirthAutoExpand();
let autoTransition = observeGalaxyBirthRun(autoExpand, "run-a");
assert.equal(autoTransition.shouldExpand, true, "a direct user start expands on the first real preview state");
autoExpand = dismissGalaxyBirthAutoExpand(autoTransition.state, "run-a");
autoTransition = observeGalaxyBirthRun(autoExpand, "run-a");
assert.equal(autoTransition.shouldExpand, false, "a dismissed run cannot force itself open again");
assert.equal(autoTransition.shouldCollapse, false);
autoTransition = observeGalaxyBirthRun(createGalaxyBirthAutoExpandState(), "restored-run");
assert.equal(autoTransition.shouldExpand, false, "page reload/backend recovery never auto-expands without a direct click");
assert.equal(clearArmedGalaxyBirthAutoExpand(armGalaxyBirthAutoExpand()).phase, "idle");

const [appSource, canvasSource, canvasStateSource] = await Promise.all([
  readFile("src/App.tsx", "utf8"),
  readFile("src/components/App17GalaxyCanvas.tsx", "utf8"),
  readFile("src/lib/galaxyBirthCanvasState.ts", "utf8"),
]);
assert.match(appSource, /armGalaxyBirthAutoExpand/);
assert.match(appSource, /observeGalaxyBirthRun/);
assert.match(appSource, /查看全局/);
assert.match(appSource, /返回主热点/);
assert.match(appSource, /展示尺度已展开/);
assert.match(canvasSource, /GalaxyBirthPaperCrispCore/);
assert.match(canvasSource, /blending: birthObserver\s*\?\s*THREE\.NormalBlending/);
assert.match(canvasSource, /solveGalaxyBirthCameraFit/);
assert.match(canvasSource, /preserveGalaxyBirthCameraProjection/);
assert.match(canvasStateSource, /pathControls/);
assert.match(canvasStateSource, /presentation-interpolation/);

console.log(JSON.stringify({
  status: "PASS",
  autoExpand: GALAXY_BIRTH_AUTO_EXPAND_VERSION,
  presentationTransform: GALAXY_BIRTH_PRESENTATION_TRANSFORM_VERSION,
  realHotspotCenters: frame.hotspots.length,
  papers: frame.papers.length,
  identityReplacementCount: registry.diagnostics.identityReplacementCount,
  interpolation: registry.diagnostics.interpolationMode,
  finalCamera: { mode: "primary", targetShortEdgeCoverage: "45%-55%", projectionAudit: "galaxy_birth_camera_audit.mjs" },
  globalToggle: true,
  authoritativeCoordinatesMutated: false,
}, null, 2));
