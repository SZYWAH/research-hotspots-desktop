import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { createGalaxyBirthArtReviewFixture } from "../src/lib/galaxyBirthArtReviewFixture.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";
import { createGalaxyBirthOrganicMacroLayout, createGalaxyBirthOrganicMacroLayoutV3,
  isGalaxyBirthOrganicMacroLayout,
  mapOrganicMacroPaperPosition, organicMacroFramingPositions, organicMacroV3Height,
} from "../src/lib/galaxyBirthOrganicMacroLayout.ts";
import { galaxyBirthOrganicPaperEligible, measureGalaxyBirthOrganicHotspotVisibility } from
  "../src/lib/galaxyBirthOrganicReviewFocus.ts";
import { createGalaxyBirthOrganicMacroLayer } from
  "../src/visuals/galaxyBirthNebula/createGalaxyBirthOrganicMacroLayer.ts";
import { createGalaxyBirthOpticalLayer } from
  "../src/visuals/galaxyBirthNebula/createGalaxyBirthOpticalLayer.ts";

const fixture = createGalaxyBirthArtReviewFixture();
const state = reduceGalaxyBirthVisualState(null, { snapshot: fixture.complete });
const old = createGalaxyBirthOrganicMacroLayout(state.hotspots);
const next = createGalaxyBirthOrganicMacroLayoutV3(state.hotspots);
const checks = [];
function check(name, body) { body(); checks.push(name); }

check("v3-keeps-every-xy-identity-and-raw-source-while-adding-thin-depth", () => {
  assert.equal(next.version, "sidera-galaxy-birth-organic-macro-v3");
  assert.equal(next.hotspots.size, 160);
  assert.equal(next.sourceFingerprint, old.sourceFingerprint);
  assert.notEqual(next.layoutFingerprint, old.layoutFingerprint);
  const depths = new Set();
  for (const [id, hotspot] of next.hotspots) {
    const prior = old.hotspots.get(id);
    assert.equal(hotspot.center.x, prior.center.x);
    assert.equal(hotspot.center.y, prior.center.y);
    assert.equal(hotspot.paperCount, prior.paperCount);
    assert(Math.abs(hotspot.center.z) <= next.globalScale * 0.05);
    assert.equal(next.morphologyDescriptors.get(id).center.z, hotspot.center.z);
    depths.add(hotspot.center.z.toFixed(6));
  }
  assert(depths.size > 100, "hotspots must not occupy one height platform");
  assert.equal(createGalaxyBirthOrganicMacroLayoutV3(state.hotspots.slice().reverse()).layoutFingerprint,
    next.layoutFingerprint);
  for (const paper of state.papers) {
    const a = mapOrganicMacroPaperPosition(old, paper);
    const b = mapOrganicMacroPaperPosition(next, paper);
    assert.equal(a.x, b.x); assert.equal(a.y, b.y);
    assert(Math.abs((b.z - a.z)
      - (next.hotspots.get(paper.hotspotId).center.z - old.hotspots.get(paper.hotspotId).center.z)) < 1e-12);
  }
});

check("continuous-four-arm-mesh-follows-the-same-disc-height-and-has-no-cut-triangles", () => {
  const layer = createGalaxyBirthOrganicMacroLayer();
  layer.setLayout(old);
  const oldTriangles = layer.diagnostics().triangleCount;
  layer.setLayout(next);
  assert.equal(layer.diagnostics().triangleCount, 4 * 128 * 2 + 2);
  assert(layer.diagnostics().triangleCount > oldTriangles);
  assert.equal(layer.diagnostics().layoutVersion, next.version);
  const positions = layer.object.children[0].geometry.getAttribute("position");
  assert(Math.abs(positions.getZ(0) - organicMacroV3Height(positions.getX(0), positions.getY(0), next.globalScale)) < 1e-7);
  assert.equal(layer.object.children[0].material.uniforms.uContinuous.value, 1);
  layer.setFineStarsVisible(false);
  assert.equal(layer.diagnostics().fineStarCount, 0);
  assert.equal(layer.diagnostics().drawCalls, 1);
  assert.equal(layer.diagnostics().textureCount, 0);
  assert(layer.object.children.every((item) => item.raycast() === undefined));
  assert(organicMacroFramingPositions(next).some((point) => point.z !== 0));
  layer.dispose(); layer.dispose();
  assert.equal(layer.diagnostics().geometryCount, 0);
});

