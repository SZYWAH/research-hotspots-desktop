import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import ts from "typescript";
import * as THREE from "three";
import { createGalaxyBirthArtReviewFixture } from "../src/lib/galaxyBirthArtReviewFixture.ts";
import {
  createGalaxyBirthArtisticLayout,
  galaxyBirthMorphologyReadableView,
  mapGalaxyBirthArtisticPaperPosition,
} from "../src/lib/galaxyBirthArtisticLayout.ts";
import {
  createGalaxyBirthMacroLayout,
  mapMacroHotspotPosition,
  mapMacroPaperPosition,
} from "../src/lib/galaxyBirthMacroLayout.ts";
import { reduceGalaxyBirthVisualState } from "../src/lib/galaxyBirthVisualState.ts";
import {
  GALAXY_BIRTH_COORDINATE_SCALE,
  createGalaxyBirthCanvasRegistry,
  finalizeGalaxyBirthHandoff,
  prepareGalaxyBirthHandoff,
  readGalaxyBirthCanvasFrame,
  setGalaxyBirthPresentationAdapter,
} from "../src/lib/galaxyBirthCanvasState.ts";
import {
  createGalaxyBirthCameraState,
  measureGalaxyBirthCameraProjection,
  preserveGalaxyBirthCameraProjection,
  reduceGalaxyBirthCameraState,
  solveGalaxyBirthCameraFit,
} from "../src/lib/galaxyBirthCameraState.ts";

// CPU-only integration of the fixed anonymous fixture. No renderer, database,
// native window or modeling work. Run sequentially after the resource gate:
// node --experimental-strip-types scripts/galaxy_birth_macro_integration_audit.mjs
const checks = [];
const check = async (name, body) => { await body(); checks.push(name); };
const digest = (value) => createHash("sha256").update(JSON.stringify(value, (_key, item) =>
  item instanceof Map ? { map: [...item] } : item instanceof Set ? { set: [...item] } : item)).digest("hex");
const close = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);
const position = ({ x, y, z }) => ({ x, y, z });
const scaled = ({ x, y, z }) => ({
  x: x * GALAXY_BIRTH_COORDINATE_SCALE,
  y: y * GALAXY_BIRTH_COORDINATE_SCALE,
  z: z * GALAXY_BIRTH_COORDINATE_SCALE,
});
const percentile = (values, ratio) => values.slice().sort((a, b) => a - b)[Math.ceil(values.length * ratio) - 1];
const fixture = createGalaxyBirthArtReviewFixture();
const fixtureDigest = digest(fixture);
const state = reduceGalaxyBirthVisualState(null, { snapshot: fixture.complete });
assert.ok(state);
const stateDigest = digest(state);
const local = createGalaxyBirthArtisticLayout(state.hotspots);
const macro = createGalaxyBirthMacroLayout(state.hotspots);
const sourceFingerprint = fixture.metadata.geometryFingerprintSha256;
const adapter = (mode) => ({
  mode, sourceFingerprint,
  paper: (paperId, hotspotId, raw) => mode === "artistic-galaxy"
    ? mapMacroPaperPosition(macro, { paperId, hotspotId, targetPosition: raw })
    : mapGalaxyBirthArtisticPaperPosition(local, { paperId, hotspotId, targetPosition: raw }, mode),
  hotspot: (hotspotId, raw) => mode === "artistic-galaxy"
    ? mapMacroHotspotPosition(macro, hotspotId) : { ...raw },
  birth: () => ({ x: 0, y: 0, z: 0 }),
});
const registry = createGalaxyBirthCanvasRegistry(state, 0, {
  hydrateLatest: true, presentationAdapter: adapter("artistic-galaxy"),
});
const initialSlots = new Map(registry.renderPapers.map((paper) => [paper.paperId, paper]));
const initialIndices = new Map(registry.renderPapers.map((paper) => [paper.paperId, paper.particleIndex]));
const initialPositions = registry.renderPapers.map((paper) => position(paper.position));
const initialPositionById = new Map(registry.renderPapers.map((paper) => [paper.paperId, position(paper.position)]));
const initialSources = new Map(registry.renderPapers.map((paper) => [paper.paperId, position(paper.sourcePosition)]));
const sourceHotspots = new Map(state.hotspots.map((hotspot) => [hotspot.hotspotId, position(hotspot.targetPosition)]));
const slotArray = registry.slots;

