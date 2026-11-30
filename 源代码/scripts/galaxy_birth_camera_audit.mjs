import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import {
  createGalaxyBirthCameraState,
  measureGalaxyBirthCameraProjection,
  preserveGalaxyBirthCameraProjection,
  projectGalaxyBirthCameraPoint,
  reduceGalaxyBirthCameraState,
  solveGalaxyBirthCameraFit,
} from "../src/lib/galaxyBirthCameraState.ts";

const approx = (actual, expected, epsilon = 1e-7) => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
};
const runKey = "db:project:operation:revision:generation";
const event = (state, value) => reduceGalaxyBirthCameraState(state, { runKey: state.runKey, ...value });
const consumed = (state) => event(state, { type: "consume-fit", revision: state.pendingFit.revision });

// Recovery starts in the correct mode without needing a future phase transition.
for (const phase of ["stabilizing", "complete"]) {
  const state = createGalaxyBirthCameraState(runKey, { phase });
  assert.equal(state.mode, "primary");
  assert.equal(state.owner, "auto");
  assert.equal(state.pendingFit.reason, "initial");
}
let camera = consumed(createGalaxyBirthCameraState(runKey));
assert.equal(camera.mode, "global");
camera = event(camera, { type: "phase", phase: "stabilizing" });
assert.equal(camera.mode, "primary");
assert.equal(camera.pendingFit.reason, "phase");
camera = consumed(camera);
assert.equal(event(camera, { type: "phase", phase: "complete" }).pendingFit, null);

let manualDuringBirth = event(consumed(createGalaxyBirthCameraState(runKey)), { type: "manual" });
manualDuringBirth = event(manualDuringBirth, { type: "phase", phase: "complete" });
assert.equal(manualDuringBirth.modeSelection, "auto");
assert.equal(manualDuringBirth.owner, "manual");
assert.equal(manualDuringBirth.mode, "global");
assert.equal(manualDuringBirth.pendingFit, null);

// Explicit global selection survives completion. Fit current never changes modes.
camera = event(camera, { type: "mode", mode: "global" });
camera = consumed(camera);
camera = event(camera, { type: "manual" });
camera = event(camera, { type: "phase", phase: "complete" });
assert.equal(camera.owner, "manual");
assert.equal(camera.mode, "global");
assert.equal(camera.pendingFit, null);
camera = event(camera, { type: "fit" });
assert.equal(camera.owner, "auto");
assert.equal(camera.mode, "global");
camera = event(camera, { type: "mode", mode: "auto" });
assert.equal(camera.mode, "primary");

// Run changes reset owner/mode, but delayed updates from the old run are inert.
camera = event(camera, { type: "manual" });
camera = event(camera, { type: "run", runKey: "run-B", phase: "condensing" });
assert.equal(camera.owner, "auto");
assert.equal(camera.mode, "global");
const identity = camera;
assert.equal(reduceGalaxyBirthCameraState(camera, { type: "phase", runKey, phase: "complete" }), identity);
camera = event(camera, { type: "run", runKey, phase: "complete" });
assert.equal(camera.mode, "primary");

// Expansion only records current geometry. Resize requests coalesce; there is no
// stored early-chaos pose to resurrect when exiting a completed observation.
camera = createGalaxyBirthCameraState(runKey, { phase: "complete", viewport: { width: 1200, height: 600 } });
camera = consumed(camera);
camera = event(camera, { type: "viewport", width: 1200, height: 600, expanded: true });
assert.equal(camera.pendingFit, null);
camera = event(camera, { type: "viewport", width: 1920, height: 1080, expanded: true });
assert.equal(camera.pendingFit.kind, "fit");
assert.equal(camera.mode, "primary");
camera = consumed(camera);
camera = event(camera, { type: "manual" });
camera = event(camera, { type: "viewport", width: 1000, height: 700, expanded: false });
const firstRevision = camera.pendingFit.revision;
camera = event(camera, { type: "viewport", width: 600, height: 900, expanded: false });
assert.equal(camera.pendingFit.kind, "preserve-projection");
assert.deepEqual(camera.pendingFit.fromViewport, { width: 1920, height: 1080 });
assert.equal(event(camera, { type: "consume-fit", revision: firstRevision }), camera);
camera = consumed(camera);
assert.equal(event(camera, { type: "viewport", width: 600, height: 900, expanded: false }), camera);

