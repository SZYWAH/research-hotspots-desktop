import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  createGalaxyBirthArtisticLayout,
  mapGalaxyBirthArtisticPaperPosition,
  mapGalaxyBirthArtisticPayload,
  mapGalaxyBirthArtisticVisualState,
  morphologyPaperPosition,
} from "../src/lib/galaxyBirthArtisticLayout.ts";
import {
  createGalaxyBirthMacroLayout,
  createGalaxyBirthMacroLayoutFromPayload,
  GALAXY_BIRTH_MACRO_FINGERPRINT_PRECISION,
  galaxyBirthMacroCurvePosition,
  galaxyBirthMacroFramingPositions,
  galaxyBirthMacroHotspotOrderHash,
  mapGalaxyBirthMacroPayload,
  mapGalaxyBirthMacroVisualState,
  mapMacroHotspotPosition,
  mapMacroPaperPosition,
  serializeGalaxyBirthMacroLayoutFingerprint,
} from "../src/lib/galaxyBirthMacroLayout.ts";
import { createGalaxyBirthArtReviewFixture } from "../src/lib/galaxyBirthArtReviewFixture.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";

const fixture = createGalaxyBirthArtReviewFixture();
const state = reduceGalaxyBirthVisualState(null, { snapshot: fixture.complete });
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sourceDigest = digest(fixture);
const raw = createGalaxyBirthArtisticLayout(state.hotspots);
const layout = createGalaxyBirthMacroLayout(state.hotspots);
const mapped = mapGalaxyBirthMacroVisualState(state, layout);
const formal = mapGalaxyBirthMacroPayload(fixture.payload, layout);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const close = (actual, expected, tolerance = 1e-10) => assert.ok(Math.abs(actual - expected) <= tolerance,
  `${actual} differs from ${expected}`);
const checks = [];
const check = (name, body) => { body(); checks.push(name); };
let fingerprintRuntimeComparison;

check("real-full-catalog-frozen-and-four-balanced-logarithmic-arms", () => {
  assert.deepEqual(fixture.size, { papers: 25463, hotspots: 160, preview: 6401, ordinary: 4096 });
  assert.equal(layout.hotspots.size, 160);
  assert.deepEqual(layout.diagnostics.armCounts, [40, 40, 40, 40]);
  assert.equal(layout.diagnostics.pairCount, 12720);
  assert.equal(layout.nonSemantic, true);
  assert.equal(layout.coordinateSpace, "presentation-unscaled");
  const ordered = Array.from(layout.hotspots.values());
  for (let index = 0; index < ordered.length; index += 1) {
    const hotspot = ordered[index];
    assert.equal(hotspot.armIndex, index % 4);
    assert.equal(hotspot.armSlot, Math.floor(index / 4));
    assert.equal(hotspot.orderHash, galaxyBirthMacroHotspotOrderHash(hotspot.hotspotId));
    if (index) {
      const previous = ordered[index - 1];
      assert.ok(previous.orderHash < hotspot.orderHash
        || (previous.orderHash === hotspot.orderHash && previous.hotspotId < hotspot.hotspotId));
    }
    close(hotspot.normalizedRadius, 0.18 + 0.82 * hotspot.armSlot / 39);
    close(hotspot.normalizedTheta, hotspot.armIndex * Math.PI / 2 + 1.35 * Math.log(hotspot.normalizedRadius / 0.18));
    const expected = galaxyBirthMacroCurvePosition(layout, hotspot.armIndex, hotspot.normalizedRadius);
    close(distance(expected, hotspot.center), 0, 1e-9);
    assert.equal(hotspot.center.z, 0);
  }
  for (let arm = 0; arm < 4; arm += 1) {
    const along = ordered.filter((hotspot) => hotspot.armIndex === arm);
    const arcStep = layout.globalScale * Math.sqrt(1 + 1.35 ** 2) * 0.82 / 39;
    for (let slot = 1; slot < along.length; slot += 1) {
      close(layout.globalScale * Math.sqrt(1 + 1.35 ** 2)
        * (along[slot].normalizedRadius - along[slot - 1].normalizedRadius), arcStep, 1e-9);
    }
  }
});