function assertCurrentMapping(mode) {
  const mapping = adapter(mode);
  assert.equal(registry.slots, slotArray, "one registry owns the original particle slot buffer");
  assert.equal(registry.diagnostics.presentationMode, mode);
  assert.equal(registry.diagnostics.sourceCoordinateFingerprint, sourceFingerprint);
  for (const paper of registry.renderPapers) {
    const expected = scaled(mapping.paper(paper.paperId, paper.hotspotId, paper.sourcePosition));
    assert.deepEqual(paper.position, expected, "the selected static layout applies exactly one Canvas scale");
    assert.deepEqual(paper.finalTarget, expected);
    assert.deepEqual(paper.velocity, { x: 0, y: 0, z: 0 });
    if (initialSlots.has(paper.paperId)) {
      assert.equal(paper, initialSlots.get(paper.paperId));
      assert.equal(paper.particleIndex, initialIndices.get(paper.paperId));
      assert.deepEqual(paper.sourcePosition, initialSources.get(paper.paperId));
    }
  }
  for (const hotspot of registry.hotspots.values()) {
    assert.deepEqual(hotspot.position, scaled(mapping.hotspot(hotspot.hotspotId, sourceHotspots.get(hotspot.hotspotId))));
    assert.deepEqual(registry.presentationTransform.rawHotspotPositionById.get(hotspot.hotspotId),
      sourceHotspots.get(hotspot.hotspotId));
  }
  assert.equal(registry.diagnostics.identityReplacementCount, 0);
}

await check("real-fixture-creates-one-macro-registry-with-raw-source-preserved", () => {
  assert.deepEqual(fixture.size, { papers: 25463, hotspots: 160, preview: 6401, ordinary: 4096 });
  assert.equal(registry.renderPapers.length, fixture.size.preview);
  assert.equal(registry.capacity, fixture.size.papers);
  assert.equal(registry.hotspots.size, fixture.size.hotspots);
  assert.equal(macro.sourceFingerprint, local.sourceFingerprint);
  assert.notEqual(macro.layoutFingerprint, macro.sourceFingerprint);
  assert.equal(macro.nonSemantic, true);
  assertCurrentMapping("artistic-galaxy");
  assert.equal(digest(fixture), fixtureDigest);
  assert.equal(digest(state), stateDigest);
});

await check("repeated-macro-semantic-morphology-roundtrips-preserve-slots-and-source", () => {
  let time = 100;
  for (let cycle = 0; cycle < 2; cycle += 1) {
    for (const mode of ["semantic", "artistic-morphology", "artistic-galaxy"]) {
      assert.equal(setGalaxyBirthPresentationAdapter(registry, adapter(mode), time, true), true);
      assertCurrentMapping(mode);
      time += 100;
    }
    assert.deepEqual(registry.renderPapers.map((paper) => paper.position), initialPositions);
  }
  assert.equal(digest(fixture), fixtureDigest);
  assert.equal(digest(state), stateDigest);
});

await check("unknown-hotspot-in-either-mapping-stage-rejects-the-entire-switch", () => {
  setGalaxyBirthPresentationAdapter(registry, adapter("semantic"), 800, true);
  const oldAdapter = registry.presentationAdapter;
  const registryDigest = digest(registry);
  const lastHotspotId = [...registry.hotspots.keys()].at(-1);
  const lastPaperId = registry.renderPapers.at(-1).paperId;
  let hotspotCalls = 0;
  const badHotspotAdapter = {
    ...adapter("artistic-galaxy"),
    hotspot: (id) => {
      hotspotCalls += 1;
      return mapMacroHotspotPosition(macro, id === lastHotspotId ? "missing-macro-hotspot" : id);
    },
  };
  assert.throws(() => setGalaxyBirthPresentationAdapter(registry, badHotspotAdapter, 900, true), RangeError);
  assert.equal(hotspotCalls, fixture.size.hotspots, "fail only after earlier hotspot targets have been calculated");
  assert.equal(registry.presentationAdapter, oldAdapter);
  assert.equal(digest(registry), registryDigest, "no coordinates, paths, diagnostics or mappings may publish partially");
  let paperCalls = 0;
  const badPaperAdapter = {
    ...adapter("artistic-galaxy"),
    paper: (paperId, hotspotId, raw) => {
      paperCalls += 1;
      return mapMacroPaperPosition(macro, { paperId,
        hotspotId: paperId === lastPaperId ? "missing-macro-hotspot" : hotspotId, targetPosition: raw });
    },
  };
  assert.throws(() => setGalaxyBirthPresentationAdapter(registry, badPaperAdapter, 900, true), RangeError);
  assert.equal(paperCalls, fixture.size.preview, "fail after hotspot and earlier paper targets were calculated");
  assert.equal(registry.presentationAdapter, oldAdapter);
  assert.equal(digest(registry), registryDigest);
  assertCurrentMapping("semantic");
  setGalaxyBirthPresentationAdapter(registry, adapter("artistic-galaxy"), 1000, true);
  assertCurrentMapping("artistic-galaxy");
});