const pose = { center: { x: 3, y: -8, z: 6 }, distance: 20, azimuth: 0.8, elevation: 0.32 };
const resized = preserveGalaxyBirthCameraProjection(pose, { width: 1920, height: 1080 }, { width: 600, height: 900 }, 42);
assert.deepEqual(resized.center, pose.center);
assert.equal(resized.azimuth, pose.azimuth);
assert.equal(resized.elevation, pose.elevation);
const planePoint = { x: pose.center.x - Math.sin(pose.azimuth), y: pose.center.y + Math.cos(pose.azimuth), z: pose.center.z };
approx(
  projectGalaxyBirthCameraPoint(planePoint, { ...pose, fovDegrees: 42, aspect: 1920 / 1080 }).shortEdgeCoverage,
  projectGalaxyBirthCameraPoint(planePoint, { ...resized, fovDegrees: 42, aspect: 600 / 900 }).shortEdgeCoverage,
);
const returned = preserveGalaxyBirthCameraProjection(resized, { width: 600, height: 900 }, { width: 1920, height: 1080 }, 42);
approx(returned.distance, pose.distance);

// Independent perspective reference, derived from camera position and a Z-up
// look-at basis rather than the helper's fitting thresholds.
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const normalized = (v) => { const length = Math.hypot(v.x, v.y, v.z); return { x: v.x / length, y: v.y / length, z: v.z / length }; };
function screenProjection(point, options, distance) {
  const position = {
    x: options.center.x + distance * Math.cos(options.elevation) * Math.cos(options.azimuth),
    y: options.center.y + distance * Math.cos(options.elevation) * Math.sin(options.azimuth),
    z: options.center.z + distance * Math.sin(options.elevation),
  };
  const backward = normalized(sub(position, options.center));
  const right = normalized(cross({ x: 0, y: 0, z: 1 }, backward));
  const up = cross(backward, right);
  const offset = sub(point, position);
  const depth = -dot(offset, backward);
  const tangent = Math.tan(options.fovDegrees * Math.PI / 360);
  const x = dot(offset, right) / (depth * tangent * options.aspect);
  const y = dot(offset, up) / (depth * tangent);
  return { x, y, coverage: Math.hypot(x * Math.max(1, options.aspect), y * Math.max(1, 1 / options.aspect)) };
}
const percentile = (values, ratio) => values.slice().sort((a, b) => a - b)[Math.ceil(values.length * ratio) - 1];
const center = { x: 400, y: -300, z: 90 };
const papers = Array.from({ length: 2048 }, (_, index) => {
  const z = 1 - 2 * (index + 0.5) / 2048;
  const azimuth = index * Math.PI * (3 - Math.sqrt(5));
  const radius = 8 + (index % 37) / 37 * 2;
  return { x: center.x + radius * Math.sqrt(1 - z * z) * Math.cos(azimuth), y: center.y + radius * Math.sqrt(1 - z * z) * Math.sin(azimuth), z: center.z + radius * z };
});
const projectedMeasurements = [];
for (const aspect of [16 / 9, 1, 2 / 3]) {
  for (const azimuth of [0, 0.8, 2.2]) {
    const options = { positions: papers, center, azimuth, elevation: 0.32, fovDegrees: 42, aspect, mode: "primary" };
    const fit = solveGalaxyBirthCameraFit(options);
    const projected = papers.map((point) => screenProjection(point, options, fit.distance).coverage);
    const p90 = percentile(projected, 0.9);
    const p99 = percentile(projected, 0.99);
    assert.ok(p90 >= 0.5 && p90 <= 0.6, `primary P90=${p90}`);
    assert.ok(p99 <= 0.84 + 1e-8, `primary P99=${p99}`);
    approx(fit.coverageP90, p90);
    approx(fit.coverageP99, p99);
    assert.deepEqual(fit.center, center);
    assert.equal(fit.constraintLimited, false);
    projectedMeasurements.push({ aspect, azimuth, p90, p99 });
  }
}