check("requested-count-radii-and-all-pairs-include-optical-cloud-support", () => {
  const entries = Array.from(layout.hotspots.values());
  let minimum = Infinity;
  let formerlyConstrained = 0;
  for (let index = 0; index < entries.length; index += 1) {
    const first = entries[index];
    const original = raw.hotspots.get(first.hotspotId);
    assert.equal(first.paperCount, original.paperCount);
    assert.equal(first.radius, original.requestedRadius);
    assert.equal(first.requestedRadius, first.radius);
    assert.equal(first.supportRadius, 1.07 * first.radius);
    if (original.radius < original.requestedRadius) formerlyConstrained += 1;
    for (let otherIndex = index + 1; otherIndex < entries.length; otherIndex += 1) {
      const second = entries[otherIndex];
      const ratio = distance(first.center, second.center) / (first.supportRadius + second.supportRadius);
      assert.ok(ratio >= 1.25, `support overlap: ${first.hotspotId}/${second.hotspotId}: ${ratio}`);
      minimum = Math.min(minimum, ratio);
    }
  }
  assert.ok(formerlyConstrained > 0, "real fixture exercises removal of semantic-neighbor radius clipping");
  close(layout.diagnostics.minimumSeparationRatio, minimum);
  close(minimum, 1.25, 1e-10);
  const primary = layout.morphologyDescriptors.get(layout.primaryHotspotId);
  assert.equal(primary.paperCount, 931);
  assert.equal(primary.isPrimary, true);
  assert.equal(primary.morphology, "spiral");
});

check("shared-descriptors-retain-every-existing-local-morphology", () => {
  for (const [id, descriptor] of layout.morphologyDescriptors) {
    const { center: oldCenter, radius: oldRadius, ...oldRest } = raw.morphologyDescriptors.get(id);
    const { center, radius, ...rest } = descriptor;
    assert.deepEqual(rest, oldRest);
    assert.deepEqual(center, layout.hotspots.get(id).center);
    assert.equal(radius, layout.hotspots.get(id).radius);
    assert.deepEqual(mapMacroHotspotPosition(layout, id), center);
    assert.notDeepEqual(center, oldCenter);
    assert.ok(radius >= oldRadius);
  }
  const formalHotspots = new Map(formal.hotspots.map((hotspot) => [hotspot.id, hotspot]));
  for (const hotspot of mapped.hotspots) {
    const formalHotspot = formalHotspots.get(hotspot.hotspotId);
    assert.deepEqual(hotspot.targetPosition, { x: formalHotspot.x, y: formalHotspot.y, z: formalHotspot.z });
    assert.deepEqual(hotspot.targetPosition, layout.morphologyDescriptors.get(hotspot.hotspotId).center);
  }
});

check("paper-subsets-appends-and-formal-handoff-preserve-identities-and-positions", () => {
  assert.equal(mapped.papers.length, 6401);
  assert.equal(formal.papers.length, 25463);
  const allById = new Map(mapped.papers.map((paper) => [paper.paperId, paper]));
  const formalById = new Map(formal.papers.map((paper) => [paper.rawPaperId, paper]));
  const subset = mapGalaxyBirthMacroVisualState({ ...state, papers: state.papers.slice(100, 350).reverse() }, layout);
  for (const paper of subset.papers) assert.deepEqual(paper, allById.get(paper.paperId));
  for (let index = 0; index < mapped.papers.length; index += 1) {
    const paper = mapped.papers[index];
    const source = state.papers[index];
    const added = formalById.get(paper.paperId);
    assert.equal(paper.paperId, source.paperId);
    assert.equal(paper.hotspotId, source.hotspotId);
    assert.equal(paper.particleIndex, source.particleIndex);
    assert.equal(paper.slot, source.slot);
    assert.equal(paper.representative, source.representative);
    assert.deepEqual(paper.targetPosition, { x: added.x, y: added.y, z: added.z });
    assert.deepEqual(paper.targetPosition, morphologyPaperPosition(layout.morphologyDescriptors.get(paper.hotspotId), paper.paperId));
  }
  const exemplar = state.papers[0];
  const before = mapMacroPaperPosition(layout, exemplar);
  mapMacroPaperPosition(layout, { ...exemplar, paperId: "late-new-identity" });
  assert.deepEqual(mapMacroPaperPosition(layout, exemplar), before);
  assert.equal(mapMacroPaperPosition(layout, { paperId: "pending", hotspotId: layout.primaryHotspotId }), undefined);
  assert.equal(mapped.diagnostics.identityReplacementCount, 0);
});

