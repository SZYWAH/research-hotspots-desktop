import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createGalaxyBirthArtReviewFixture } from "../src/lib/galaxyBirthArtReviewFixture.ts";
import { createGalaxyBirthOrganicMacroLayout, mapOrganicMacroPaperPosition,
  mapOrganicMacroHotspotPosition } from "../src/lib/galaxyBirthOrganicMacroLayout.ts";
import { GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS, galaxyBirthOrganicHotspotStyle,
  galaxyBirthOrganicPaperEligible, normalizeGalaxyBirthOrganicReviewFocus } from "../src/lib/galaxyBirthOrganicReviewFocus.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";
import { createGalaxyBirthCanvasRegistry, readGalaxyBirthCanvasFrame,
  setGalaxyBirthPaperDensity } from "../src/lib/galaxyBirthCanvasState.ts";
import { createGalaxyBirthOrganicMacroLayer } from "../src/visuals/galaxyBirthNebula/createGalaxyBirthOrganicMacroLayer.ts";

// CPU-only DEV Gate A audit; no renderer, database, desktop window or modeling.
const fixture = createGalaxyBirthArtReviewFixture();
const sourceHash = createHash("sha256").update(JSON.stringify(fixture)).digest("hex");
const state = reduceGalaxyBirthVisualState(null, { snapshot: fixture.complete });
const layout = createGalaxyBirthOrganicMacroLayout(state.hotspots);
const adapter = {
  mode: "artistic-galaxy", sourceFingerprint: fixture.metadata.geometryFingerprintSha256,
  paper: (paperId, hotspotId, raw) => mapOrganicMacroPaperPosition(layout,
    { paperId, hotspotId, targetPosition: raw }),
  hotspot: (id) => mapOrganicMacroHotspotPosition(layout, id),
  birth: () => ({ x: 0, y: 0, z: 0 }),
};
const registry = createGalaxyBirthCanvasRegistry(state, 0,
  { hydrateLatest: true, presentationAdapter: adapter });
const slots = new Map(registry.renderPapers.map((paper) => [paper.paperId, paper.particleIndex]));
const positions = new Map(registry.renderPapers.map((paper) => [paper.paperId, { ...paper.position }]));
const checks = [];
function check(label, body) { body(); checks.push(label); }

check("global-has-160-real-hotspots-and-zero-visible-papers", () => {
  assert.equal(fixture.size.hotspots, 160);
  assert.equal(layout.hotspots.size, 160);
  assert.equal(readGalaxyBirthCanvasFrame(registry).hotspots.length, 160);
  setGalaxyBirthPaperDensity(registry, new Map(), true);
  const frame = readGalaxyBirthCanvasFrame(registry);
  assert.equal(frame.diagnostics.visibleHotspotCount, 160);
  assert.equal(frame.diagnostics.visiblePaperCount, 0);
  assert(frame.papers.every((paper) => paper.alpha === 0));
});

check("any-hotspot-is-selectable-and-only-its-real-papers-can-be-visible", () => {
  const realIds = new Set(layout.hotspots.keys());
  const memberships = new Map();
  for (const paper of state.papers) {
    assert(realIds.has(paper.hotspotId));
    memberships.set(paper.hotspotId, (memberships.get(paper.hotspotId) ?? 0) + 1);
  }
  for (const hotspotId of realIds) {
    const focus = normalizeGalaxyBirthOrganicReviewFocus({ mode: "hotspot", hotspotId }, realIds);
    assert.deepEqual(focus, { mode: "hotspot", hotspotId });
    assert.equal(state.papers.filter((paper) => galaxyBirthOrganicPaperEligible(paper.hotspotId, focus)).length,
      memberships.get(hotspotId) ?? 0);
  }
  const ranked = state.hotspots.slice().sort((a, b) => b.paperCount - a.paperCount);
  const selections = [ranked[0], ranked.at(-1), state.hotspots.find((item) => item.hotspotId !== ranked[0].hotspotId)];
  for (const selected of selections) {
    const focus = { mode: "hotspot", hotspotId: selected.hotspotId };
    const selectedAlpha = new Map(state.papers.filter((paper) =>
      galaxyBirthOrganicPaperEligible(paper.hotspotId, focus)).map((paper) => [paper.paperId, 1]));
    setGalaxyBirthPaperDensity(registry, selectedAlpha, true);
    const frame = readGalaxyBirthCanvasFrame(registry);
    assert(frame.papers.every((paper) => paper.alpha <= 0.01 || paper.hotspotId === selected.hotspotId));
    assert.equal(frame.diagnostics.visiblePaperCount, selectedAlpha.size);
    assert.equal(frame.diagnostics.visibleHotspotCount, 160);
  }
  assert.equal(normalizeGalaxyBirthOrganicReviewFocus({ mode: "hotspot", hotspotId: "missing" }, realIds),
    GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS);
  setGalaxyBirthPaperDensity(registry, new Map(), true);
  assert.equal(readGalaxyBirthCanvasFrame(registry).diagnostics.visiblePaperCount, 0);
});

