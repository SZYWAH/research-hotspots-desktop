import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createGalaxyResultPresentation, createGalaxyResultLoadGuard, galaxyResultScopeKey, shouldShowGalaxyResultBrowser,
  resolveGalaxyResultPaperIntent } from "../src/lib/galaxyResultPresentation.ts";
import { createGalaxyBirthArtReviewFixture } from "../src/lib/galaxyBirthArtReviewFixture.ts";
import { createGalaxyBirthCanvasRegistry, readGalaxyBirthCanvasFrame,
  setGalaxyBirthPaperDensity } from "../src/lib/galaxyBirthCanvasState.ts";

// CPU-only. The anonymous fixture is test input; it is never imported by the result entry.
const fixture = createGalaxyBirthArtReviewFixture();
const scope = { databaseDir: "D:/isolated-test", projectId: "audit-project", snapshotId: fixture.payload.snapshotId };
const sourceHash = () => createHash("sha256").update(JSON.stringify(fixture.payload)).digest("hex");
const before = sourceHash();
const result = createGalaxyResultPresentation(fixture.payload, scope);
const geometry = JSON.parse(readFileSync(new URL("../src/lib/fixtures/galaxy-birth-art-review-v1.json", import.meta.url), "utf8"));
const checks = [];
function check(name, body) { body(); checks.push(name); }

check("exact-full-committed-payload-not-sampled-fixture-protocol", () => {
  assert.equal(result.hotspots.length, 160);
  assert.equal(result.visual.papers.length, 25463);
  assert.equal(result.visual.status, "committed");
  assert.equal(result.visual.temporary, false);
  assert.equal(result.visual.counts.emittedEvents, 0);
  assert.equal(result.visual.sourceKind, null);
  assert.equal(result.snapshotId, fixture.payload.snapshotId);
  assert.equal(new Set(result.visual.papers.map((paper) => paper.paperId)).size, 25463);
  assert.equal([...result.paperIdsByHotspot.values()].reduce((sum, ids) => sum + ids.length, 0), 25463);
  for (const hotspot of result.hotspots) assert.equal(result.paperIdsByHotspot.get(hotspot.id).length, hotspot.paperCount);
  assert.equal(sourceHash(), before);
});

check("historical-summary-counts-use-full-memberships-without-source-mutation", () => {
  // Restore the actual stored summary counts retained by the read-only extractor.
  // The old fixture had already substituted full membership counts, hiding this bug.
  const storedCounts = new Map(geometry.hotspots.map((row) => [row[0], row[6]]));
  const sourceHotspots = fixture.payload.hotspots.map((hotspot) => Object.freeze({
    ...hotspot, paperCount: storedCounts.get(hotspot.id),
  }));
  const records = sourceHotspots.map((hotspot) => Object.freeze({
    id: hotspot.id, paperCount: hotspot.paperCount,
  }));
  const raw = Object.freeze({ ...fixture.payload, hotspots: Object.freeze(sourceHotspots),
    hotspotRecords: Object.freeze(records) });
  const beforeRaw = createHash("sha256").update(JSON.stringify(raw)).digest("hex");
  assert.equal(raw.hotspots.reduce((sum, hotspot) => sum + hotspot.paperCount, 0), 5340);
  assert.equal(raw.paperCount, 25463);
  const restored = createGalaxyResultPresentation(raw, scope);
  assert.equal(restored.visual.papers.length, 25463);
  assert.equal(restored.hotspots.reduce((sum, hotspot) => sum + hotspot.paperCount, 0), 25463);
  assert.notEqual(restored.payload, raw);
  assert.notEqual(restored.payload.hotspots, raw.hotspots);
  assert.equal(restored.payload.papers, raw.papers);
  assert.equal(restored.payload.hotspotRecords, raw.hotspotRecords);
  assert.equal(restored.payload.snapshotId, raw.snapshotId);
  for (const hotspot of restored.hotspots) {
    const actual = restored.paperIdsByHotspot.get(hotspot.id).length;
    assert.equal(hotspot.paperCount, actual);
    assert.equal(restored.payload.hotspots.find((item) => item.id === hotspot.id).paperCount, actual);
    assert.equal(restored.visual.hotspots.find((item) => item.hotspotId === hotspot.id).paperCount, actual);
    assert.equal(restored.macroLayout.sourceHotspots.get(hotspot.id).paperCount, actual);
  }
  assert.deepEqual(restored.hotspots.map((hotspot) => hotspot.id), result.hotspots.map((hotspot) => hotspot.id));
  assert.deepEqual(restored.visual.papers, result.visual.papers);
  assert.deepEqual(restored.paperIdsByHotspot, result.paperIdsByHotspot);
  assert.equal(restored.macroLayout.layoutFingerprint, result.macroLayout.layoutFingerprint);
  assert.equal(restored.adapter.sourceFingerprint, result.adapter.sourceFingerprint);
  assert.equal(createHash("sha256").update(JSON.stringify(raw)).digest("hex"), beforeRaw);
  assert.throws(() => createGalaxyResultPresentation({ ...raw, papers: raw.papers.slice(1) }, scope));
  const reordered = createGalaxyResultPresentation({ ...raw,
    hotspots: raw.hotspots.slice().reverse(), papers: raw.papers.slice().reverse() }, scope);
  assert.deepEqual(reordered.hotspots, restored.hotspots);
  assert.deepEqual(reordered.paperIdsByHotspot, restored.paperIdsByHotspot);
  assert.equal(reordered.macroLayout.layoutFingerprint, restored.macroLayout.layoutFingerprint);
});