check("global-bounds-cover-papers-local-support-and-complete-light-curves", () => {
  for (const paper of formal.papers) {
    assert.ok(distance(paper, layout.bounds.center) <= layout.bounds.radius + 1e-8);
    for (const axis of ["x", "y", "z"]) {
      assert.ok(paper[axis] >= layout.bounds.min[axis] - 1e-8);
      assert.ok(paper[axis] <= layout.bounds.max[axis] + 1e-8);
    }
  }
  for (const hotspot of layout.hotspots.values()) {
    assert.ok(distance(hotspot.center, layout.bounds.center) + hotspot.supportRadius <= layout.bounds.radius + 1e-8);
  }
  for (let arm = 0; arm < 4; arm += 1) {
    for (let sample = 0; sample <= 100; sample += 1) {
      const point = galaxyBirthMacroCurvePosition(layout, arm, 0.18 + 0.82 * sample / 100);
      const halfWidth = layout.globalScale * 0.04;
      assert.ok(distance(point, layout.bounds.center) + halfWidth <= layout.bounds.radius + 1e-8);
      assert.ok(Math.abs(point.x) + halfWidth <= layout.bounds.max.x + 1e-8);
      assert.ok(Math.abs(point.y) + halfWidth <= layout.bounds.max.y + 1e-8);
    }
  }
});

check("global-camera-samples-share-static-unscaled-curves-and-support", () => {
  const fingerprint = layout.layoutFingerprint;
  const samples = galaxyBirthMacroFramingPositions(layout);
  assert.equal(samples.length, 4 * 129 * 3 + 160 * 8);
  assert.ok(Object.isFrozen(samples));
  assert.deepEqual(galaxyBirthMacroFramingPositions(layout), samples);
  assert.equal(layout.layoutFingerprint, fingerprint);
  for (let arm = 0; arm < 4; arm += 1) {
    for (let sample = 0; sample <= 128; sample += 1) {
      const index = (arm * 129 + sample) * 3;
      const [center, positive, negative] = samples.slice(index, index + 3);
      const radius = 0.18 + 0.82 * sample / 128;
      close(distance(center, galaxyBirthMacroCurvePosition(layout, arm, radius)), 0, 1e-9);
      close(distance(center, positive), layout.globalScale * 0.04, 1e-9);
      close(distance(center, negative), layout.globalScale * 0.04, 1e-9);
      close((positive.x + negative.x) / 2, center.x, 1e-9);
      close((positive.y + negative.y) / 2, center.y, 1e-9);
      const theta = arm * Math.PI / 2 + 1.35 * Math.log(radius / 0.18);
      const tangentX = Math.cos(theta) - 1.35 * Math.sin(theta);
      const tangentY = Math.sin(theta) + 1.35 * Math.cos(theta);
      close((positive.x - center.x) * tangentX + (positive.y - center.y) * tangentY, 0, 1e-9);
    }
  }
  const localSamples = samples.slice(4 * 129 * 3);
  let index = 0;
  for (const hotspot of layout.hotspots.values()) {
    for (const signX of [-1, 1]) {
      for (const signY of [-1, 1]) {
        for (const signZ of [-1, 1]) {
          assert.deepEqual(localSamples[index++], {
            x: hotspot.center.x + signX * hotspot.supportRadius,
            y: hotspot.center.y + signY * hotspot.supportRadius,
            z: hotspot.center.z + signZ * hotspot.supportRadius,
          });
        }
      }
    }
  }
  for (const point of samples) {
    assert.ok(Object.isFrozen(point));
    for (const axis of ["x", "y", "z"]) {
      assert.ok(point[axis] >= layout.bounds.min[axis] - 1e-8 && point[axis] <= layout.bounds.max[axis] + 1e-8);
    }
  }
  assert.deepEqual(galaxyBirthMacroFramingPositions(createGalaxyBirthMacroLayout([])), []);
});