check("paper-count-style-is-weak-bounded-and-identity-remains-stable", () => {
  const counts = [...layout.sourceHotspots.values()].map((hotspot) => hotspot.paperCount);
  const low = Math.min(...counts); const high = Math.max(...counts);
  const smallest = galaxyBirthOrganicHotspotStyle(low, low, high);
  const largest = galaxyBirthOrganicHotspotStyle(high, low, high);
  assert(smallest.carrierDiameterCss >= 8.5 && largest.carrierDiameterCss <= 11);
  assert(largest.carrierDiameterCss - smallest.carrierDiameterCss <= 2.5);
  assert(largest.coreIntensity - smallest.coreIntensity <= 0.12 + 1e-9);
  assert(largest.haloStrength <= 0.11 + 1e-9);
  assert.deepEqual(new Map(registry.renderPapers.map((paper) => [paper.paperId, paper.particleIndex])), slots);
  assert.deepEqual(new Map(registry.renderPapers.map((paper) => [paper.paperId, { ...paper.position }])), positions);
  assert.equal(registry.diagnostics.identityReplacementCount, 0);
  assert.equal(registry.diagnostics.sourceCoordinateFingerprint, fixture.metadata.geometryFingerprintSha256);
  assert.equal(createHash("sha256").update(JSON.stringify(fixture)).digest("hex"), sourceHash);
});

check("nonsemantic-fine-stars-can-be-disabled-without-new-render-resources", () => {
  const layer = createGalaxyBirthOrganicMacroLayer();
  layer.setLayout(layout);
  assert.equal(layer.diagnostics().fineStarCount, 2200);
  layer.setFineStarsVisible(false);
  assert.equal(layer.diagnostics().fineStarCount, 0);
  assert.equal(layer.diagnostics().drawCalls, 1);
  assert.equal(layer.diagnostics().geometryCount, 2);
  layer.setFineStarsVisible(true);
  assert.equal(layer.diagnostics().fineStarCount, 2200);
  layer.dispose(); layer.dispose();
  assert.equal(layer.diagnostics().geometryCount, 0);
});

check("visibility-gate-is-dev-organic-only-and-no-motion-is-introduced", () => {
  const canvas = readFileSync(new URL("../src/components/App17GalaxyCanvas.tsx", import.meta.url), "utf8");
  const review = readFileSync(new URL("../src/components/GalaxyBirthArtReview.tsx", import.meta.url), "utf8");
  assert.match(canvas, /const organicHotspotReview = \(\) => birthMacroReview\(\)/);
  assert.match(canvas, /organicHotspotReview\(\) && !galaxyBirthOrganicPaperEligible/);
  assert.match(canvas, /setGalaxyBirthPaperDensity\(birthRegistry, new Map\(\), true\)/);
  assert.match(review, /birthReviewFocusHotspotId=\{organicReview \? focusedHotspotId : ""\}/);
  assert.match(review, /onSelect=\{organicReview \? chooseOrganicHotspot : noop\}/);
  assert.doesNotMatch(review, /setTimeout\([^)]*chooseOrganicHotspot/);
});

console.log(JSON.stringify({ status: "PASS", checks, hotspots: layout.hotspots.size,
  previewPapers: state.papers.length, sourceFingerprint: layout.sourceFingerprint,
  layoutFingerprint: layout.layoutFingerprint, identityReplacementCount: registry.diagnostics.identityReplacementCount }, null, 2));