const hotspots = Array.from({ length: 160 }, (_, index) => ({
  x: center.x + Math.cos(index * 1.9) * (150 + index * 2),
  y: center.y + Math.sin(index * 1.9) * (100 + index * 1.5),
  z: center.z + Math.sin(index * 0.8) * 80,
}));
for (const aspect of [16 / 9, 2 / 3]) {
  const options = { positions: papers, hotspotCenters: hotspots, center, azimuth: 0.6, elevation: 0.32, fovDegrees: 42, aspect, mode: "global" };
  const fit = solveGalaxyBirthCameraFit(options);
  const boundary = Math.max(...hotspots.map((point) => {
    const projected = screenProjection(point, options, fit.distance);
    return Math.max(Math.abs(projected.x), Math.abs(projected.y));
  }));
  assert.ok(boundary <= 0.94 + 1e-8);
  approx(fit.hotspotBoundaryCoverage, boundary);
}

// Primary framing deliberately prioritizes the readable subject. Peripheral
// real papers remain in the data; they no longer force a tiny central cluster.
const outliers = papers.map((point, index) => index < 100 ? {
  x: center.x + (point.x - center.x) * 50,
  y: center.y + (point.y - center.y) * 50,
  z: center.z,
} : point);
const limited = solveGalaxyBirthCameraFit({ positions: outliers, center, azimuth: 0, elevation: 0.32, fovDegrees: 42, aspect: 16 / 9, mode: "primary" });
assert.equal(limited.constraintLimited, false);
assert.ok(limited.coverageP90 >= 0.5 && limited.coverageP90 <= 0.6);
assert.ok(limited.coverageP99 > 0.84, "peripheral clipping is allowed instead of pulling the subject away");
assert.ok(limited.outOfViewportPointCount > 0);
assert.equal(limited.reason, "primary-periphery-outside");
assert.equal(limited.clipPolicy, "primary-subject-first");
const missingGeometry = solveGalaxyBirthCameraFit({ positions: [], center, azimuth: 0, elevation: 0.3, fovDegrees: 42, aspect: 1, mode: "primary" });
assert.ok(Number.isFinite(missingGeometry.distance));
assert.equal(missingGeometry.ready, false);
assert.equal(missingGeometry.reason, "waiting-for-geometry");
const pendingCamera = createGalaxyBirthCameraState(runKey, { phase: "complete" });
assert.ok(pendingCamera.pendingFit, "a waiting fit must not be acknowledged by the renderer");

