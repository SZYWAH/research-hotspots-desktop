import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import * as THREE from "three";

// Production asset owners + production Agent adapter, with deferred loaders,
// CPU-only Three projection and mock visual/renderer. No GPU/assets/model calls.
const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
function compile(source, modules = {}, values = {}) {
  const module = { exports: {} };
  const context = vm.createContext({ module, exports: module.exports, ...values,
    require: (name) => { assert.ok(name in modules, `unexpected dependency: ${name}`); return modules[name]; } });
  vm.runInContext(ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } }).outputText, context);
  return module.exports;
}
const directory = "src/visuals/galaxyDetails/";
const paperSource = await read(`${directory}createPaper03AssetController.ts`);
const solarSource = await read(`${directory}createSolar05AssetController.ts`);
const nearSource = await read(`${directory}createAgentCloseupStarController.ts`);
const ownership = compile(await read("src/lib/galaxyDetailedAssetOwnership.ts"));
const mode = compile(await read(`${directory}galaxyDetailedAssets.ts`));
const nativeSource = await read("src/components/App17GalaxyCanvas.tsx");
const immersiveSource = await read("src/components/AgentImmersiveStarfieldCanvas.tsx");
const theorySource = await read("src/components/AgentTheoryBackgroundCanvas.tsx");
const appSource = await read("src/App.tsx");
const settle = async () => { for (let n = 0; n < 6; n++) await Promise.resolve(); };
function deferred() {
  let resolve; let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function harness() {
  let now = 1000;
  const pendingPaper = deferred(); const pendingSolar = deferred();
  const log = { paperLoads: 0, solarLoads: 0, nativeCreated: 0, nativeReleased: 0,
    paperAssetReleased: 0, solarAssetReleased: 0, configured: [], nativeFrames: [], bloom: [],
    authoredFrames: [], authoredDisposed: 0, compiled: 0 };
  const paperVisual = () => {
    const object = new THREE.Group(); object.visible = false;
    let opacity = 0;
    return { object,
      configure: (config) => log.configured.push({ ...config }),
      setVisual: (frame) => { opacity = frame.inspectionBlend; object.visible = opacity > 0; log.authoredFrames.push(frame); },
      getVisualState: () => ({ ownerOpacity: opacity, drawCalls: 2, bloomDrawCalls: 0 }),
      dispose: () => { log.authoredDisposed++; },
    };
  };
  const solarVisual = () => {
    const object = new THREE.Group();
    return { object, setOpacity() {}, setFocusAttenuation() {}, setAnimation() {},
      updateProjection() { return true; }, getBloomOpacity() { return 1; },
      getVisualState() { return { drawCalls: 3, bloomDrawCalls: 2 }; },
      dispose() { log.authoredDisposed++; },
    };
  };
  const common = { three: THREE, "../../lib/galaxyDetailedAssetOwnership": ownership };
  const owners = {
    ...compile(paperSource, { ...common, "./paper03/createPaper03InspectionVisual": {
      createPaper03InspectionVisual: paperVisual,
    }, "./paper03/paperStarAssets": {
      loadPaper03Assets: () => { log.paperLoads++; return pendingPaper.promise; },
      disposePaper03Assets: () => { log.paperAssetReleased++; },
    } }, { performance: { now: () => now } }),
    ...compile(solarSource, { ...common,
      "./solar05/createSolar04SystemStar": { createSolar04SystemStar: solarVisual },
      "./solar05/solar04Parameters": { DEFAULT_SOLAR04_PARAMETERS: {} },
      "./solar05/solar04Assets": {
        loadSolar04Assets: () => { log.solarLoads++; return pendingSolar.promise; },
        disposeSolar04Assets: () => { log.solarAssetReleased++; },
      }, "./solar05/createSolar04BloomPipeline": {
        createSolar04BloomPipeline: () => ({ setSize: (...args) => log.bloom.push(args),
          renderOverlay: () => log.bloom.push("render"), dispose() {} }),
      },
    }, { performance: { now: () => now } }),
  };
  const api = compile(nearSource, { three: THREE, "./galaxyDetailedAssets": mode,
    "./createPaper03AssetController": owners, "./createSolar05AssetController": owners });
  const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(60, 1920 / 1080, 0.1, 100);
  camera.position.set(0, 0, 25); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const renderer = { info: { memory: { geometries: 0, textures: 0 } }, debug: { onShaderError: null },
    async compileAsync() { log.compiled++; } };
  let nativeProjectedDiameter = 0;
  const factories = {
    hotspot(metadata) {
      log.nativeCreated++; const object = new THREE.Group();
      return { object, setOpacity() {}, setFocusAttenuation() {}, setAnimation() {},
        updateProjection(cam, width, height) {
          const position = object.getWorldPosition(new THREE.Vector3()).applyMatrix4(cam.matrixWorldInverse);
          const scale = object.getWorldScale(new THREE.Vector3());
          nativeProjectedDiameter = 0.76 * scale.x * height
            / (2 * -position.z * Math.tan(THREE.MathUtils.degToRad(cam.getEffectiveFOV()) / 2));
          assert.equal(metadata.id, "hotspot-a"); return true;
        }, dispose() { log.nativeReleased++; } };
    },
    paper() { log.nativeCreated++; return { object: new THREE.Group(), configure() {},
      setVisual(frame) { log.nativeFrames.push(frame); }, dispose() { log.nativeReleased++; } }; },
  };
  const controller = api.createAgentCloseupStarController(renderer, scene, camera, factories);
  scene.add(controller.object);
  const entity = { kind: "paper", entityId: "paper-a", hotspotId: "hotspot-a", membership: "sampled",
    sourceSnapshotId: "snapshot-a", color: "#eaf1ff", semanticPosition: [99, 88, 77] };
  const frame = { entity, sourceSnapshotId: "snapshot-a", worldPosition: new THREE.Vector3(3, 2, 0),
    diameterCssPx: 180, blend: 1, nowMs: now, timeSeconds: 10, motionStrength: 1,
    width: 1920, height: 1080, pixelRatio: 1.25 };
  const update = (changes = {}) => { now += 400; return controller.update({ ...frame, nowMs: now, ...changes }); };
  return { controller, camera, scene, log, frame, update, pendingPaper, pendingSolar,
    advance: (ms) => { now += ms; }, projected: () => nativeProjectedDiameter };
}
let checks = 0;
async function check(label, run) { await run(); checks++; console.log(`PASS ${label}`); }

await check("idle/far stars never request assets or allocate native stars", () => {
  const h = harness(); h.controller.clear(1000);
  h.update({ diameterCssPx: 8.8 }); h.update({ blend: 0 });
  assert.equal(h.log.paperLoads + h.log.solarLoads + h.log.nativeCreated, 0);
  assert.equal(h.controller.object.visible, false); h.controller.dispose();
});
await check("missing/foreign/invalid or behind-camera targets do not invent near stars", () => {
  for (const changes of [{ entity: { ...harness().frame.entity, membership: "missing" } },
    { sourceSnapshotId: "other" }, { entity: { ...harness().frame.entity, sourceSnapshotId: undefined } },
    { worldPosition: new THREE.Vector3(NaN, 0, 0) }, { worldPosition: new THREE.Vector3(0, 0, 30) },
    { width: 0 }, { diameterCssPx: Infinity }]) {
    const h = harness(); assert.equal(h.update(changes).ownerOpacity, 0);
    assert.equal(h.log.paperLoads + h.log.solarLoads + h.log.nativeCreated, 0); h.controller.dispose();
  }
});
await check("selected hotspot has exact physical projection, unchanged data and one lazy Solar owner", async () => {
  const h = harness(); const original = JSON.stringify(h.frame.entity);
  const entity = { ...h.frame.entity, kind: "hotspot", entityId: "hotspot-a" };
  const changes = { entity, hotspot: { id: "hotspot-a", field: "Astrophysics", color: "#b9deff", paperCount: 131 } };
  const initial = h.update(changes); assert.equal(initial.ownerOpacity, 1); assert.equal(initial.kind, "hotspot");
  assert.ok(Math.abs(h.projected() - 180) < 0.0001);
  assert.equal(h.log.solarLoads, 1); assert.equal(h.log.paperLoads, 0);
  h.pendingSolar.resolve({}); await settle();
  assert.equal(h.update(changes).assetStatus, "ready"); h.controller.renderAfterHost();
  assert.ok(h.log.bloom.includes("render")); assert.equal(JSON.stringify(h.frame.entity), original);
  for (const [width, height, dpr] of [[1280, 720, 1], [1920, 1080, 1.25], [2560, 1440, 1.25]]) {
    h.camera.aspect = width / height; h.camera.updateProjectionMatrix();
    h.update({ ...changes, width, height, pixelRatio: dpr });
    assert.ok(Math.abs(h.projected() - 180) < 0.0001);
  }
  assert.equal(h.log.solarLoads, 1); h.controller.dispose();
});
await check("paper reuses Paper03, preserves canonical identity and bounded fallback handoff", async () => {
  const h = harness(); h.update(); assert.equal(h.log.nativeFrames.at(-1).inspectionBlend, 1);
  h.pendingPaper.resolve({}); await settle(); h.advance(400); h.update();
  assert.equal(h.log.configured.at(-1).paperId, "paper-a");
  assert.equal(h.log.configured.at(-1).canonicalId, "paper-a");
  assert.equal(h.log.authoredFrames.at(-1).targetId, "paper-a");
  assert.equal(h.log.authoredFrames.at(-1).inspectionBlend + h.log.nativeFrames.at(-1).inspectionBlend, 1);
  assert.equal(h.log.paperLoads, 1); assert.equal(h.log.solarLoads, 0);
  const before = JSON.stringify(h.frame.entity);
  h.update({ pixelRatio: 1 }); const a = h.log.authoredFrames.at(-1).worldDiameter;
  h.update({ pixelRatio: 1.25 }); assert.equal(h.log.authoredFrames.at(-1).worldDiameter, a);
  assert.equal(JSON.stringify(h.frame.entity), before); h.controller.dispose();
});
await check("A-B-A, kind switching and load completion use the current owner, not old frames", async () => {
  const h = harness(); h.update();
  h.update({ entity: { ...h.frame.entity, entityId: "paper-b" } }); h.update();
  h.pendingPaper.resolve({}); await settle(); h.advance(400); h.update();
  assert.deepEqual(h.log.configured.map((item) => item.paperId), ["paper-a"]);
  assert.equal(h.log.paperLoads, 1);
  h.update({ entity: { ...h.frame.entity, kind: "hotspot", entityId: "hotspot-a" } });
  assert.equal(h.log.nativeCreated - h.log.nativeReleased, 1);
  h.update(); assert.equal(h.log.nativeCreated - h.log.nativeReleased, 1);
  assert.equal(h.controller.getState().kind, "paper"); h.controller.dispose();
  assert.equal(h.log.nativeCreated, h.log.nativeReleased);
});
await check("asset failures keep the scientific native fallback and explicit diagnostics", async () => {
  for (const kind of ["paper", "hotspot"]) {
    const h = harness(); const changes = kind === "hotspot"
      ? { entity: { ...h.frame.entity, kind, entityId: "hotspot-a" } } : {};
    h.update(changes); (kind === "paper" ? h.pendingPaper : h.pendingSolar).reject(new Error("fixture failure"));
    await settle(); const result = h.update(changes);
    assert.equal(result.assetStatus, "fallback"); assert.equal(result.ownerOpacity, 1);
    assert.match(result.fallbackReason, /fixture failure/); h.controller.dispose();
  }
});
await check("clear/release restores points; late loads and repeat disposal cannot revive stars", async () => {
  for (const kind of ["paper", "hotspot"]) for (const dispose of [false, true]) {
    const h = harness(); h.update();
    if (kind === "hotspot") h.update({ entity: { ...h.frame.entity, kind, entityId: "hotspot-a" } });
    if (dispose) { h.controller.dispose(); h.controller.dispose(); }
    else h.controller.clear(2000);
    h.pendingPaper.resolve({}); h.pendingSolar.resolve({}); await settle();
    assert.equal(h.controller.getState().ownerOpacity, 0); assert.equal(h.controller.object.visible, false);
    assert.equal(h.log.configured.length, 0);
    if (dispose) assert.equal(h.log.paperAssetReleased, 1);
    if (dispose && kind === "hotspot") assert.ok(h.log.solarAssetReleased >= 1);
    h.controller.dispose(); assert.equal(h.log.nativeCreated, h.log.nativeReleased);
  }
});
await check("reduced motion uses frozen visual time without new RAF/renderer/Canvas", () => {
  const h = harness(); h.update({ timeSeconds: 42, motionStrength: 0 }); h.update({ timeSeconds: 42, motionStrength: 0 });
  assert.equal(h.log.nativeFrames.at(-1).timeSeconds, 42); assert.equal(h.log.nativeFrames.at(-1).motionStrength, 0);
  assert.doesNotMatch(nearSource, /requestAnimationFrame|setInterval|setTimeout|new\s+THREE\.WebGLRenderer|createElement/);
  h.controller.dispose();
});

const ast = (name, source) => ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function find(file, predicate) {
  let found; const visit = (node) => { if (!found && predicate(node)) found = node; ts.forEachChild(node, visit); };
  visit(file); assert.ok(found, "production integration must exist"); return found;
}
const immersiveAst = ast("immersive.tsx", immersiveSource);
const integration = find(immersiveAst, (node) => ts.isIfStatement(node)
  && node.expression.getText(immersiveAst).includes("presentation.scene.sourceSnapshotId === payload.sourceSnapshotId")
  && node.thenStatement.getText(immersiveAst).includes("nearStar.update")).getText(immersiveAst);
await check("production immersive focus hands off only the primary and fences signal/old snapshots", () => {
  const h = harness(); const uniforms = () => ({ uniforms: { uCloseupOwnerOpacity: { value: 0 } } });
  const coreMaterial = uniforms(); const coronaMaterial = uniforms(); const host = { clientWidth: 1920, clientHeight: 1080, dataset: {} };
  const context = vm.createContext({ THREE, camera: h.camera, nearStar: h.controller, coreMaterial, coronaMaterial, host,
    explicit: true, mode: "full-focus", activeFocusTargetIndex: 2, payload: { sourceSnapshotId: "snapshot-a", hotspots: [] },
    presentation: { scene: { primary: h.frame.entity, sourceSnapshotId: "snapshot-a" }, composition: { targetDiameterPx: 180 } },
    sample: { materialBlend: 1 }, focusDesiredTarget: h.frame.worldPosition, nowMs: 1000,
    elapsedRef: { current: 10 }, reducedMotion: false, motionScaleRef: { current: 1 }, renderer: { getPixelRatio: () => 1.25 },
    resetNearStar() { h.controller.clear(1000); coreMaterial.uniforms.uCloseupOwnerOpacity.value = 0;
      coronaMaterial.uniforms.uCloseupOwnerOpacity.value = 0; } });
  vm.runInContext(`globalThis.run = () => { ${integration} };`, context); context.run();
  assert.equal(coreMaterial.uniforms.uCloseupOwnerOpacity.value, 1);
  assert.equal(coronaMaterial.uniforms.uCloseupOwnerOpacity.value, 1);
  assert.equal(host.dataset.focusNearOwner, "paper-a");
  for (const changes of [{ mode: "signal" }, { explicit: false }, { activeFocusTargetIndex: -1 },
    { presentation: { scene: { ...context.presentation.scene, sourceSnapshotId: "other" } } }]) {
    Object.assign(context, changes); context.run(); assert.equal(coreMaterial.uniforms.uCloseupOwnerOpacity.value, 0);
  }
  h.controller.dispose();
});
await check("actual host render draws the near halo afterward and reports startup ready once", () => {
  const expression = find(immersiveAst, (node) => ts.isVariableDeclaration(node)
    && node.name.getText(immersiveAst) === "renderSceneAndReportReady").initializer.getText(immersiveAst);
  const calls = [];
  const context = vm.createContext({ updateFocus: () => calls.push("focus"), updateRenderState: () => calls.push("state"),
    renderer: { render: () => calls.push("main") }, nearStar: { renderAfterHost: () => calls.push("near-halo") },
    scene: {}, camera: {}, readyReported: false, onReadyRef: { current: () => calls.push("ready") } });
  vm.runInContext(ts.transpileModule(`globalThis.run = ${expression};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
  context.run(1000); context.run(1001);
  assert.deepEqual(calls, ["focus", "state", "main", "near-halo", "ready", "focus", "state", "main", "near-halo"]);
});
await check("scientific/theory default mode and native fallback factories are shared, not copied", () => {
  assert.equal(mode.GALAXY_SHARED_CLOSEUP_ASSET_MODE, "blender-r0");
  for (const source of [appSource, theorySource]) assert.match(source, /GALAXY_SHARED_CLOSEUP_ASSET_MODE/);
  assert.match(immersiveSource, /hotspot: createSystemStar/);
  assert.match(immersiveSource, /paper: \(\) => createPaperInspectionVisual\("analysis"\)/);
  assert.match(nativeSource, /export function createSystemStar/);
  assert.match(nativeSource, /export function createPaperInspectionVisual/);
  assert.match(immersiveSource, /pointOwnership = 1\.0 - step\(2\.5, aFocusRole\) \* uCloseupOwnerOpacity/);
  assert.match(immersiveSource, /activeWeight \* pointOwnership/);
});
console.log(`Agent shared closeup audit: ${checks}/${checks} PASS (mock asset loaders, no GPU)`);
