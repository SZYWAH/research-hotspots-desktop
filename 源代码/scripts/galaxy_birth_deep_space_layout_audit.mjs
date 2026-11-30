import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createGalaxyBirthArtisticLayout,
  createGalaxyBirthArtisticLayoutFromPayload,
  evaluateGalaxyBirthMorphologyRotation,
  galaxyBirthMorphologyReadableView,
  mapGalaxyBirthArtisticPaperPosition,
  mapGalaxyBirthArtisticPayload,
  mapGalaxyBirthArtisticVisualState,
} from "../src/lib/galaxyBirthArtisticLayout.ts";
import { createGalaxyBirthArtReviewFixture } from "../src/lib/galaxyBirthArtReviewFixture.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";

const fixture = createGalaxyBirthArtReviewFixture();
const state = reduceGalaxyBirthVisualState(null, { snapshot: fixture.complete });
const sourceHash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const rawBefore = sourceHash(fixture);
const layout = createGalaxyBirthArtisticLayout(state.hotspots);
const checks = [];
const check = (name, body) => { body(); checks.push(name); };
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const subtract = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const close = (actual, expected, tolerance = 1e-10) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} vs ${expected}`);

// Frozen phase-5 formula, intentionally independent of the new implementation.
// Changing the new mode must not silently change an old A/B camera's endpoints.
function legacyReference(hotspot, paperId) {
  const seed = `${hotspot.hotspotId}:${paperId}`;
  const unit = (value, salt) => {
    let result = (2166136261 ^ salt) >>> 0;
    for (let index = 0; index < value.length; index += 1) {
      result ^= value.charCodeAt(index);
      result = Math.imul(result, 16777619) >>> 0;
    }
    return (result + 0.5) / 0x100000000;
  };
  const u = unit(seed, 0x27d4eb2f);
  const arm = unit(seed, 0x165667b1) < 0.5 ? 0 : 1;
  const core = u < 0.07;
  const fraction = core ? Math.sqrt(u / 0.07) * 0.115 : 0.13 + Math.sqrt((u - 0.07) / 0.93) * 0.87;
  const scatter = unit(seed, 0xd3a2646c) + unit(seed, 0xfd7046c5) - 1;
  const angle = core ? unit(seed, 0xb55a4f09) * Math.PI * 2
    : hotspot.armPhase + arm * Math.PI + 4.15 * Math.log(0.15 + fraction) + scatter * (0.13 + fraction * 0.08);
  const x = hotspot.radius * fraction * Math.cos(angle);
  const y = hotspot.radius * fraction * Math.sin(angle);
  const z = hotspot.radius * (unit(seed, 0x94d049bb) + unit(seed, 0x369dea0f) - 1) * (core ? 0.045 : 0.022);
  const tiltedY = y * Math.cos(hotspot.inclination) - z * Math.sin(hotspot.inclination);
  const tiltedZ = y * Math.sin(hotspot.inclination) + z * Math.cos(hotspot.inclination);
  return {
    x: hotspot.center.x + x * Math.cos(hotspot.ascendingNode) - tiltedY * Math.sin(hotspot.ascendingNode),
    y: hotspot.center.y + x * Math.sin(hotspot.ascendingNode) + tiltedY * Math.cos(hotspot.ascendingNode),
    z: hotspot.center.z + tiltedZ,
  };
}

check("legacy-artistic-spiral-numerically-unchanged", () => {
  for (const paper of state.papers) {
    assert.deepEqual(mapGalaxyBirthArtisticPaperPosition(layout, paper, "artistic-spiral"),
      legacyReference(layout.hotspots.get(paper.hotspotId), paper.paperId));
    assert.deepEqual(mapGalaxyBirthArtisticPaperPosition(layout, paper),
      mapGalaxyBirthArtisticPaperPosition(layout, paper, "artistic-spiral"));
  }
});

check("true-primary-and-deterministic-morphology-catalog", () => {
  assert.equal(state.papers.length, 6401);
  assert.equal(fixture.payload.papers.length, 25463);
  assert.equal(layout.morphologyDescriptors.size, 160);
  const primary = layout.morphologyDescriptors.get(layout.primaryHotspotId);
  assert.equal(primary.paperCount, 931);
  assert.equal(primary.isPrimary, true);
  assert.equal(primary.morphology, "spiral");
  assert.deepEqual(new Set(Array.from(layout.morphologyDescriptors.values(), (d) => d.morphology)),
    new Set(["spiral", "barred", "elliptical", "sparse"]), "real catalog retains all four morphologies");
  const reverse = createGalaxyBirthArtisticLayout(state.hotspots.slice().reverse());
  assert.deepEqual(Array.from(reverse.morphologyDescriptors), Array.from(layout.morphologyDescriptors));
  assert.equal(reverse.primaryHotspotId, layout.primaryHotspotId);
  for (const descriptor of layout.morphologyDescriptors.values()) {
    assert.deepEqual(descriptor.center, layout.hotspots.get(descriptor.hotspotId).center);
    assert.equal(descriptor.radius, layout.hotspots.get(descriptor.hotspotId).radius);
    if (!descriptor.isPrimary && descriptor.paperCount < 64) assert.equal(descriptor.morphology, "sparse");
    else assert.ok(["spiral", "barred", "elliptical"].includes(descriptor.morphology));
    close(dot(descriptor.basisX, descriptor.basisX), 1);
    close(dot(descriptor.basisY, descriptor.basisY), 1);
    close(dot(descriptor.normal, descriptor.normal), 1);
    close(dot(descriptor.basisX, descriptor.basisY), 0);
    close(dot(descriptor.basisX, descriptor.normal), 0);
    close(dot(descriptor.basisY, descriptor.normal), 0);
  }
  const synthetic = Array.from({ length: 80 }, (_, index) => ({
    hotspotId: `classification-${index}`, label: "", field: "", paperCount: index === 0 ? 1000 : index < 3 ? 63 : 64,
    targetPosition: { x: index * 20, y: 0, z: 0 },
  }));
  const catalog = createGalaxyBirthArtisticLayout(synthetic);
  assert.deepEqual(new Set(Array.from(catalog.morphologyDescriptors.values(), (d) => d.morphology)),
    new Set(["spiral", "barred", "elliptical", "sparse"]));
  const tinyPrimary = createGalaxyBirthArtisticLayout([synthetic[1]]);
  assert.equal(tinyPrimary.morphologyDescriptors.get(synthetic[1].hotspotId).morphology, "spiral");
});

const consecutiveIdDistributions = [];
check("adjacent-numeric-id-morphologies-do-not-form-correlated-long-runs", () => {
  // This regression caught raw FNV high-bit correlation in classification-0..79.
  // Use original numeric order, not the catalog's lexicographic iteration order.
  for (const prefix of ["classification-", "主题-", ""]) {
    const sequential = Array.from({ length: 256 }, (_, index) => ({
      hotspotId: `${prefix}${index}`, label: "", field: "", paperCount: index === 0 ? 1000 : 128,
      targetPosition: { x: index * 20, y: index % 3, z: 0 },
    }));
    const catalog = createGalaxyBirthArtisticLayout(sequential);
    const classifications = sequential.slice(1).map((hotspot) => catalog.morphologyDescriptors.get(hotspot.hotspotId).morphology);
    const counts = { spiral: 0, barred: 0, elliptical: 0 };
    let previous = "";
    let runLength = 0;
    let maxRun = 0;
    for (const morphology of classifications) {
      counts[morphology] += 1;
      runLength = morphology === previous ? runLength + 1 : 1;
      maxRun = Math.max(maxRun, runLength);
      previous = morphology;
    }
    assert.ok(counts.spiral >= 64 && counts.spiral <= 165, `${prefix} spiral distribution ${counts.spiral}/255`);
    assert.ok(counts.barred >= 26 && counts.barred <= 115, `${prefix} barred distribution ${counts.barred}/255`);
    assert.ok(counts.elliptical >= 26 && counts.elliptical <= 115, `${prefix} elliptical distribution ${counts.elliptical}/255`);
    assert.ok(maxRun <= 16, `${prefix} correlated consecutive morphology run ${maxRun}`);
    consecutiveIdDistributions.push({ prefix, counts, maxRun });
  }
});

const mapped = mapGalaxyBirthArtisticVisualState(state, "artistic-morphology", layout);
check("real-fixture-identity-subset-order-and-append-stability", () => {
  const positions = new Map(mapped.papers.map((paper) => [paper.paperId, paper]));
  const subset = mapGalaxyBirthArtisticVisualState({ ...state, papers: state.papers.slice(400, 850).reverse() }, "artistic-morphology", layout);
  for (const paper of subset.papers) assert.deepEqual(paper, positions.get(paper.paperId));
  const formalLayout = createGalaxyBirthArtisticLayoutFromPayload(fixture.payload);
  assert.deepEqual(Array.from(formalLayout.morphologyDescriptors), Array.from(layout.morphologyDescriptors));
  const formal = mapGalaxyBirthArtisticPayload(fixture.payload, "artistic-morphology", formalLayout);
  const formalById = new Map(formal.papers.map((paper) => [paper.rawPaperId, paper]));
  for (let index = 0; index < mapped.papers.length; index += 1) {
    const paper = mapped.papers[index];
    const raw = state.papers[index];
    const added = formalById.get(paper.paperId);
    assert.equal(paper.paperId, raw.paperId);
    assert.equal(paper.particleIndex, raw.particleIndex);
    assert.equal(paper.slot, raw.slot);
    assert.equal(paper.hotspotId, raw.hotspotId);
    assert.deepEqual(paper.targetPosition, { x: added.x, y: added.y, z: added.z });
    const descriptor = layout.morphologyDescriptors.get(paper.hotspotId);
    assert.ok(distance(paper.targetPosition, descriptor.center) <= descriptor.radius + 1e-10);
  }
  assert.equal(mapped.papers.length, state.papers.length);
  assert.equal(mapped.hotspots, state.hotspots);
  assert.equal(mapped.diagnostics.identityReplacementCount, 0);
});

check("broad-disc-core-and-arms-not-only-thin-strings", () => {
  const descriptor = layout.morphologyDescriptors.get(layout.primaryHotspotId);
  let cores = 0;
  let interarm = 0;
  let outsideCore = 0;
  for (let index = 0; index < 1536; index += 1) {
    const position = mapGalaxyBirthArtisticPaperPosition(layout, {
      paperId: `distribution-probe-${index}`, hotspotId: descriptor.hotspotId, targetPosition: descriptor.center,
    }, "artistic-morphology");
    const offset = subtract(position, descriptor.center);
    const x = dot(offset, descriptor.basisX);
    const y = dot(offset, descriptor.basisY);
    const fraction = Math.hypot(x, y) / descriptor.radius;
    if (fraction < descriptor.coreRadiusFraction) cores += 1;
    if (fraction > 0.2) {
      outsideCore += 1;
      const armAngle = descriptor.armPhase + descriptor.armPitch * Math.log(fraction / 0.15);
      if (Math.cos(2 * (Math.atan2(y, x) - armAngle)) < 0.3) interarm += 1;
    }
  }
  assert.ok(cores > 80 && cores < 380, `core variation ${cores}/1536`);
  assert.ok(interarm / outsideCore > 0.1, `broad disc fraction ${interarm}/${outsideCore}`);
  assert.ok(interarm / outsideCore < 0.45, `arms still distinguishable ${interarm}/${outsideCore}`);
});

check("semantic-and-source-raw-values-unchanged", () => {
  assert.equal(mapGalaxyBirthArtisticVisualState(state, "semantic", layout), state);
  assert.equal(mapGalaxyBirthArtisticPayload(fixture.payload, "semantic", layout), fixture.payload);
  assert.equal(sourceHash(fixture), rawBefore);
  assert.equal(mapped.layoutCheckpoint, state.layoutCheckpoint);
  assert.equal(mapped.lineage, state.lineage);
  assert.equal(mapped.snapshotId, state.snapshotId);
  assert.equal(mapGalaxyBirthArtisticPaperPosition(layout, { paperId: "pending", hotspotId: layout.primaryHotspotId }, "artistic-morphology"), undefined);
});

check("gate-a-static-and-optional-rotation-no-drift", () => {
  const descriptor = layout.morphologyDescriptors.get(layout.primaryHotspotId);
  const point = mapped.papers.find((paper) => paper.hotspotId === descriptor.hotspotId).targetPosition;
  assert.deepEqual(evaluateGalaxyBirthMorphologyRotation(descriptor, point), point);
  const rotated = evaluateGalaxyBirthMorphologyRotation(descriptor, point, 8);
  const reverse = evaluateGalaxyBirthMorphologyRotation(descriptor, rotated, -8);
  close(distance(rotated, descriptor.center), distance(point, descriptor.center));
  close(distance(reverse, point), 0);
  close(dot(subtract(rotated, descriptor.center), descriptor.normal), dot(subtract(point, descriptor.center), descriptor.normal));
  const view = galaxyBirthMorphologyReadableView(descriptor);
  close(dot(view.direction, view.direction), 1);
  close(dot(view.direction, descriptor.normal), Math.cos(28 * Math.PI / 180));
  close(view.direction.x, Math.cos(view.azimuth) * Math.cos(view.elevation));
  close(view.direction.y, Math.sin(view.azimuth) * Math.cos(view.elevation));
  close(view.direction.z, Math.sin(view.elevation));
});

const counts = {};
for (const descriptor of layout.morphologyDescriptors.values()) counts[descriptor.morphology] = (counts[descriptor.morphology] ?? 0) + 1;
console.log(JSON.stringify({
  status: "PASS", scope: "phase-6-static-gate-a-only", checks,
  fixture: fixture.size, primary: { id: layout.primaryHotspotId, paperCount: 931, morphology: "spiral" },
  morphologies: counts, consecutiveIdDistributions,
  identityReplacementCount: mapped.diagnostics.identityReplacementCount,
  rawFixtureUnchanged: sourceHash(fixture) === rawBefore,
  staticTimeSeconds: 0, gpuVisualAcceptance: "UNVERIFIED", dynamicIntegration: "NOT STARTED",
}, null, 2));