// Actual THREE math with the renderer's real initial near=.1, including the
// .0047-scaled data regime. No WebGLRenderer, Canvas or GPU is constructed.
const rootMatrices = [new THREE.Matrix4(), new THREE.Matrix4().compose(
  new THREE.Vector3(3, -2, 5),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, -0.3, 0.6)),
  new THREE.Vector3(1.7, 0.65, 1.1),
)];
const actualProjectionMeasurements = [];
for (const radius of [0.001, 0.015, 0.1, 1, 10]) {
  const localCenter = new THREE.Vector3(0.02, -0.03, 0.01);
  const localPoints = Array.from({ length: 1024 }, (_, index) => {
    const z = 1 - 2 * (index + 0.5) / 1024;
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    return localCenter.clone().add(new THREE.Vector3(
      radius * Math.sqrt(1 - z * z) * Math.cos(angle),
      radius * Math.sqrt(1 - z * z) * Math.sin(angle), radius * z,
    ));
  });
  for (const [matrixIndex, worldMatrix] of rootMatrices.entries()) {
    for (const aspect of [16 / 9, 1, 2 / 3]) {
      const actualCamera = new THREE.PerspectiveCamera(42, aspect, 0.1, 240);
      actualCamera.up.set(0, 0, 1);
      const options = {
        positions: localPoints, center: localCenter, azimuth: 0.8, elevation: 0.32,
        fovDegrees: actualCamera.getEffectiveFOV(), aspect, mode: "primary",
        near: actualCamera.near, worldMatrix: worldMatrix.elements,
      };
      const before = JSON.stringify({ localPoints, localCenter, matrix: worldMatrix.elements });
      const fitted = solveGalaxyBirthCameraFit(options);
      assert.equal(fitted.ready, true);
      assert.equal(fitted.previousNear, 0.1);
      assert.equal(fitted.requestedMode, "primary");
      assert.equal(fitted.effectiveMode, "primary");
      assert.equal(fitted.coordinateSpace, "transformed-world");
      assert.ok(fitted.near > 0 && fitted.far > fitted.maxDistance);
      assert.ok(fitted.minDistance < fitted.distance * 0.081);
      if (radius <= 0.015) assert.ok(fitted.minDistance < 0.1, "inherited .8 minimum is gone");
      actualCamera.near = fitted.near;
      actualCamera.far = fitted.far;
      actualCamera.position.set(
        fitted.center.x + fitted.distance * Math.cos(options.elevation) * Math.cos(options.azimuth),
        fitted.center.y + fitted.distance * Math.cos(options.elevation) * Math.sin(options.azimuth),
        fitted.center.z + fitted.distance * Math.sin(options.elevation),
      );
      actualCamera.lookAt(fitted.center.x, fitted.center.y, fitted.center.z);
      actualCamera.updateMatrixWorld(true);
      actualCamera.updateProjectionMatrix();
      const ndcs = localPoints.map((point) => point.clone().applyMatrix4(worldMatrix).project(actualCamera));
      const measured = ndcs.map((point) => Math.hypot(point.x * Math.max(1, aspect), point.y * Math.max(1, 1 / aspect)));
      const p90 = percentile(measured, 0.9);
      const p99 = percentile(measured, 0.99);
      assert.ok(p90 >= 0.5 && p90 <= 0.6, `actual THREE P90=${p90}, radius=${radius}, matrix=${matrixIndex}`);
      approx(p90, fitted.coverageP90);
      approx(p99, fitted.coverageP99);
      const actualMeasured = measureGalaxyBirthCameraProjection({
        positions: localPoints, center: localCenter, worldMatrix: worldMatrix.elements,
        cameraProjectionMatrix: actualCamera.projectionMatrix.elements,
        cameraWorldInverse: actualCamera.matrixWorldInverse.elements,
        width: aspect * 1080, height: 1080,
      });
      assert.equal(actualMeasured.ready, true);
      assert.equal(actualMeasured.frontPointCount, localPoints.length);
      assert.equal(actualMeasured.clippedPointCount, 0);
      approx(actualMeasured.coverageP90, p90);
      approx(actualMeasured.coverageP99, p99);
      approx(actualMeasured.centerOffsetShortEdge, 0);
      assert.ok(ndcs.every((point) => point.z >= -1 && point.z <= 1), "valid subject is within actual clip planes");
      assert.equal(JSON.stringify({ localPoints, localCenter, matrix: worldMatrix.elements }), before, "source and root remain immutable");
      const freshNearFit = solveGalaxyBirthCameraFit({ ...options, near: 0.00001 });
      approx(freshNearFit.distance, fitted.distance);
      approx(freshNearFit.near, fitted.near);
      actualProjectionMeasurements.push({ radius, matrixIndex, aspect, p90, p99, near: fitted.near, minDistance: fitted.minDistance });
    }
  }
}
const invalidTransform = solveGalaxyBirthCameraFit({ positions: papers, center, azimuth: 0, elevation: 0.3, fovDegrees: 42, aspect: 1, mode: "primary", worldMatrix: [1, 2] });
assert.equal(invalidTransform.ready, false);
assert.equal(invalidTransform.reason, "invalid-transform");