check("canvas-catalog-sync-routes-both-organic-versions-to-the-visible-macro-layer", () => {
  assert(isGalaxyBirthOrganicMacroLayout(old));
  assert(isGalaxyBirthOrganicMacroLayout(next));
  assert(!isGalaxyBirthOrganicMacroLayout({ kind: "legacy" }));
  const canvasSource = readFileSync(new URL("../src/components/App17GalaxyCanvas.tsx", import.meta.url), "utf8");
  assert(canvasSource.includes("const organic = isGalaxyBirthOrganicMacroLayout(macro) ? macro : null;"));
  assert(canvasSource.includes("birthOrganicMacroLayer?.setLayout(organic);"));
});

check("160-aggregate-halos-in-global-one-detailed-disc-in-selected-close-up", () => {
  const layer = createGalaxyBirthOpticalLayer();
  layer.setCatalog([...next.morphologyDescriptors.values()]);
  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.0001, 100);
  camera.position.set(0, 0, 4); camera.updateMatrixWorld();
  layer.update({ camera, organicReviewFocusHotspotId: null,
    viewportWidthCss: 1920, viewportHeightCss: 1080 });
  assert.equal(layer.object.count, 160);
  assert.equal(layer.diagnostics().softHaloCount, 160);
  const shape = layer.object.geometry.getAttribute("opticalShape");
  assert(Array.from({ length: 160 }, (_, index) => shape.getW(index)).every((value) => value < 0));
  const chosen = next.primaryHotspotId;
  layer.update({ camera, organicReviewFocusHotspotId: chosen,
    viewportWidthCss: 1920, viewportHeightCss: 1080,
    projectedDiameterCssByHotspotId: new Map([[chosen, 300]]) });
  assert.equal(layer.diagnostics().softHaloCount, 159);
  assert.equal(Array.from({ length: 160 }, (_, index) => shape.getW(index)).filter((value) => value > 0).length, 1);
  assert.equal(layer.diagnostics().textureCount, 0);
  assert.equal(layer.diagnostics().bloomDrawCalls, 0);
  layer.dispose(); layer.dispose();
  assert.equal(layer.diagnostics().geometryCount, 0);
});

check("global-has-zero-papers-and-screen-diagnostics-do-not-confuse-catalog-with-separation", () => {
  assert(state.papers.every((paper) => !galaxyBirthOrganicPaperEligible(paper.hotspotId, { mode: "global" })));
  const chosen = next.primaryHotspotId;
  assert(state.papers.some((paper) => galaxyBirthOrganicPaperEligible(paper.hotspotId,
    { mode: "hotspot", hotspotId: chosen })));
  const measured = measureGalaxyBirthOrganicHotspotVisibility([
    { x: 10, y: 10, diameterCss: 10, inFrustum: true },
    { x: 13, y: 11, diameterCss: 10, inFrustum: true },
    { x: 50, y: 30, diameterCss: 10, inFrustum: true },
    { x: 1000, y: 1000, diameterCss: 10, inFrustum: false },
  ]);
  assert.deepEqual(measured, { catalogCount: 4, inFrustumCount: 3, overlapGroupCount: 1 });
});

console.log(JSON.stringify({ status: "PASS", checks, sourceFingerprint: next.sourceFingerprint,
  oldLayoutFingerprint: old.layoutFingerprint, newLayoutFingerprint: next.layoutFingerprint,
  hotspotCount: next.hotspots.size, globalPaperCount: 0, gpuPerformance: "UNVERIFIED",
  staticVisualAcceptance: "UNVERIFIED" }, null, 2));
