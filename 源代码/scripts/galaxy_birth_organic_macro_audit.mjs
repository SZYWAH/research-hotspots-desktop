import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createGalaxyBirthArtReviewFixture } from "../src/lib/galaxyBirthArtReviewFixture.ts";
import { createGalaxyBirthArtisticLayout } from "../src/lib/galaxyBirthArtisticLayout.ts";
import { createGalaxyBirthMacroLayout } from "../src/lib/galaxyBirthMacroLayout.ts";
import { createGalaxyBirthOrganicMacroLayout, organicArmPoint, organicArmWidth,
  organicMacroFramingPositions, mapOrganicMacroPaperPosition, mapOrganicMacroPayload,
  mapOrganicMacroVisualState } from "../src/lib/galaxyBirthOrganicMacroLayout.ts";
import { createGalaxyBirthOrganicMacroLayer } from "../src/visuals/galaxyBirthNebula/createGalaxyBirthOrganicMacroLayer.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";

const fixture = createGalaxyBirthArtReviewFixture();
const state = reduceGalaxyBirthVisualState(null, { snapshot: fixture.complete });
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sourceDigest = digest(fixture);
const stateDigest = digest(state);
const layout = createGalaxyBirthOrganicMacroLayout(state.hotspots);
const legacy = createGalaxyBirthMacroLayout(state.hotspots);
const checks = [];
function check(name, body) { body(); checks.push(name); }
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

check("real-catalog-has-four-broad-asymmetric-arms-and-off-arm-groups", () => {
  assert.deepEqual(fixture.size, { papers: 25463, hotspots: 160, preview: 6401, ordinary: 4096 });
  assert.equal(layout.version, "sidera-galaxy-birth-organic-macro-v2");
  assert.equal(layout.hotspots.size, 160);
  assert.deepEqual(layout.diagnostics.zoneCounts, { arm: 104, interarm: 32, inner: 16, outer: 8 });
  assert.equal(layout.diagnostics.armCounts.reduce((sum, value) => sum + value, 0), 104);
  assert(layout.diagnostics.armCounts.every((count) => count > 12));
  assert.notDeepEqual(layout.diagnostics.armCounts, [40, 40, 40, 40]);
  assert.equal(new Set(layout.arms.map((arm) => arm.pitch)).size, 4);
  const armHotspots = [...layout.hotspots.values()].filter((hotspot) => hotspot.zone === "arm");
  assert(armHotspots.every((hotspot) => Math.abs(hotspot.centerlineOffset) > 0.005));
  assert(armHotspots.some((hotspot) => Math.abs(hotspot.centerlineOffset) > 0.05));
  assert(layout.diagnostics.minimumSeparationRatio < 1.25, "sparse outskirts may overlap naturally");
  assert(layout.globalScale < legacy.globalScale * 0.6, "a nearest pair must not expand the entire galaxy");
  assert.equal(layout.diagnostics.primaryCoreConflicts, 0);
  assert.equal(layout.nonSemantic, true);
  assert.equal(layout.coordinateSpace, "presentation-unscaled");
});

check("source-identities-and-local-count-radii-remain-stable", () => {
  const local = createGalaxyBirthArtisticLayout(state.hotspots);
  assert.equal(layout.sourceFingerprint, local.sourceFingerprint);
  assert.notEqual(layout.layoutFingerprint, layout.sourceFingerprint);
  assert.equal(layout.primaryHotspotId, local.primaryHotspotId);
  const formal = mapOrganicMacroPayload(fixture.payload, layout);
  const mapped = mapOrganicMacroVisualState(state, layout);
  assert.equal(formal.papers.length, 25463);
  assert.equal(mapped.papers.length, 6401);
  const formalById = new Map(formal.papers.map((paper) => [paper.rawPaperId, paper]));
  for (let index = 0; index < mapped.papers.length; index += 1) {
    const paper = mapped.papers[index];
    assert.equal(paper.paperId, state.papers[index].paperId);
    assert.equal(paper.hotspotId, state.papers[index].hotspotId);
    assert.equal(paper.particleIndex, state.papers[index].particleIndex);
    assert.deepEqual(paper.targetPosition, {
      x: formalById.get(paper.paperId).x, y: formalById.get(paper.paperId).y,
      z: formalById.get(paper.paperId).z,
    });
  }
  const subset = mapOrganicMacroVisualState({ ...state, papers: state.papers.slice(50, 400).reverse() }, layout);
  const byId = new Map(mapped.papers.map((paper) => [paper.paperId, paper.targetPosition]));
  for (const paper of subset.papers) assert.deepEqual(paper.targetPosition, byId.get(paper.paperId));
  const first = state.papers[0];
  const before = mapOrganicMacroPaperPosition(layout, first);
  mapOrganicMacroPaperPosition(layout, { ...first, paperId: "late-paper-id" });
  assert.deepEqual(mapOrganicMacroPaperPosition(layout, first), before);
  assert.equal(mapped.diagnostics.identityReplacementCount, 0);
  assert.equal(digest(fixture), sourceDigest);
  assert.equal(digest(state), stateDigest);
});