// Measurement must catch an applied camera that differs from its stale fit
// diagnostic. Matrix values, Float32 point attributes, zoom, view offset and
// clipping are measured without reconstructing camera pose from solver inputs.
const actualMeasurementCamera = new THREE.PerspectiveCamera(42, 16 / 9, 0.00001, 10);
actualMeasurementCamera.up.set(0, 0, 1);
const actualMeasurementRoot = new THREE.Matrix4().compose(
  new THREE.Vector3(-0.17, 0.086, -0.021),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0.1, -0.2)),
  new THREE.Vector3(1.1, 0.8, 1.3),
);
const attribute = new Float32Array(Array.from({ length: 180 }, (_, index) => {
  const angle = index * Math.PI * 2 / 180;
  return [Math.cos(angle) * 0.015, Math.sin(angle) * 0.012, Math.sin(angle * 3) * 0.001];
}).flat());
const attributePoints = Array.from({ length: 180 }, (_, index) => ({
  x: attribute[index * 3], y: attribute[index * 3 + 1], z: attribute[index * 3 + 2],
}));
const measurementFit = solveGalaxyBirthCameraFit({
  positions: attributePoints, center: { x: 0, y: 0, z: 0 }, worldMatrix: actualMeasurementRoot.elements,
  azimuth: Math.PI / 4, elevation: 0.3, aspect: 16 / 9, fovDegrees: 42, mode: "primary",
});
const applyMeasurementDistance = (multiplier) => {
  actualMeasurementCamera.position.set(
    measurementFit.center.x + measurementFit.distance * multiplier * Math.cos(0.3) * Math.cos(Math.PI / 4),
    measurementFit.center.y + measurementFit.distance * multiplier * Math.cos(0.3) * Math.sin(Math.PI / 4),
    measurementFit.center.z + measurementFit.distance * multiplier * Math.sin(0.3),
  );
  actualMeasurementCamera.lookAt(measurementFit.center.x, measurementFit.center.y, measurementFit.center.z);
  actualMeasurementCamera.updateMatrixWorld(true);
  actualMeasurementCamera.updateProjectionMatrix();
};
const measureApplied = (points = attributePoints, overrides = {}) => measureGalaxyBirthCameraProjection({
  positions: points, center: { x: 0, y: 0, z: 0 }, worldMatrix: new Float32Array(actualMeasurementRoot.elements),
  cameraProjectionMatrix: actualMeasurementCamera.projectionMatrix.elements,
  cameraWorldInverse: actualMeasurementCamera.matrixWorldInverse.elements,
  width: 1920, height: 1080, ...overrides,
});
applyMeasurementDistance(1);
const measuredCorrect = measureApplied();
approx(measuredCorrect.coverageP90, measurementFit.coverageP90, 1e-5);
applyMeasurementDistance(3);
const measuredWrongDistance = measureApplied();
assert.ok(measuredWrongDistance.coverageP90 < 0.23, "actual far-away camera cannot report the expected .55 fit");
approx(measurementFit.coverageP90, 0.55, 0.02);
applyMeasurementDistance(1);
actualMeasurementCamera.zoom = 0.5;
actualMeasurementCamera.updateProjectionMatrix();
approx(measureApplied().coverageP90, measuredCorrect.coverageP90 * 0.5, 1e-5);
actualMeasurementCamera.zoom = 1;
actualMeasurementCamera.setViewOffset(1920, 1080, 200, 0, 1920, 1080);
actualMeasurementCamera.updateProjectionMatrix();
const offsetMeasurement = measureApplied();
assert.ok(offsetMeasurement.centerOffsetShortEdge > 0.3, "matrix-derived center reveals an off-center subject");
approx(offsetMeasurement.coverageP90, measuredCorrect.coverageP90, 1e-5);
actualMeasurementCamera.clearViewOffset();
actualMeasurementCamera.near = 0.1;
actualMeasurementCamera.updateProjectionMatrix();
const clipMeasurement = measureApplied();
assert.ok(clipMeasurement.depthClippedPointCount > 0, "inherited near=.1 becomes a measured clip failure");
assert.ok(clipMeasurement.clippedPointCount > 0);
assert.equal(measureApplied(attributePoints, { width: 0 }).ready, false);
assert.equal(measureApplied(attributePoints, { cameraProjectionMatrix: [1] }).reason, "invalid-input");
assert.equal(measureApplied([], {}).reason, "no-front-points");
const invalidPointMeasurement = measureApplied([{ x: NaN, y: 0, z: 0 }, ...attributePoints]);
assert.equal(invalidPointMeasurement.invalidPointCount, 1);