check("immutable-catalog-independent-from-callers-and-separate-fingerprints", () => {
  const reversed = createGalaxyBirthMacroLayout(state.hotspots.slice().reverse());
  const formalLayout = createGalaxyBirthMacroLayoutFromPayload(fixture.payload);
  assert.deepEqual(Array.from(reversed.hotspots), Array.from(layout.hotspots));
  assert.deepEqual(Array.from(formalLayout.hotspots), Array.from(layout.hotspots));
  assert.equal(reversed.layoutFingerprint, layout.layoutFingerprint);
  assert.equal(formalLayout.layoutFingerprint, layout.layoutFingerprint);
  assert.equal(layout.sourceFingerprint, raw.sourceFingerprint);
  assert.notEqual(layout.layoutFingerprint, layout.sourceFingerprint);
  assert.ok(Object.isFrozen(layout));
  assert.ok(Object.isFrozen(layout.hotspots));
  assert.ok(Object.isFrozen(layout.bounds));
  assert.ok(Object.isFrozen(layout.diagnostics.armCounts));
  assert.equal(layout.hotspots.set, undefined);
  assert.equal(layout.hotspots.delete, undefined);
  const id = layout.primaryHotspotId;
  assert.throws(() => { layout.hotspots.get(id).center.x = 0; }, TypeError);
  assert.throws(() => { layout.morphologyDescriptors.get(id).radius = 1; }, TypeError);
  assert.throws(() => { layout.morphologyDescriptors.get(id).basisX.x = 0; }, TypeError);
  assert.throws(() => { Map.prototype.set.call(layout.hotspots, "unknown", {}); }, TypeError);
  const independentSources = state.hotspots.map((hotspot) => ({ ...hotspot, targetPosition: { ...hotspot.targetPosition } }));
  const independent = createGalaxyBirthMacroLayout(independentSources);
  const oldSource = { ...independent.sourceHotspots.get(independentSources[0].hotspotId).sourcePosition };
  independentSources[0].targetPosition.x += 1000;
  independentSources[0].paperCount += 100;
  assert.deepEqual(independent.sourceHotspots.get(independentSources[0].hotspotId).sourcePosition, oldSource);
  assert.equal(independent.layoutFingerprint, layout.layoutFingerprint);
});

check("fingerprint-normalizes-only-serialized-derived-numbers-to-1e-9", () => {
  const before = digest({ hotspots: Array.from(layout.hotspots), descriptors: Array.from(layout.morphologyDescriptors) });
  const serialized = serializeGalaxyBirthMacroLayoutFingerprint(layout);
  assert.equal(JSON.parse(serialized).fingerprintPrecision, 1e-9);
  assert.equal(GALAXY_BIRTH_MACRO_FINGERPRINT_PRECISION, 1e-9);
  const [id, first] = layout.hotspots.entries().next().value;
  const withCenterX = (x) => ({ ...layout, hotspots: new Map([
    [id, { ...first, center: { ...first.center, x } }], ...Array.from(layout.hotspots).slice(1),
  ]) });
  const base = serializeGalaxyBirthMacroLayoutFingerprint(withCenterX(12.345678901));
  assert.equal(serializeGalaxyBirthMacroLayoutFingerprint(withCenterX(12.345678901 + 1e-12)), base);
  assert.notEqual(serializeGalaxyBirthMacroLayoutFingerprint(withCenterX(12.345678901 + 1e-7)), base);
  assert.equal(digest({ hotspots: Array.from(layout.hotspots), descriptors: Array.from(layout.morphologyDescriptors) }), before);
  assert.equal(layout.sourceFingerprint, raw.sourceFingerprint);
});