const measurements = [];
await check("actual-three-camera-matrices-fit-global-80-and-primary-55-across-viewports", () => {
  const frame = readGalaxyBirthCanvasFrame(registry);
  const primary = macro.morphologyDescriptors.get(macro.primaryHotspotId);
  assert.ok(primary);
  const readable = galaxyBirthMorphologyReadableView(primary);
  for (const [width, height] of [[1920, 1080], [1200, 650], [720, 900]]) {
    for (const mode of ["global", "primary"]) {
      const aspect = width / height;
      const positions = frame.papers.filter((paper) => mode === "global" || paper.hotspotId === primary.hotspotId)
        .map((paper) => new THREE.Vector3(paper.position.x, paper.position.y, paper.position.z));
      const center = scaled(mode === "global" ? macro.bounds.center : primary.center);
      const angles = mode === "global" ? { azimuth: Math.PI / 4, elevation: Math.PI / 3 } : readable;
      const hotspotCenters = mode === "global" ? [...registry.hotspots.values()].map((hotspot) => hotspot.position) : [];
      const camera = new THREE.PerspectiveCamera(42, aspect, 0.1, 240);
      camera.up.set(0, 0, 1);
      const fit = solveGalaxyBirthCameraFit({ positions, center, hotspotCenters,
        azimuth: angles.azimuth, elevation: angles.elevation,
        fovDegrees: camera.getEffectiveFOV(), aspect, mode, near: camera.near });
      assert.equal(fit.ready, true);
      assert.equal(fit.targetCoverageP90, mode === "global" ? 0.8 : 0.55);
      camera.near = fit.near;
      camera.far = fit.far;
      camera.position.set(
        fit.center.x + fit.distance * Math.cos(angles.elevation) * Math.cos(angles.azimuth),
        fit.center.y + fit.distance * Math.cos(angles.elevation) * Math.sin(angles.azimuth),
        fit.center.z + fit.distance * Math.sin(angles.elevation),
      );
      camera.lookAt(fit.center.x, fit.center.y, fit.center.z);
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix();
      const ndcs = positions.map((paper) => paper.clone().project(camera));
      const coverage = ndcs.map((p) => Math.hypot(p.x * Math.max(1, aspect), p.y * Math.max(1, 1 / aspect)));
      const p90 = percentile(coverage, 0.90);
      const expected = mode === "global" ? [0.75, 0.85] : [0.50, 0.60];
      assert.ok(p90 >= expected[0] && p90 <= expected[1], `${mode} actual THREE P90=${p90} at ${width}x${height}`);
      close(p90, fit.coverageP90);
      const measured = measureGalaxyBirthCameraProjection({ positions, center,
        cameraProjectionMatrix: camera.projectionMatrix.elements,
        cameraWorldInverse: camera.matrixWorldInverse.elements, width, height });
      assert.equal(measured.ready, true);
      assert.equal(measured.frontPointCount, positions.length);
      assert.equal(measured.depthClippedPointCount, 0);
      close(measured.coverageP90, p90);
      close(measured.centerOffsetShortEdge, 0);
      if (mode === "global") {
        const boundary = Math.max(...hotspotCenters.map((p) => {
          const projected = new THREE.Vector3(p.x, p.y, p.z).project(camera);
          return Math.max(Math.abs(projected.x), Math.abs(projected.y));
        }));
        assert.ok(boundary <= 0.94 + 1e-9);
        close(boundary, fit.hotspotBoundaryCoverage);
      }
      measurements.push({ mode, width, height, papers: positions.length, p90,
        p99: percentile(coverage, 0.99), near: camera.near, distance: fit.distance,
        constraintLimited: fit.constraintLimited, reason: fit.reason });
    }
  }
});