check("global-zero-paper-and-only-selected-hotspot-members-no-identity-replacement", () => {
  const registry = createGalaxyBirthCanvasRegistry(result.visual, 0, { hydrateLatest: true, presentationAdapter: result.adapter });
  const indices = new Map(registry.renderPapers.map((paper) => [paper.paperId, paper.particleIndex]));
  setGalaxyBirthPaperDensity(registry, new Map(), true);
  let frame = readGalaxyBirthCanvasFrame(registry);
  assert.equal(frame.diagnostics.visiblePaperCount, 0);
  assert.equal(frame.hotspots.length, 160);
  for (const selected of [result.hotspots[0], result.hotspots.at(-1)]) {
    const ids = result.paperIdsByHotspot.get(selected.id);
    setGalaxyBirthPaperDensity(registry, new Map(ids.map((id) => [id, 1])), true);
    frame = readGalaxyBirthCanvasFrame(registry);
    assert.equal(frame.diagnostics.visiblePaperCount, ids.length);
    assert(frame.papers.every((paper) => paper.alpha <= .01 || paper.hotspotId === selected.id));
  }
  setGalaxyBirthPaperDensity(registry, new Map(), true);
  assert.equal(readGalaxyBirthCanvasFrame(registry).diagnostics.visiblePaperCount, 0);
  assert.deepEqual(new Map(registry.renderPapers.map((paper) => [paper.paperId, paper.particleIndex])), indices);
  assert.equal(registry.diagnostics.identityReplacementCount, 0);
});

check("input-order-preserves-identity-membership-raw-coordinates-and-display", () => {
  const shuffled = { ...fixture.payload, hotspots: fixture.payload.hotspots.slice().reverse(), papers: fixture.payload.papers.slice().reverse() };
  const next = createGalaxyResultPresentation(shuffled, scope);
  assert.equal(next.macroLayout.layoutFingerprint, result.macroLayout.layoutFingerprint);
  assert.equal(next.adapter.sourceFingerprint, result.adapter.sourceFingerprint);
  assert.deepEqual(next.visual.papers, result.visual.papers);
  assert.deepEqual(next.paperIdsByHotspot, result.paperIdsByHotspot);
  for (const paper of result.visual.papers.slice(0, 100)) assert.deepEqual(
    next.adapter.paper(paper.paperId, paper.hotspotId, paper.targetPosition),
    result.adapter.paper(paper.paperId, paper.hotspotId, paper.targetPosition));
  assert.equal(sourceHash(), before);
});

check("different-real-hotspot-count-is-not-hardcoded-to-160", () => {
  const keep = fixture.payload.hotspots.slice(0, 3);
  const keys = new Set(keep.map((hotspot) => JSON.stringify([hotspot.field, hotspot.topicId])));
  const papers = fixture.payload.papers.filter((paper) => keys.has(JSON.stringify([paper.field, paper.topicId])));
  const small = createGalaxyResultPresentation({ ...fixture.payload, hotspots: keep, papers,
    hotspotCount: keep.length, paperCount: papers.length }, scope);
  assert.equal(small.hotspots.length, 3);
  assert.equal(small.macroLayout.hotspots.size, 3);
  assert.equal(small.visual.papers.length, papers.length);
});

check("mismatched-incomplete-or-invalid-payload-cannot-be-promoted", () => {
  assert.throws(() => createGalaxyResultPresentation({ ...fixture.payload, snapshotId: "old" }, scope));
  assert.throws(() => createGalaxyResultPresentation({ ...fixture.payload, ready: false }, scope));
  assert.throws(() => createGalaxyResultPresentation({ ...fixture.payload, papers: fixture.payload.papers.slice(1) }, scope));
  assert.throws(() => createGalaxyResultPresentation({ ...fixture.payload, papers: [...fixture.payload.papers, fixture.payload.papers[0]] }, scope));
  assert.throws(() => createGalaxyResultPresentation({ ...fixture.payload,
    hotspots: [{ ...fixture.payload.hotspots[0], z: NaN }, ...fixture.payload.hotspots.slice(1)] }, scope));
  assert.throws(() => createGalaxyResultPresentation({ ...fixture.payload, hotspotCount: fixture.payload.hotspotCount - 1 }, scope));
  assert.throws(() => createGalaxyResultPresentation({ ...fixture.payload,
    hotspots: [...fixture.payload.hotspots.slice(1), fixture.payload.hotspots[1]] }, scope));
  assert.throws(() => createGalaxyResultPresentation({ ...fixture.payload,
    hotspots: [{ ...fixture.payload.hotspots[0], paperCount: -1 }, ...fixture.payload.hotspots.slice(1)] }, scope));
  assert.throws(() => createGalaxyResultPresentation({ ...fixture.payload,
    papers: [{ ...fixture.payload.papers[0], topicId: -999 }, ...fixture.payload.papers.slice(1)] }, scope));
  assert.throws(() => createGalaxyResultPresentation({ ...fixture.payload,
    papers: [{ ...fixture.payload.papers[0], x: NaN }, ...fixture.payload.papers.slice(1)] }, scope));
});

