import assert from "node:assert/strict";
import { createGalaxyBirthContinuityReviewFixture } from "../src/lib/galaxyBirthContinuityReviewFixture.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";
import { createGalaxyBirthCanvasRegistry, finalizeGalaxyBirthHandoff, prepareGalaxyBirthHandoff, reconcileGalaxyBirthPreview } from "../src/lib/galaxyBirthCanvasState.ts";
import { createGalaxyBirthPresentationTransform, createGalaxyBirthPresentationTransformSteps } from "../src/lib/galaxyBirthPresentationTransform.ts";

const fixture = createGalaxyBirthContinuityReviewFixture();
const initial = reduceGalaxyBirthVisualState(null, { snapshot: fixture.base });
const complete = reduceGalaxyBirthVisualState(initial, { snapshot: fixture.complete });
assert.ok(initial && complete);
const registry = createGalaxyBirthCanvasRegistry(initial);
const positionsBefore = registry.renderPapers.map((paper) => ({ ...paper.position }));
let yields = 0;
let previousReserved = 0;
let previousCreated = initial.papers.length;
let reservationYields = 0;
let transformYields = 0;
let largestAllocationSlice = 0;
const prepared = await prepareGalaxyBirthHandoff(registry, complete, fixture.payload, {
  // A coarse clock must still yield via the bounded operation count.
  now: () => 0,
  yieldControl: async () => {
    yields += 1;
    const reserved = registry.reservedPreviewIndices.size;
    const created = registry.renderPapers.length;
    assert.ok(reserved - previousReserved <= 128, "preview reservation is cooperative too");
    assert.ok(created - previousCreated <= 128, "at most 128 formal allocations per slice");
    largestAllocationSlice = Math.max(largestAllocationSlice, created - previousCreated);
    if (reserved < complete.papers.length) reservationYields += 1;
    else if (created === initial.papers.length) transformYields += 1;
    if (created > initial.papers.length) assert.equal(reserved, complete.papers.length,
      "all future preview slots are reserved before formal-only slots are allocated");
    previousReserved = reserved;
    previousCreated = created;
  },
});
assert.ok(prepared?.complete);
assert.ok(reservationYields > 1);
assert.ok(transformYields > 1, "transform preparation is not hidden in the first synchronous slice");
assert.deepEqual(registry.renderPapers.slice(0, initial.papers.length).map((paper) => paper.position), positionsBefore);
assert.equal(registry.renderPapers.length, fixture.size.papers);
assert.equal(registry.diagnostics.identityReplacementCount, 0);
assert.deepEqual(prepared.transform, createGalaxyBirthPresentationTransform(complete));
assert.equal(prepared.appended, fixture.size.papers - fixture.size.preview,
  "late representatives are reserved preview entities, not formal-only additions");
reconcileGalaxyBirthPreview(registry, complete, { nowMs: 12_000 });
for (const paper of complete.papers) {
  assert.equal(registry.paperIndexById.get(paper.paperId), paper.particleIndex);
  assert.equal(registry.slots[paper.particleIndex].previewMember, true);
  assert.equal(registry.slots[paper.particleIndex].representative, paper.representative);
}
assert.equal(finalizeGalaxyBirthHandoff(registry, complete, prepared, 30_000), true);
assert.equal(registry.diagnostics.appendedFormalPaperCount, 19_062);
assert.equal(registry.renderPapers.filter((paper) => paper.previewMember).length, 6_401);
assert.equal(registry.renderPapers.filter((paper) => paper.representative).length, 2_305);

// A dense hotspot also yields while selecting its local P90, instead of one
// indivisible sort. Verify the exact percentile against the prior sort formula.
const dense = { ...complete, hotspots: complete.hotspots.slice(0, 1), papers: complete.papers.map((paper) => ({
  ...paper, hotspotId: complete.hotspots[0].hotspotId,
})) };
const transformSteps = createGalaxyBirthPresentationTransformSteps(dense);
let transformUnits = 0;
let transformStep = transformSteps.next();
while (!transformStep.done) { transformUnits += 1; transformStep = transformSteps.next(); }
assert.deepEqual(transformStep.value, createGalaxyBirthPresentationTransform(dense));
assert.ok(transformUnits > dense.papers.length * 3, "dense percentile work is split as well as grouping and hashing");

// An injected allocator/GC-sized overrun must remain visible in diagnostics.
// The 4ms goal is not a license to cap or subtract measured working time.
const measuredRegistry = createGalaxyBirthCanvasRegistry(initial);
let calls = 0;
let time = 0;
const measured = await prepareGalaxyBirthHandoff(measuredRegistry, complete, fixture.payload, {
  now: () => { calls += 1; time += calls === 400 ? 19 : 0.001; return time; },
  yieldControl: async () => {},
});
assert.ok(measured?.complete);
assert.ok(measuredRegistry.diagnostics.handoffPreparationMaxSliceMs >= 19);
assert.ok(measuredRegistry.diagnostics.handoffPreparationOverBudgetSlices >= 1);
assert.ok(measuredRegistry.diagnostics.handoffPreparationWorkMs >= 19);
assert.ok(measuredRegistry.diagnostics.handoffPreparationMaxSliceStage);

console.log(JSON.stringify({ status: "PASS", fixture: fixture.size, cooperativeYields: yields,
  reservationYields, transformYields, largestAllocationSlice, denseTransformUnits: transformUnits,
  liveInitialPreview: initial.papers.length, latePreviewRepresentatives: 2_305,
  appendedFormalPaperCount: registry.diagnostics.appendedFormalPaperCount,
  recordedInjectedOverrunMs: measuredRegistry.diagnostics.handoffPreparationMaxSliceMs,
  coordinateResetCount: 0, identityReplacementCount: 0, browserPerformance: "UNVERIFIED" }, null, 2));
