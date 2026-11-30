import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import * as THREE from "three";
import { createGalaxyBirthArtReviewFixture } from "../src/lib/galaxyBirthArtReviewFixture.ts";
import { createGalaxyBirthArtisticLayout, mapGalaxyBirthArtisticPaperPosition, galaxyBirthMorphologyReadableView } from "../src/lib/galaxyBirthArtisticLayout.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";
import { createGalaxyBirthCanvasRegistry, setGalaxyBirthPresentationAdapter, readGalaxyBirthCanvasFrame } from "../src/lib/galaxyBirthCanvasState.ts";
import { solveGalaxyBirthCameraFit, createGalaxyBirthCameraState, reduceGalaxyBirthCameraState } from "../src/lib/galaxyBirthCameraState.ts";

// CPU-only Gate A integration. Projection math is not screenshot or aesthetic acceptance.
const fixture = createGalaxyBirthArtReviewFixture();
const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const before = hash(fixture);
const state = reduceGalaxyBirthVisualState(null, { snapshot: fixture.complete });
const layout = createGalaxyBirthArtisticLayout(state.hotspots);
const adapter = (mode) => ({
  mode, sourceFingerprint: fixture.metadata.geometryFingerprintSha256,
  paper: (paperId, hotspotId, raw) => mapGalaxyBirthArtisticPaperPosition(layout, { paperId, hotspotId, targetPosition: raw }, mode),
  hotspot: (_id, raw) => ({ ...raw }), birth: () => ({ x: 0, y: 0, z: 0 }),
});
const registry = createGalaxyBirthCanvasRegistry(state, 0, { hydrateLatest: true, presentationAdapter: adapter("artistic-morphology") });
assert.equal(registry.renderPapers.length, 6401);
const slots = new Map(registry.renderPapers.map((p) => [p.paperId, p.particleIndex]));
const initial = registry.renderPapers.map((p) => ({ ...p.position }));
for (const mode of ["semantic", "artistic-spiral", "artistic-morphology"]) {
  setGalaxyBirthPresentationAdapter(registry, adapter(mode), 100, true);
  assert.equal(registry.diagnostics.presentationMode, mode);
  for (const paper of registry.renderPapers) {
    assert.equal(paper.particleIndex, slots.get(paper.paperId));
    assert.deepEqual(paper.position, paper.finalTarget);
    assert.deepEqual(paper.velocity, { x: 0, y: 0, z: 0 });
  }
}
assert.deepEqual(registry.renderPapers.map((p) => p.position), initial);
assert.equal(registry.diagnostics.identityReplacementCount, 0);
assert.equal(hash(fixture), before);

const primary = layout.morphologyDescriptors.get(layout.primaryHotspotId);
const direction = galaxyBirthMorphologyReadableView(primary);
const frame = readGalaxyBirthCanvasFrame(registry);
const points = frame.papers.filter((p) => p.hotspotId === primary.hotspotId).map((p) => new THREE.Vector3(p.position.x, p.position.y, p.position.z));
const center = new THREE.Vector3(primary.center.x, primary.center.y, primary.center.z).multiplyScalar(0.0047);
const measurements = [];
for (const [width, height] of [[1920, 1080], [1200, 650], [720, 900]]) {
  const aspect = width / height;
  const camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 240);
  camera.up.set(0, 0, 1);
  const fit = solveGalaxyBirthCameraFit({ positions: points, center,
    azimuth: direction.azimuth, elevation: direction.elevation, fovDegrees: 42, aspect, mode: "primary", near: camera.near });
  assert.equal(fit.ready, true);
  camera.near = fit.near; camera.far = fit.far;
  camera.position.set(fit.center.x, fit.center.y, fit.center.z).addScaledVector(
    new THREE.Vector3(direction.direction.x, direction.direction.y, direction.direction.z), fit.distance);
  camera.lookAt(fit.center.x, fit.center.y, fit.center.z);
  camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
  const coverage = points.map((p) => p.clone().project(camera)).map((p) => Math.hypot(
    p.x * Math.max(1, aspect), p.y * Math.max(1, 1 / aspect))).sort((a, b) => a - b);
  const p90 = coverage[Math.ceil(coverage.length * 0.90) - 1];
  assert.ok(p90 >= 0.50 && p90 <= 0.60, `actual THREE projection ${p90}`);
  measurements.push({ width, height, p90, near: camera.near, distance: fit.distance });
}
let cameraState = createGalaxyBirthCameraState("gate-A", { phase: "complete" });
assert.equal(cameraState.mode, "primary");
cameraState = reduceGalaxyBirthCameraState(cameraState, { type: "manual", runKey: cameraState.runKey });
const manual = reduceGalaxyBirthCameraState(cameraState, { type: "phase", phase: "complete", runKey: cameraState.runKey });
assert.equal(manual.owner, "manual");
assert.equal(manual.pendingFit, null);

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const canvas = read("../src/components/App17GalaxyCanvas.tsx");
const review = read("../src/components/GalaxyBirthArtReview.tsx");
const entry = read("../src/main.tsx");
const app = read("../src/App.tsx");
assert.ok(entry.includes('const birthDeepSpaceReview = import.meta.env.DEV'));
assert.ok(entry.includes('galaxy-birth-deep-space-review'));
assert.ok(review.includes('staticGate ? "hydrate-latest" : "live-run"'));
assert.ok(review.includes('!staticGate && <><button'));
assert.ok(canvas.includes('createEnvironmentStarLayer(currentPixelRatio, birthStaticGate)'));
assert.ok(canvas.includes('birthStaticGate ? 1 : fullscreenBlend'));
assert.ok(canvas.includes('if (birthStaticGate) return environmentStarLayer.object.visible ? APP17_ENVIRONMENT_STAR_COUNT : 0'));
assert.ok(canvas.includes('if (birthStaticGate) return { micro: getEnvironmentStarCount(), compact: 0, anchor: 0 }'));
assert.ok(canvas.includes('submittedPointsIncludingDecorative: renderer.info.render.points'));
assert.ok(canvas.includes('if (!birthStaticGate) environmentStarLayer.setCenter(camera.position)'));
assert.ok(canvas.includes('clipPosition.z = min(clipPosition.z, clipPosition.w * 0.9999)'));
assert.ok(canvas.includes('new THREE.Vector3(view.x, view.y, view.z).transformDirection(root.matrixWorld)'));
assert.ok(canvas.includes('birthOpticalLayer.dispose()'));
assert.equal(app.includes('birthReviewArtDirection='), false, "no live pipeline or Agent opt-in");
assert.equal(app.includes('artistic-morphology'), false);
console.log(JSON.stringify({ status: "PASS", scope: "Gate A CPU-only, not screenshot/visual acceptance",
  papers: fixture.size.papers, preview: registry.renderPapers.length, hotspots: layout.morphologyDescriptors.size,
  identityReplacementCount: registry.diagnostics.identityReplacementCount, actualProjection: measurements,
  staticVisualAcceptance: "UNVERIFIED", motionGate: "NOT STARTED" }, null, 2));