check("late-queries-retry-unmount-and-A-B-A-use-revision-not-only-key", () => {
  const guard = createGalaxyResultLoadGuard();
  const a = galaxyResultScopeKey(scope);
  const b = galaxyResultScopeKey({ ...scope, projectId: "other" });
  const first = guard.begin(a);
  const second = guard.begin(b);
  const third = guard.begin(a);
  assert.equal(guard.accepts(first, a), false);
  assert.equal(guard.accepts(second, b), false);
  assert.equal(guard.accepts(third, a), true);
  const retry = guard.begin(a);
  assert.equal(guard.accepts(third, a), false);
  guard.invalidate();
  assert.equal(guard.accepts(retry, a), false);
});

check("automatic-results-do-not-truncate-live-playback-or-promote-uncommitted-terminals", () => {
  const input = { intent: "auto", snapshotId: scope.snapshotId, stageRunning: false, terminalUncommitted: false };
  assert.equal(shouldShowGalaxyResultBrowser(input), true); // completed view on page return
  assert.equal(shouldShowGalaxyResultBrowser({ ...input, liveRunKey: "new" }), false);
  assert.equal(shouldShowGalaxyResultBrowser({ ...input, liveRunKey: "new", settledRunKey: "old" }), false);
  assert.equal(shouldShowGalaxyResultBrowser({ ...input, liveRunKey: "new", settledRunKey: "new" }), true);
  assert.equal(shouldShowGalaxyResultBrowser({ ...input, intent: "open", liveRunKey: "new" }), true);
  assert.equal(shouldShowGalaxyResultBrowser({ ...input, intent: "observe" }), false);
  for (const intent of ["auto", "open"]) {
    assert.equal(shouldShowGalaxyResultBrowser({ ...input, intent, terminalUncommitted: true }), false);
    assert.equal(shouldShowGalaxyResultBrowser({ ...input, intent, stageRunning: true }), false);
    assert.equal(shouldShowGalaxyResultBrowser({ ...input, intent, snapshotId: "" }), false);
  }
});

check("exact-paper-navigation-is-scoped-and-independent-of-title-or-current-page", () => {
  const paper = { id: "paper-not-on-first-page", title: "Ambiguous title" };
  const intent = { scope, paper };
  assert.equal(resolveGalaxyResultPaperIntent(intent, "d:\\ISOLATED-TEST\\", scope.projectId), paper);
  assert.equal(resolveGalaxyResultPaperIntent(intent, scope.databaseDir, "other"), undefined);
  assert.equal(resolveGalaxyResultPaperIntent(intent, "D:/other", scope.projectId), undefined);
});

check("entry-has-no-fixture-or-preview-runtime-and-renderer-opt-in-requires-exact-committed-state", () => {
  const browser = readFileSync(new URL("../src/components/GalaxyResultBrowser.tsx", import.meta.url), "utf8");
  const canvas = readFileSync(new URL("../src/components/App17GalaxyCanvas.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(browser, /ArtReviewFixture|modelingPreviewRuntime|queryNow/);
  assert.match(browser, /getPapersByIds\(scope.databaseDir, scope.projectId, ids\)/);
  assert.match(browser, /key=\{galaxyResultScopeKey\(props.scope\)\}/);
  assert.match(canvas, /resultPresentation.visual === birthVisualState/);
  assert.match(canvas, /birthVisualState\?\.status === "committed" && !birthVisualState.temporary/);
  assert.match(canvas, /paper.alpha <= 0.05 \|\| paper.hotspotId !== birthReviewFocusHotspotIdRef.current/);
  assert.match(canvas, /birthResultBrowser && targetId !== releaseHoverId/);
});

console.log(JSON.stringify({ status: "PASS", checks, sourceFingerprintUnchanged: sourceHash() === before,
  papers: result.visual.papers.length, hotspots: result.hotspots.length, identityReplacementCount: 0,
  nativeAcceptance: "UNVERIFIED", visualAcceptance: "UNVERIFIED", performance: "UNVERIFIED" }, null, 2));