await check("manual-owner-and-viewport-reducer-preserve-the-applied-view", () => {
  const runKey = "macro-static-camera";
  let camera = createGalaxyBirthCameraState(runKey, { phase: "complete", viewport: { width: 1920, height: 1080 } });
  const event = (change) => { camera = reduceGalaxyBirthCameraState(camera, { runKey, ...change }); };
  const consume = () => event({ type: "consume-fit", revision: camera.pendingFit.revision });
  event({ type: "mode", mode: "global" });
  assert.equal(camera.modeSelection, "explicit");
  consume();
  event({ type: "manual" });
  event({ type: "phase", phase: "complete" });
  assert.equal(camera.owner, "manual");
  assert.equal(camera.mode, "global");
  assert.equal(camera.pendingFit, null);
  event({ type: "viewport", width: 1200, height: 650, expanded: false });
  const staleRevision = camera.pendingFit.revision;
  event({ type: "viewport", width: 720, height: 900, expanded: false });
  assert.equal(camera.pendingFit.kind, "preserve-projection");
  assert.deepEqual(camera.pendingFit.fromViewport, { width: 1920, height: 1080 });
  const pending = camera;
  event({ type: "consume-fit", revision: staleRevision });
  assert.equal(camera, pending, "a superseded viewport request cannot consume the latest fit");
  consume();
  event({ type: "fit" });
  assert.equal(camera.owner, "auto");
  assert.equal(camera.mode, "global", "fit current does not silently enter the primary galaxy");
  const pose = { center: scaled(macro.bounds.center), distance: measurements.find((row) => row.mode === "global").distance,
    azimuth: Math.PI / 4, elevation: Math.PI / 3 };
  const resized = preserveGalaxyBirthCameraProjection(pose, { width: 1920, height: 1080 }, { width: 720, height: 900 }, 42);
  const restored = preserveGalaxyBirthCameraProjection(resized, { width: 720, height: 900 }, { width: 1920, height: 1080 }, 42);
  assert.deepEqual(resized.center, pose.center);
  assert.equal(resized.azimuth, pose.azimuth);
  assert.equal(resized.elevation, pose.elevation);
  close(restored.distance, pose.distance);
  assert.equal(reduceGalaxyBirthCameraState(camera, { type: "mode", runKey: "old-run", mode: "primary" }), camera);
});

let preparationYields = 0;
await check("full-formal-handoff-reuses-the-frozen-macro-context-and-preview-slots", async () => {
  let preparationClock = 0;
  const prepared = await prepareGalaxyBirthHandoff(registry, state, fixture.payload, {
    now: () => (preparationClock += 0.002), budgetMs: 4,
    yieldControl: async () => { preparationYields += 1; }, isCurrent: () => true,
  });
  assert.ok(prepared?.complete);
  assert.ok(preparationYields > 1);
  assert.equal(registry.renderPapers.length, fixture.size.papers);
  for (const [id, slot] of initialSlots) {
    assert.equal(registry.slots[initialIndices.get(id)], slot);
    assert.deepEqual(slot.position, initialPositionById.get(id));
  }
  assert.ok(registry.renderPapers.filter((paper) => !paper.previewMember)
    .every((paper) => paper.alpha === 0 && paper.densityAlpha === 0));
  const preparedPositions = registry.renderPapers.map((paper) => position(paper.position));
  assert.equal(finalizeGalaxyBirthHandoff(registry, state, prepared, 1200), true);
  assert.deepEqual(registry.renderPapers.map((paper) => paper.position), preparedPositions,
    "formal identity/style handoff never changes an existing or appended position");
  assert.equal(registry.diagnostics.handoffState, "transitioning");
  assert.equal(registry.diagnostics.appendedFormalPaperCount, fixture.size.papers - fixture.size.preview);
  assertCurrentMapping("artistic-galaxy");
  assert.equal(digest(fixture), fixtureDigest);
  assert.equal(digest(state), stateDigest);
});

