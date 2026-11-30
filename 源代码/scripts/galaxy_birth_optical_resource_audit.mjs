import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { createGalaxyBirthOpticalLayer } from "../src/visuals/galaxyBirthNebula/createGalaxyBirthOpticalLayer.ts";
import { createGalaxyBirthNebulaLayer } from "../src/visuals/galaxyBirthNebula/createGalaxyBirthNebulaLayer.ts";

const root = new URL("../src/visuals/galaxyBirthNebula/", import.meta.url);
const source = await readFile(new URL("createGalaxyBirthOpticalLayer.ts", root), "utf8");
for (const forbidden of ["new THREE.WebGLRenderer", "new THREE.PerspectiveCamera", "requestAnimationFrame(",
  "setInterval(", "TextureLoader", "Date.now(", "performance.now("]) {
  assert.equal(source.includes(forbidden), false, forbidden);
}
assert.equal((source.match(/new THREE\.InstancedMesh\(/g) ?? []).length, 1);
assert.equal((source.match(/new THREE\.PlaneGeometry\(/g) ?? []).length, 1);
assert.equal((source.match(/new THREE\.ShaderMaterial\(/g) ?? []).length, 1);
assert(source.includes("#include <colorspace_fragment>"));
const shaderSources = [...source.matchAll(/const (?:VERTEX|FRAGMENT) = `([\s\S]*?)`;/g)].map((match) => match[1]);
for (const shader of shaderSources) {
  assert.equal(/\b(?:float|int|bool|vec[234]|mat[234])\s+(patch|sample|filter|input|output|common|partition|active|asm|class|union|enum|typedef|template|this|resource|packed|namespace|using|row_major)\b/.test(shader), false);
}

const fixture = (id, morphology = "spiral") => ({
  hotspotId: `hotspot-${id}`, morphology, isPrimary: id === 0,
  center: { x: id * 3 + 2, y: -3, z: 1 }, radius: 0.9,
  paperCount: 150 + id,
  basisX: { x: 1, y: 0, z: 0 }, basisY: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 },
  axisRatio: morphology === "elliptical" ? 0.7 : 1,
  armCount: 2, armPitch: 3.1, armPhase: 0.6,
  barStrength: morphology === "barred" ? 0.42 : 0,
  coreRadiusFraction: 0.1, discThicknessFraction: 0.025,
});
const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.0001, 100);
camera.position.set(0, 0, 4);
camera.updateMatrixWorld();
const optical = createGalaxyBirthOpticalLayer();
assert.equal(optical.object.count, 0);
assert.equal(optical.object.visible, false);
const catalog = Array.from({ length: 200 }, (_, id) => fixture(id, ["spiral", "barred", "elliptical", "sparse"][id % 4]));
optical.setCatalog(catalog);
assert.equal(optical.object.count, 160);
optical.update({ camera, intensity: 0.7, primaryHotspotId: "hotspot-0" });
assert.equal(optical.object.material.blending, THREE.NormalBlending);
assert.equal(optical.object.material.depthWrite, false);
assert.equal(optical.diagnostics().textureCount, 0);
assert.equal(optical.diagnostics().bloomDrawCalls, 0);
assert.equal(optical.diagnostics().staticTime, 0);
assert.equal(optical.object.instanceMatrix.array.every(Number.isFinite), true);
const shown = [...optical.object.geometry.getAttribute("opticalVisibility").array].slice(0, optical.object.count);
assert.equal(shown.filter((value) => value === 1).length, 1);
assert(shown.filter((value) => Math.abs(value - 0.2) < 0.00001).length === 159);
const matrices = optical.object.instanceMatrix.array.slice();
optical.update({ camera, intensity: 0.7, primaryHotspotId: "hotspot-0" });
assert.deepEqual(optical.object.instanceMatrix.array, matrices, "Gate A cannot advance animation");
const input = fixture(0);
optical.setCatalog([input]);
input.center.x = 100000;
optical.update({ camera });
const matrix = new THREE.Matrix4();
optical.object.getMatrixAt(0, matrix);
assert(Math.abs(matrix.elements[12] - 2 * 0.0047) < 0.000001, "raw center scaled once and copied");
assert(Math.abs(matrix.elements[0] - 0.9 * 0.0047) < 0.000001, "radius scaled once");
const hits = [];
optical.object.raycast(new THREE.Raycaster(), hits);
assert.equal(hits.length, 0);
let releasedGeometry = 0;
let releasedMaterial = 0;
optical.object.geometry.addEventListener("dispose", () => { releasedGeometry += 1; });
optical.object.material.addEventListener("dispose", () => { releasedMaterial += 1; });
optical.dispose(); optical.dispose();
assert.equal(releasedGeometry, 1);
assert.equal(releasedMaterial, 1);
assert.equal(optical.diagnostics().released, true);
optical.setCatalog(catalog); optical.update({ camera });
assert.equal(optical.object.count, 0);

const legacy = createGalaxyBirthNebulaLayer();
assert.equal(legacy.object.count, 24, "default legacy instance budget unchanged");
legacy.setLocalCatalog(catalog);
assert.equal(legacy.object.count, 24, "local catalog cannot mutate legacy mode");
legacy.dispose();
const local = createGalaxyBirthNebulaLayer({ direction: "local-filaments" });
assert.equal(local.object.count, 0, "no local real catalog means no central clouds");
local.setLocalCatalog(catalog);
assert.equal(local.object.count, 12);
local.update({ camera, timeSeconds: 0, condensation: 1, intensity: 0.07 });
const localMatrices = local.object.instanceMatrix.array.slice();
local.update({ camera, timeSeconds: 99, condensation: 1, intensity: 0.07 });
assert.deepEqual(local.object.instanceMatrix.array, localMatrices, "local accents are static even when supplied live time");
assert.equal(local.diagnostics().textureCount, 0, "no load was requested");
local.dispose(); local.dispose();
console.log(JSON.stringify({ status: "PASS", gate: "A-static-resource-contract", opticalInstances: 160,
  geometryCount: 1, materialCount: 1, textureCount: 0, bloomDrawCalls: 0,
  localCloudMax: 12, legacyDefaultClouds: 24, rawCoordinateScale: 0.0047,
  gpuCompile: "UNVERIFIED", visualAcceptance: "UNVERIFIED" }, null, 2));