check("std-and-v8-math-pow-have-identical-normalized-layout-fingerprint", () => {
  const fixtureUrl = new URL("../src/lib/galaxyBirthArtReviewFixture.ts", import.meta.url).href;
  const layoutUrl = new URL("../src/lib/galaxyBirthMacroLayout.ts", import.meta.url).href;
  const childSource = `
    const { createGalaxyBirthArtReviewFixture } = await import(${JSON.stringify(fixtureUrl)});
    const { createGalaxyBirthMacroLayoutFromPayload, serializeGalaxyBirthMacroLayoutFingerprint } = await import(${JSON.stringify(layoutUrl)});
    const layout = createGalaxyBirthMacroLayoutFromPayload(createGalaxyBirthArtReviewFixture().payload);
    process.stdout.write(JSON.stringify({
      sourceFingerprint: layout.sourceFingerprint, layoutFingerprint: layout.layoutFingerprint,
      normalized: serializeGalaxyBirthMacroLayoutFingerprint(layout),
      hotspots: Array.from(layout.hotspots.values(), ({hotspotId, center, radius}) => ({hotspotId, center, radius})),
    }));
  `;
  const alternate = JSON.parse(execFileSync(process.execPath,
    ["--no-use-std-math-pow", "--experimental-strip-types", "--input-type=module", "-e", childSource],
    { encoding: "utf8", maxBuffer: 2 * 1024 * 1024 }));
  assert.equal(alternate.sourceFingerprint, layout.sourceFingerprint);
  assert.equal(alternate.normalized, serializeGalaxyBirthMacroLayoutFingerprint(layout));
  assert.equal(alternate.layoutFingerprint, layout.layoutFingerprint);
  let maxCenterDelta = 0;
  let maxRadiusDelta = 0;
  for (const hotspot of alternate.hotspots) {
    const native = layout.hotspots.get(hotspot.hotspotId);
    maxCenterDelta = Math.max(maxCenterDelta, distance(hotspot.center, native.center));
    maxRadiusDelta = Math.max(maxRadiusDelta, Math.abs(hotspot.radius - native.radius));
  }
  fingerprintRuntimeComparison = {
    standardLayoutFingerprint: layout.layoutFingerprint,
    alternatePowLayoutFingerprint: alternate.layoutFingerprint,
    normalizedSerializationEqual: true,
    precision: GALAXY_BIRTH_MACRO_FINGERPRINT_PRECISION,
    maxCenterDelta, maxRadiusDelta,
  };
});

