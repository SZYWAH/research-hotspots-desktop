import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  createGalaxyBirthArtisticLayout,
  createGalaxyBirthArtisticLayoutFromPayload,
  mapGalaxyBirthArtisticPaperPosition,
  mapGalaxyBirthArtisticPayload,
  mapGalaxyBirthArtisticVisualState,
} from "../src/lib/galaxyBirthArtisticLayout.ts";
import { createGalaxyBirthArtReviewFixture } from "../src/lib/galaxyBirthArtReviewFixture.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";

const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const fixture = createGalaxyBirthArtReviewFixture();
const { base, complete, payload, size, metadata } = fixture;
const initial = reduceGalaxyBirthVisualState(null, { snapshot: base });
const visual = reduceGalaxyBirthVisualState(initial, { snapshot: complete });
const sourceDigest = digest({ base, complete, payload });
const checks = [];
const check = (name, operation) => { operation(); checks.push(name); };

check("actual-copy-25463-160-6401-exact-m7-union", () => {
  assert.deepEqual(size, { papers: 25463, hotspots: 160, preview: 6401, ordinary: 4096 });
  assert.equal(metadata.synthetic, false);
  assert.equal(payload.papers.length, 25463);
  assert.equal(payload.hotspots.length, 160);
  assert.equal(visual.papers.length, 6401);
  assert.equal(visual.papers.filter((paper) => paper.representative).length, 2742);
  assert.equal(complete.lineage.length, 160);
  assert.equal(metadata.paperCountSource, "exact-v20-paper-membership-count-per-hotspot");
  assert.equal(metadata.storedHotspotCountMismatchCount, 160);
  const counts = new Map();
  for (const paper of payload.papers) counts.set(paper.topicId, (counts.get(paper.topicId) ?? 0) + 1);
  for (const hotspot of payload.hotspots) assert.equal(hotspot.paperCount, counts.get(hotspot.topicId));
  assert.equal(payload.hotspots.reduce((sum, hotspot) => sum + hotspot.paperCount, 0), size.papers);
  // Cache provenance cannot be reconstructed from a completed V20 snapshot.
  assert.equal(complete.counts.paperCached, 0);
  assert.equal(complete.counts.paperInferred, 0);
});

check("geometry-exact-fingerprint-and-privacy-allowlist", () => {
  const raw = readFileSync(new URL("../src/lib/fixtures/galaxy-birth-art-review-v1.json", import.meta.url), "utf8").trim();
  const rows = JSON.parse(raw);
  const geometryText = "{" + raw.slice(raw.indexOf('"hotspots":['));
  assert.equal(createHash("sha256").update(geometryText).digest("hex"), metadata.geometryFingerprintSha256);
  assert.deepEqual(Object.keys(rows), ["schema", "metadata", "hotspots", "papers", "lineage"]);
  assert.equal(metadata.textIncluded, false);
  assert.equal(metadata.pathsIncluded, false);
  assert.doesNotMatch(raw, /[A-Za-z]:[\\/]|abstract|https?:|project-default|arxiv:/i);
  assert.equal(new Set(rows.papers.map((row) => row[0])).size, 25463);
  for (const row of rows.papers) {
    assert.match(row[0], /^paper-[a-f0-9]{24}$/);
    assert.match(row[6], /^[a-f0-9]{16}$/);
    assert.ok(row.slice(2, 5).every(Number.isFinite));
  }
  const sampled = rows.papers.filter((row) => row[7]).map((row) => row[0]).sort();
  const ranked = rows.papers.slice().sort((a, b) => a[6].localeCompare(b[6])).slice(0, 4096).map((row) => row[0]).sort();
  assert.deepEqual(sampled, ranked);
  for (let i = 0; i < rows.papers.length; i += 1) {
    assert.deepEqual([payload.papers[i].x, payload.papers[i].y, payload.papers[i].z], rows.papers[i].slice(2, 5));
  }
});

const layout = createGalaxyBirthArtisticLayout(visual.hotspots);
const transformed = mapGalaxyBirthArtisticVisualState(visual, "artistic-spiral", layout);
const artPayload = mapGalaxyBirthArtisticPayload(payload, "artistic-spiral", layout);
const formalById = new Map(artPayload.papers.map((paper) => [paper.rawPaperId, paper]));

check("centers-exact-topology-unchanged", () => {
  assert.equal(layout.hotspots.size, 160);
  assert.equal(transformed.hotspots, visual.hotspots);
  assert.equal(artPayload.hotspots, payload.hotspots);
  for (const hotspot of visual.hotspots) {
    assert.deepEqual(layout.hotspots.get(hotspot.hotspotId).center, hotspot.targetPosition);
  }
  assert.equal(createGalaxyBirthArtisticLayout(visual.hotspots.slice().reverse()).sourceFingerprint, layout.sourceFingerprint);
  assert.equal(createGalaxyBirthArtisticLayoutFromPayload(payload).sourceFingerprint, layout.sourceFingerprint);
});