check("catalog-permutation-independent-and-improper-inputs-rejected", () => {
  const shuffled = createGalaxyBirthOrganicMacroLayout(state.hotspots.slice().reverse());
  assert.equal(shuffled.layoutFingerprint, layout.layoutFingerprint);
  assert.deepEqual([...shuffled.hotspots], [...layout.hotspots]);
  assert(Object.isFrozen(layout));
  assert(Object.isFrozen(layout.arms));
  assert(Object.isFrozen(layout.diagnostics.zoneCounts));
  assert.equal(layout.hotspots.set, undefined);
  assert.throws(() => createGalaxyBirthOrganicMacroLayout([state.hotspots[0], state.hotspots[0]]), RangeError);
  assert.throws(() => createGalaxyBirthOrganicMacroLayout([{ ...state.hotspots[0], targetPosition: undefined }]), RangeError);
  assert.throws(() => mapOrganicMacroPaperPosition(layout, { ...state.papers[0], hotspotId: "missing" }), RangeError);
  const moved = state.hotspots.map((hotspot) => ({ ...hotspot, targetPosition: { ...hotspot.targetPosition,
    x: hotspot.targetPosition.x + 17 } }));
  const relocated = createGalaxyBirthOrganicMacroLayout(moved);
  for (const [id, hotspot] of layout.hotspots) {
    assert.equal(relocated.hotspots.get(id).radius, hotspot.radius,
      "artistic local radius depends on the complete real count, not semantic spacing");
    assert.deepEqual(relocated.hotspots.get(id).center, hotspot.center);
  }
  assert.notEqual(relocated.sourceFingerprint, layout.sourceFingerprint);
});

check("framing-and-decoration-cover-real-support-without-paper-substitution", () => {
  const samples = organicMacroFramingPositions(layout);
  assert.equal(samples.length, 4 * 129 * 3 + 160 * 8);
  for (const hotspot of layout.hotspots.values()) {
    assert(distance(hotspot.center, layout.bounds.center) + hotspot.supportRadius <= layout.bounds.radius + 1e-8);
  }
  for (let arm = 0; arm < 4; arm += 1) {
    for (let sample = 0; sample <= 128; sample += 1) {
      const radius = 0.16 + 0.84 * sample / 128;
      const center = samples[(arm * 129 + sample) * 3];
      assert(distance(center, organicArmPoint(layout, arm, radius)) < 1e-9);
      assert(organicArmWidth(layout.arms[arm], radius) > 0.05);
    }
  }
  const visual = createGalaxyBirthOrganicMacroLayer();
  visual.setLayout(layout);
  assert.equal(visual.diagnostics().fineStarCount, 2200);
  assert.equal(visual.diagnostics().drawCalls, 2);
  assert.equal(visual.diagnostics().textureCount, 0);
  assert.equal(visual.diagnostics().bloomDrawCalls, 0);
  assert.equal(visual.object.children.length, 2);
  assert(visual.object.children.every((child) => child.raycast() === undefined));
  visual.setLayout(null);
  assert.equal(visual.object.visible, false);
  visual.setLayout(layout);
  visual.dispose(); visual.dispose();
  assert.equal(visual.diagnostics().geometryCount, 0);
  assert.equal(visual.diagnostics().materialCount, 0);
});

console.log(JSON.stringify({ status: "PASS", checks,
  sourceFingerprint: layout.sourceFingerprint, layoutFingerprint: layout.layoutFingerprint,
  globalScale: layout.globalScale, legacyGlobalScale: legacy.globalScale,
  armCounts: layout.diagnostics.armCounts, zoneCounts: layout.diagnostics.zoneCounts,
  primaryCoreConflicts: layout.diagnostics.primaryCoreConflicts,
  minimumSeparationRatio: layout.diagnostics.minimumSeparationRatio }, null, 2));