// Integration guard: pure fitting cannot detect a Canvas that repeatedly
// restarts an unfinished ease or advances it on the independent wall clock.
const canvasSource = readFileSync(new URL("../src/components/App17GalaxyCanvas.tsx", import.meta.url), "utf8");
const periodicFitEnd = canvasSource.indexOf("birthLastNarrativeCameraUpdateAtMs = birthTick.nowMs;");
assert.ok(periodicFitEnd >= 0, "Canvas retains a named narrative camera fit boundary");
const periodicFitStart = canvasSource.lastIndexOf("if (", periodicFitEnd);
const periodicFitCondition = canvasSource.slice(periodicFitStart, periodicFitEnd);
assert.match(periodicFitCondition, /!orbit\.transition\b/, "periodic fits may not restart an unfinished camera transition");
assert.match(periodicFitCondition, /!birthMotionPausedRef\.current\b/, "periodic fitting respects pause");
assert.match(periodicFitCondition, /birthTick\.nowMs\s*-\s*birthLastNarrativeCameraUpdateAtMs/, "fit cadence uses playback time");
assert.match(canvasSource, /advanceOrbitTransition\(orbit,\s*birthRegistry\s*\?\s*birthTick\.nowMs\s*:\s*now\)/,
  "observer camera easing uses the same clock as particles");
assert.match(canvasSource, /const\s+frameInterval\s*=\s*birthRegistry\s*\|\|[^?;]+\?\s*APP17_INTERACTION_FRAME_INTERVAL/,
  "observer playback always takes the interaction cadence, never the legacy 24 FPS ambient branch");
assert.match(canvasSource, /if\s*\(overviewAmbientActiveBefore\s*&&\s*!birthRegistry\)\s*trackOverviewAmbientCadence\(now\)/,
  "observer frames cannot feed the legacy overview ambient degradation heuristic");

console.log(JSON.stringify({
  status: "PASS",
  scope: "pure-camera-state-and-actual-three-perspective-projection-no-gpu",
  recoveryFinalMode: "primary",
  manualCompletion: "preserved",
  viewportRequests: "coalesced-without-old-pose",
  primaryProjectionMeasurements: projectedMeasurements,
  all160HotspotCenters: "within-94-percent-boundary",
  primaryPeriphery: "subject-first-explicit-outside-counts",
  actualThreeProjection: {
    cases: actualProjectionMeasurements.length,
    sourceNear: 0.1,
    radii: [0.001, 0.015, 0.1, 1, 10],
    matrices: ["identity", "translated-rotated-nonuniform-scale"],
    minimumP90: Math.min(...actualProjectionMeasurements.map((item) => item.p90)),
    maximumP90: Math.max(...actualProjectionMeasurements.map((item) => item.p90)),
    tinyHotspot: actualProjectionMeasurements.find((item) => item.radius === 0.015 && item.matrixIndex === 0 && item.aspect === 16 / 9),
  },
  renderedCameraMeasurement: {
    correctCoverage: measuredCorrect.coverageP90,
    wrongDistanceCoverage: measuredWrongDistance.coverageP90,
    offsetDetected: offsetMeasurement.centerOffsetShortEdge,
    inheritedNearDepthClipped: clipMeasurement.depthClippedPointCount,
    populations: "caller-explicit-all-primary-and-visible-primary",
  },
  canvasSourceIntegration: { periodicFitWaitsForTransition: true, cameraUsesPlaybackClock: true, observerUsesInteractionCadence: true, legacyAmbientDegradationExcluded: true },
  nativeScreenshotAcceptance: "UNVERIFIED",
}, null, 2));
