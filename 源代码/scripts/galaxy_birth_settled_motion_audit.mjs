import assert from "node:assert/strict";
import { createGalaxyBirthDevelopmentReviewFrames } from "../src/lib/galaxyBirthReviewFixture.ts";
import { advanceGalaxyBirthCanvas, createGalaxyBirthCanvasRegistry, reconcileGalaxyBirthPreview,
  setGalaxyBirthPaperDensity } from "../src/lib/galaxyBirthCanvasState.ts";

const state = createGalaxyBirthDevelopmentReviewFrames()[5];
const registry = createGalaxyBirthCanvasRegistry(state, 0, { hydrateLatest: true });
const indices = new Map(registry.paperIndexById);
const endpoints = registry.renderPapers.map((paper) => ({ ...paper.finalTarget }));
const targetReferences = registry.renderPapers.map((paper) => paper.target);
assert.equal(advanceGalaxyBirthCanvas(registry, 1 / 60, 100, false), false,
  "a hydrated and style-stable frame needs no attribute upload");
assert.ok(registry.renderPapers.every((paper, index) => paper.target === targetReferences[index]),
  "settled frames must not clone targets on every RAF");
assert.equal(setGalaxyBirthPaperDensity(registry, new Map(registry.renderPapers.map((paper) => [paper.paperId, 1]))), false);
const halfDensity = new Map(registry.renderPapers.map((paper) => [paper.paperId, 0.5]));
assert.equal(setGalaxyBirthPaperDensity(registry, halfDensity), true);
assert.equal(setGalaxyBirthPaperDensity(registry, halfDensity), false);
assert.equal(advanceGalaxyBirthCanvas(registry, 1 / 60, 200, false), true, "LOD still updates settled-particle opacity");
assert.ok(registry.renderPapers.every((paper) => paper.alpha === paper.baseAlpha * 0.5));
assert.equal(advanceGalaxyBirthCanvas(registry, 1 / 60, 220, false), false);

const first = registry.renderPapers[0];
first.baseAlpha = 0;
first.alpha = 0;
first.visibleAtMs = 500;
first.condensationDurationMs = 1_000;
first.targetSize = first.size + 0.2;
assert.equal(advanceGalaxyBirthCanvas(registry, 1 / 60, 1_000, false), true,
  "motion settling does not freeze condensation or size transitions");
assert.ok(first.alpha > 0 && first.size < first.targetSize);
assert.deepEqual(first.position, endpoints[0]);

// Tiny residuals really land at their exact authoritative endpoint before zero
// residuals are reported. Coordinates/velocity are not merely hidden in metrics.
for (const paper of registry.renderPapers) {
  paper.position.x = paper.finalTarget.x + 1e-6;
  paper.velocity.x = 1e-6;
  paper.motionSettled = false;
  paper.pathDurationMs = 0;
  paper.pathStartedAtMs = 0;
  paper.visibleAtMs = 0;
  paper.size = paper.targetSize;
  paper.baseAlpha = paper.settledAlpha;
  paper.alpha = paper.baseAlpha * paper.densityAlpha;
}
assert.equal(advanceGalaxyBirthCanvas(registry, 1 / 60, 2_000, false), true);
assert.ok(registry.renderPapers.every((paper) => paper.motionSettled));
registry.renderPapers.forEach((paper, index) => {
  assert.deepEqual(paper.position, endpoints[index]);
  assert.deepEqual(paper.velocity, { x: 0, y: 0, z: 0 });
});
assert.equal(advanceGalaxyBirthCanvas(registry, 1 / 60, 2_200, false), false);
assert.equal(registry.diagnostics.positionP95WorldError, 0);
assert.equal(registry.diagnostics.positionP95WorldSpeed, 0);

const next = { ...state, sequence: state.sequence + 1,
  layoutCheckpoint: { ...state.layoutCheckpoint, id: state.layoutCheckpoint.id + 1 },
  papers: state.papers.map((paper) => ({ ...paper, targetPosition: { ...paper.targetPosition, x: paper.targetPosition.x + 25 } })),
};
assert.equal(reconcileGalaxyBirthPreview(registry, next, { nowMs: 3_000 }), true);
assert.ok(registry.renderPapers.some((paper) => !paper.motionSettled), "new real targets restart motion");
assert.equal(advanceGalaxyBirthCanvas(registry, 1 / 60, 3_200, false), true);
assert.ok(registry.renderPapers.some((paper, index) => paper.position.x !== endpoints[index].x));
assert.deepEqual(registry.paperIndexById, indices);
assert.equal(registry.diagnostics.identityReplacementCount, 0);
console.log(JSON.stringify({ status: "PASS", papers: state.papers.length, stableFrameChanged: false,
  stableTargetAllocations: 0, densityChangesReported: true, condensationAndSizeStillAnimate: true,
  settledPositionsExactlyMatchEndpoints: true, newCheckpointRestartsMotion: true,
  identityReplacementCount: 0, browserPerformance: "UNVERIFIED" }, null, 2));