await check("formal-population-roundtrip-keeps-all-identities-and-raw-payload", () => {
  const allIndices = new Map(registry.paperIndexById);
  const allSlots = registry.renderPapers.slice();
  const positions = registry.renderPapers.map((paper) => position(paper.position));
  for (const mode of ["semantic", "artistic-morphology", "artistic-galaxy"]) {
    assert.equal(setGalaxyBirthPresentationAdapter(registry, adapter(mode), 1400, true), true);
    assertCurrentMapping(mode);
    assert.deepEqual(registry.paperIndexById, allIndices);
    registry.renderPapers.forEach((paper, index) => assert.equal(paper, allSlots[index]));
  }
  assert.deepEqual(registry.renderPapers.map((paper) => paper.position), positions);
  assert.equal(digest(fixture), fixtureDigest);
  assert.equal(digest(state), stateDigest);
});

await check("source-boundaries-keep-static-gate-dev-only-and-production-unconfigured", () => {
  const parse = (path) => {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    return ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith("tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  };
  const descendants = (root, matches) => {
    const result = [];
    const visit = (node) => { if (matches(node)) result.push(node); ts.forEachChild(node, visit); };
    visit(root);
    return result;
  };
  const entry = parse("../src/main.tsx");
  const canvas = parse("../src/components/App17GalaxyCanvas.tsx");
  const review = parse("../src/components/GalaxyBirthArtReview.tsx");
  const app = parse("../src/App.tsx");
  const macroSource = parse("../src/lib/galaxyBirthMacroLayout.ts");
  const variable = (syntax, name) => descendants(syntax, ts.isVariableDeclaration)
    .find((node) => ts.isIdentifier(node.name) && node.name.text === name);
  const route = variable(entry, "birthDeepSpaceReview");
  assert.ok(route?.initializer && route.initializer.getText(entry).includes("import.meta.env.DEV"));
  const gate = variable(canvas, "birthStaticGate");
  assert.ok(gate?.initializer && gate.initializer.getText(canvas).includes("import.meta.env.DEV"));
  const hasIdentifier = (node, name) => descendants(node, ts.isIdentifier).some((identifier) => identifier.text === name);
  const adapterCall = descendants(canvas, ts.isCallExpression).find((node) =>
    ts.isIdentifier(node.expression) && node.expression.text === "setGalaxyBirthPresentationAdapter"
    && node.arguments.some((argument) => ts.isIdentifier(argument) && argument.text === "nextPresentation"));
  assert.ok(adapterCall, "Canvas updates the existing presentation adapter");
  let adapterSwitch = adapterCall.parent;
  while (adapterSwitch && !(ts.isIfStatement(adapterSwitch) && hasIdentifier(adapterSwitch.expression, "nextPresentation"))) {
    adapterSwitch = adapterSwitch.parent;
  }
  assert.ok(adapterSwitch, "locate the actual adapter-switch branch, not an unrelated reset");
  const densityResets = descendants(adapterSwitch.thenStatement, ts.isBinaryExpression).filter((node) =>
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left) && node.left.text === "birthDensity"
    && ts.isCallExpression(node.right) && ts.isIdentifier(node.right.expression)
    && node.right.expression.text === "createGalaxyBirthDensityState");
  assert.equal(densityResets.length, 1, "a static layout switch initializes density for the new geometry");
  for (const reset of densityResets) {
    let guarded = false;
    let child = reset;
    for (let parent = reset.parent; parent && parent !== adapterSwitch; child = parent, parent = parent.parent) {
      if (ts.isIfStatement(parent) && ts.isIdentifier(parent.expression) && parent.expression.text === "birthStaticGate"
        && parent.thenStatement === child) guarded = true;
    }
    assert.ok(guarded, "legacy dynamic layout switches must preserve their existing density and fade state");
  }
  const cameraRequest = variable(canvas, "applyBirthCameraRequest");
  assert.ok(cameraRequest?.initializer && ts.isArrowFunction(cameraRequest.initializer));
  const retryGuard = descendants(cameraRequest.initializer.body, ts.isIfStatement).find((node) =>
    hasIdentifier(node.expression, "birthLastPendingAttempt") && hasIdentifier(node.expression, "birthPlaybackClock"));
  assert.ok(retryGuard && ts.isReturnStatement(retryGuard.thenStatement), "camera retry has a bounded early-return guard");
  const retryBlocked = new Function("immediate", "birthStaticGate", "birthPlaybackClock", "birthLastPendingAttempt",
    `return (${retryGuard.expression.getText(canvas)});`);
  assert.equal(retryBlocked(false, false, { nowMs: 25 }, 0), true, "dynamic playback retains its 100 ms retry budget");
  assert.equal(retryBlocked(false, false, { nowMs: 100 }, 0), false);
  assert.equal(retryBlocked(true, false, { nowMs: 25 }, 0), false);
  assert.equal(retryBlocked(false, true, { nowMs: 0 }, 0), false,
    "static fit must not remain blocked when the playback clock is frozen");
  const frameFitGuard = descendants(canvas, ts.isIfStatement).find((node) =>
    hasIdentifier(node.expression, "birthTick") && hasIdentifier(node.expression, "birthStaticGate")
    && ts.isExpressionStatement(node.thenStatement) && ts.isCallExpression(node.thenStatement.expression)
    && ts.isIdentifier(node.thenStatement.expression.expression)
    && node.thenStatement.expression.expression.text === "applyBirthCameraRequest");
  assert.ok(frameFitGuard, "the frame must dispatch static camera requests even with zero delta");
  const dispatchFit = new Function("birthTick", "reduceMotion", "birthStaticGate",
    `return (${frameFitGuard.expression.getText(canvas)});`);
  assert.equal(dispatchFit({ deltaMs: 0 }, false, true), true);
  assert.equal(dispatchFit({ deltaMs: 0 }, false, false), false, "legacy zero-delta behavior remains unchanged");
  const appStrings = descendants(app, ts.isStringLiteral).map((node) => node.text);
  assert.equal(appStrings.includes("artistic-galaxy"), false);
  assert.equal(appStrings.includes("macro-crisp"), false);
  assert.equal(appStrings.some((text) => text.includes("galaxyBirthMacroLayout")), false);
  assert.equal(descendants(app, ts.isJsxAttribute).some((node) => node.name.getText(app) === "birthReviewArtDirection"), false);
  const environmentMotion = descendants(canvas, ts.isFunctionDeclaration).find((node) => node.name?.text === "getEnvironmentMotion");
  assert.ok(environmentMotion);
  assert.match(environmentMotion.getText(canvas), /if\s*\(birthStaticGate\)\s*return\s*["']none["']/);
  const staticClock = descendants(canvas, ts.isBinaryExpression).some((node) =>
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left)
    && node.left.text === "ambientTimeSeconds" && ts.isConditionalExpression(node.right)
    && node.right.condition.getText(canvas) === "birthStaticGate"
    && node.right.whenTrue.getText(canvas) === "0");
  assert.ok(staticClock, "static environment has no accumulating motion time");
  const called = (syntax) => descendants(syntax, ts.isCallExpression).map((node) => node.expression.getText(syntax));
  assert.equal(called(canvas).includes("evaluateGalaxyBirthMorphologyRotation"), false,
    "macro Gate A does not start morphology self-rotation");
  for (const call of called(macroSource)) assert.ok(!["Date.now", "performance.now", "setInterval", "requestAnimationFrame"].includes(call),
    "frozen macro mapping has no time or animation-loop input");
  const reviewText = review.getText();
  assert.match(reviewText, /staticGate\s*\?\s*["']hydrate-latest["']/);
  assert.match(reviewText, /!staticGate\s*&&\s*<>\s*<button/,
    "replay, pause and skip controls remain outside the static gate");
});

console.log(JSON.stringify({
  status: "PASS", scope: "macro Gate A CPU integration, no GPU or native acceptance", checks,
  size: fixture.size, sourceFingerprint, layoutFingerprint: macro.layoutFingerprint,
  identityReplacementCount: registry.diagnostics.identityReplacementCount,
  preparationYields, actualThreeProjection: measurements,
  rawFixtureUnchanged: digest(fixture) === fixtureDigest,
  staticVisualAcceptance: "UNVERIFIED", motionGate: "NOT STARTED", performance: "UNVERIFIED",
}, null, 2));