check("unknown-incomplete-ambiguous-and-stale-sources-reject-without-raw-fallback", () => {
  const paper = state.papers[0];
  assert.throws(() => mapMacroPaperPosition(layout, { ...paper, hotspotId: "missing" }), RangeError);
  assert.throws(() => mapMacroPaperPosition(layout, { ...paper, hotspotId: undefined }), RangeError);
  assert.throws(() => mapMacroPaperPosition(layout, { paperId: "pending", hotspotId: "missing" }), RangeError);
  assert.throws(() => mapMacroPaperPosition(layout, { ...paper, targetPosition: { x: NaN, y: 0, z: 0 } }), RangeError);
  assert.throws(() => mapMacroHotspotPosition(layout, "missing"), RangeError);
  assert.throws(() => createGalaxyBirthMacroLayout([{ ...state.hotspots[0], targetPosition: undefined }]), RangeError);
  assert.throws(() => createGalaxyBirthMacroLayout([state.hotspots[0], state.hotspots[0]]), RangeError);
  assert.throws(() => createGalaxyBirthMacroLayout([{ ...state.hotspots[0], paperCount: 1.5 }]), RangeError);
  assert.throws(() => mapGalaxyBirthMacroVisualState({ ...state, hotspots: [
    { ...state.hotspots[0], paperCount: state.hotspots[0].paperCount + 1 },
  ] }, layout), RangeError);
  assert.throws(() => mapGalaxyBirthMacroVisualState({ ...state, hotspots: [
    { ...state.hotspots[0], targetPosition: { x: 0, y: 0, z: 0 } },
  ] }, layout), RangeError);
  assert.throws(() => mapGalaxyBirthMacroPayload({ ...fixture.payload, hotspots: fixture.payload.hotspots.slice(1) }, layout), RangeError);
  assert.throws(() => mapGalaxyBirthMacroPayload({ ...fixture.payload, papers: [
    { ...fixture.payload.papers[0], topicId: -999 },
  ] }, layout), RangeError);
  assert.throws(() => mapGalaxyBirthArtisticPaperPosition(raw, paper, "artistic-galaxy"), TypeError);
  assert.throws(() => mapGalaxyBirthArtisticVisualState(state, "artistic-galaxy", raw), TypeError);
  assert.throws(() => mapGalaxyBirthArtisticPayload(fixture.payload, "artistic-galaxy", raw), TypeError);
});

check("empty-singleton-and-uneven-catalogs-remain-finite", () => {
  const empty = createGalaxyBirthMacroLayout([]);
  assert.equal(empty.hotspots.size, 0);
  assert.equal(empty.bounds.radius, 0);
  assert.deepEqual(empty.diagnostics.armCounts, [0, 0, 0, 0]);
  const one = createGalaxyBirthMacroLayout([state.hotspots[0]]);
  assert.deepEqual(one.diagnostics.armCounts, [1, 0, 0, 0]);
  assert.ok(Number.isFinite(one.bounds.radius));
  assert.equal(one.morphologyDescriptors.get(one.primaryHotspotId).morphology, "spiral");
  const uneven = createGalaxyBirthMacroLayout(state.hotspots.slice(0, 7));
  assert.deepEqual(uneven.diagnostics.armCounts, [2, 2, 2, 1]);
  assert.ok(uneven.diagnostics.minimumSeparationRatio >= 1.25);
});

check("source-v20-metadata-and-legacy-semantic-roundtrip-untouched", () => {
  assert.equal(digest(fixture), sourceDigest);
  assert.equal(mapGalaxyBirthArtisticVisualState(state, "semantic", raw), state);
  assert.equal(mapGalaxyBirthArtisticPayload(fixture.payload, "semantic", raw), fixture.payload);
  assert.equal(mapped.runKey, state.runKey);
  assert.equal(mapped.lineage, state.lineage);
  assert.equal(mapped.snapshotId, state.snapshotId);
  assert.equal(mapped.layoutCheckpoint, state.layoutCheckpoint);
  assert.equal(formal.snapshotId, fixture.payload.snapshotId);
  assert.equal(formal.paperLayoutVersion, fixture.payload.paperLayoutVersion);
  assert.equal(formal.projectionVersion, fixture.payload.projectionVersion);
  assert.equal(formal.embeddingModelId, fixture.payload.embeddingModelId);
});

console.log(JSON.stringify({
  status: "PASS", scope: "phase-7-static-macro-gate-a-only", checks,
  size: fixture.size,
  sourceFingerprint: layout.sourceFingerprint, layoutFingerprint: layout.layoutFingerprint,
  fingerprintRuntimeComparison,
  globalScale: layout.globalScale, bounds: layout.bounds, diagnostics: layout.diagnostics,
  rawFixtureUnchanged: digest(fixture) === sourceDigest,
  gpuVisualAcceptance: "UNVERIFIED", dynamicIntegration: "NOT STARTED",
}, null, 2));