check("preview-formal-sample-and-append-stable-identities", () => {
  const originalById = new Map(visual.papers.map((paper) => [paper.paperId, paper]));
  for (const paper of transformed.papers) {
    const original = originalById.get(paper.paperId);
    assert.equal(paper.particleIndex, original.particleIndex);
    assert.equal(paper.slot, original.slot);
    assert.equal(paper.hotspotId, original.hotspotId);
    const formal = formalById.get(paper.paperId);
    assert.deepEqual(paper.targetPosition, { x: formal.x, y: formal.y, z: formal.z });
  }
  const partial = mapGalaxyBirthArtisticVisualState({ ...visual, papers: visual.papers.slice(0, 500).reverse() }, "artistic-spiral", layout);
  const allById = new Map(transformed.papers.map((paper) => [paper.paperId, paper.targetPosition]));
  for (const paper of partial.papers) assert.deepEqual(paper.targetPosition, allById.get(paper.paperId));
  assert.equal(transformed.diagnostics.identityReplacementCount, 0);
  const exemplar = visual.papers[0];
  assert.deepEqual(mapGalaxyBirthArtisticPaperPosition(layout, { ...exemplar, representative: true }),
    mapGalaxyBirthArtisticPaperPosition(layout, { ...exemplar, representative: false }));
});

check("semantic-roundtrip-preserves-raw-source-and-run-metadata", () => {
  assert.equal(mapGalaxyBirthArtisticVisualState(visual, "semantic", layout), visual);
  assert.equal(mapGalaxyBirthArtisticPayload(payload, "semantic", layout), payload);
  assert.deepEqual(transformed.runKey, visual.runKey);
  assert.equal(transformed.snapshotId, visual.snapshotId);
  assert.equal(transformed.layoutCheckpoint, visual.layoutCheckpoint);
  assert.equal(transformed.lineage, visual.lineage);
  assert.equal(digest({ base, complete, payload }), sourceDigest);
  const noTarget = { paperId: "pending", hotspotId: visual.hotspots[0].hotspotId };
  assert.equal(mapGalaxyBirthArtisticPaperPosition(layout, noTarget), undefined);
  assert.equal(mapGalaxyBirthArtisticVisualState(initial, "artistic-spiral").papers.filter((paper) => paper.targetPosition).length, 0);
});

check("spiral-thin-disc-radius-bounded-by-real-neighbours", () => {
  let visibleArms = 0;
  let armCoherence = 0;
  let armSampleCount = 0;
  const originalById = new Map(visual.papers.map((paper) => [paper.paperId, paper]));
  for (const paper of transformed.papers) {
    const hotspot = layout.hotspots.get(paper.hotspotId);
    const p = paper.targetPosition;
    const offset = { x: p.x - hotspot.center.x, y: p.y - hotspot.center.y, z: p.z - hotspot.center.z };
    assert.ok(Math.hypot(offset.x, offset.y, offset.z) <= hotspot.radius * 1.01);
    if (hotspot.nearestDistinctCenterDistance !== null) assert.ok(hotspot.radius <= hotspot.nearestDistinctCenterDistance * 0.440000001);
    // Undo the deterministic disc orientation and measure two-arm angular phase.
    const dx = offset.x * Math.cos(hotspot.ascendingNode) + offset.y * Math.sin(hotspot.ascendingNode);
    const ty = -offset.x * Math.sin(hotspot.ascendingNode) + offset.y * Math.cos(hotspot.ascendingNode);
    const dy = ty * Math.cos(hotspot.inclination) + offset.z * Math.sin(hotspot.inclination);
    const dz = -ty * Math.sin(hotspot.inclination) + offset.z * Math.cos(hotspot.inclination);
    assert.ok(Math.abs(dz) <= hotspot.radius * 0.04500001);
    const radiusFraction = Math.hypot(dx, dy) / hotspot.radius;
    if (radiusFraction > 0.13) {
      armCoherence += Math.cos(2 * (Math.atan2(dy, dx) - hotspot.armPhase - 4.15 * Math.log(0.15 + radiusFraction)));
      armSampleCount += 1;
    }
    if (digest(p) !== digest(originalById.get(paper.paperId).targetPosition)) visibleArms += 1;
  }
  assert.ok(armCoherence / armSampleCount > 0.95);
  assert.ok(visibleArms > 6000);
});

check("sparse-coincident-centers-not-jittered-or-filled", () => {
  const h = (id, count, point) => ({ hotspotId: id, label: id, field: "test", paperCount: count, targetPosition: point });
  const center = { x: 2, y: 3, z: 4 };
  const sparseLayout = createGalaxyBirthArtisticLayout([h("one", 1, center), h("same", 2, center), h("far", 300, { x: 20, y: 3, z: 4 })]);
  assert.equal(sparseLayout.diagnostics.coincidentHotspotCount, 2);
  assert.deepEqual(sparseLayout.hotspots.get("one").center, center);
  assert.deepEqual(sparseLayout.hotspots.get("same").center, center);
  const one = { ...visual, hotspots: [h("one", 1, center)], papers: [{ ...visual.papers[0], hotspotId: "one", targetPosition: center }] };
  assert.equal(mapGalaxyBirthArtisticVisualState(one, "artistic-spiral").papers.length, 1);
  const empty = createGalaxyBirthArtisticLayout([]);
  assert.equal(empty.hotspots.size, 0);
  assert.equal(empty.diagnostics.radiusMin, 0);
});

console.log(JSON.stringify({
  status: "PASS", checks, size,
  source: metadata.source,
  sourceCoordinateFingerprintSha256: metadata.sourceCoordinateFingerprintSha256,
  geometryFingerprintSha256: metadata.geometryFingerprintSha256,
  actualMembershipCount: payload.hotspots.reduce((sum, hotspot) => sum + hotspot.paperCount, 0),
  storedSummaryCount: metadata.storedHotspotSummaryPaperCount,
  identityReplacementCount: transformed.diagnostics.identityReplacementCount,
  layout: layout.diagnostics,
  visualAcceptance: "UNVERIFIED",
}, null, 2));
