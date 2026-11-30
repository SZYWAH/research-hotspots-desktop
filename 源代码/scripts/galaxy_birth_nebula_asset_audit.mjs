import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { createGalaxyBirthNebulaLayer } from "../src/visuals/galaxyBirthNebula/createGalaxyBirthNebulaLayer.ts";
import { createNebulaCloudDescriptors, sampleNebulaBirthPosition } from "../src/visuals/galaxyBirthNebula/nebulaDensityField.ts";

const root = new URL("../src/visuals/galaxyBirthNebula/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("assets/asset-manifest.json", root), "utf8"));
assert.equal(manifest.schema, "sidera-galaxy-birth-nebula-assets-v1");
assert.equal(manifest.status, "BLENDER_CPU_EMISSION_BAKED");
assert.equal(manifest.device, "CPU");
assert.equal(manifest.threads, 2);
assert.equal(manifest.assets.length, 2);
const assetMetrics = [];
for (const asset of manifest.assets) {
  const data = await readFile(new URL(`assets/${asset.file}`, root));
  assert.equal(createHash("sha256").update(data).digest("hex"), asset.sha256);
  assert.equal(data.readUInt32BE(16), 2048);
  assert.equal(data.readUInt32BE(20), 2048);
  assert.equal(data[25], 6, "RGBA PNG");
  assetMetrics.push({ file: asset.file, bytes: data.length, sha256: asset.sha256 });
}
const source = await readFile(new URL("createGalaxyBirthNebulaLayer.ts", root), "utf8");
// WebGL2/GLSL ES reserves these names even where desktop-looking GLSL accepts them.
// This targeted guard supplements (not replaces) an actual browser compile test.
const shaderSources = [...source.matchAll(/const (?:VERTEX|FRAGMENT) = `([\s\S]*?)`;/g)].map((match) => match[1]);
assert.equal(shaderSources.length, 2);
for (const shader of shaderSources) {
  const withoutComments = shader.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const forbiddenIdentifiers = /\b(?:float|int|bool|vec[234]|mat[234])\s+(patch|sample|filter|input|output|common|partition|active|asm|class|union|enum|typedef|template|this|resource|packed|namespace|using|row_major)\b/;
  assert.equal(forbiddenIdentifiers.test(withoutComments), false, "reserved GLSL variable identifier");
}
assert.equal((source.match(/new THREE\.InstancedMesh\(/g) ?? []).length, 1);
assert.equal((source.match(/new THREE\.PlaneGeometry\(/g) ?? []).length, 1);
assert.equal((source.match(/new THREE\.ShaderMaterial\(/g) ?? []).length, 1);
for (const forbidden of ["new THREE.WebGLRenderer", "requestAnimationFrame(", "setInterval(", "Paper03", "Solar05"]) {
  assert.equal(source.includes(forbidden), false, forbidden);
}
assert.equal(createNebulaCloudDescriptors().length, 24);
const cloudAngles = createNebulaCloudDescriptors().map((cloud) => cloud.rotation[2]);
assert(Math.max(...cloudAngles) - Math.min(...cloudAngles) > Math.PI, "cloud branches must not form parallel strips");
assert(source.includes("#include <colorspace_fragment>"), "linear colors need output color-space conversion");
const points = Array.from({ length: 6401 }, (_, id) => sampleNebulaBirthPosition(`paper-${id}`));
assert.deepEqual(sampleNebulaBirthPosition("paper-42"), sampleNebulaBirthPosition("paper-42"));
assert(points.every((point) => point.every((value) => Number.isFinite(value) && Math.abs(value) < 1.5)));
const radii = points.map((point) => Math.hypot(...point)).sort((a, b) => a - b);
assert(radii[5000] / radii[500] > 1.6, "continuous filaments are not a sphere shell");

let created = 0;
let released = 0;
function fakeTexture() {
  created += 1;
  const texture = new THREE.Texture({ width: 2048, height: 2048 });
  texture.addEventListener("dispose", () => { released += 1; });
  return texture;
}
const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.001, 100);
camera.position.z = 4;
camera.updateMatrixWorld();
let loads = 0;
const owner = createGalaxyBirthNebulaLayer({ loadTexture: async () => { loads += 1; return fakeTexture(); } });
assert.equal(loads, 0, "creation must not load any texture");
const first = owner.load();
assert.equal(first, owner.load(), "concurrent callers share one pending generation");
assert(await first);
assert.equal(loads, 2);
assert(await owner.load());
assert.equal(loads, 2);
owner.update({ timeSeconds: 7, camera, condensation: 0.5 });
assert.equal(owner.object.count, 24);
assert.equal(owner.object.material.blending, THREE.NormalBlending);
assert.equal(owner.object.material.depthWrite, false);
assert.equal(owner.diagnostics().textureBytesEstimate, 44739244);
assert.equal(owner.object.instanceMatrix.array.every(Number.isFinite), true);
owner.dispose(); owner.dispose();
assert.equal(owner.diagnostics().released, true);
assert.equal(owner.diagnostics().textureCount, 0);
assert.equal(await owner.load(), false);
assert.equal(released, 2);

let resolveLate;
const lateGate = new Promise((resolve) => { resolveLate = resolve; });
const late = createGalaxyBirthNebulaLayer({ loadTexture: async () => { await lateGate; return fakeTexture(); } });
const lateLoading = late.load();
late.dispose(); resolveLate();
assert.equal(await lateLoading, false);
assert.equal(released, 4, "textures completing after disposal are released");

let failSecond = true;
let attempt = 0;
const retry = createGalaxyBirthNebulaLayer({ loadTexture: async () => {
  attempt += 1;
  if (attempt % 2 === 0 && failSecond) throw new Error("injected decode failure");
  return fakeTexture();
} });
assert.equal(await retry.load(), false);
assert.equal(retry.diagnostics().status, "fallback");
assert.equal(retry.object.visible, false);
failSecond = false;
assert.equal(await retry.load(), true, "explicit retry creates a fresh generation");
retry.fail("injected shader failure");
assert.equal(retry.diagnostics().status, "fallback");
assert.equal(retry.object.visible, false);
assert(await retry.load());
retry.dispose();
assert.equal(created, released, "all loaded textures released exactly once");
console.log(JSON.stringify({
  status: "PASS", assetMetrics, ordinaryPointsChecked: points.length,
  cloudInstances: 24, sharedGeometry: 1, sharedMaterial: 1, sharedTextures: 2,
  textureBytesWithMipmaps: 44739244,
  lifecycleCases: ["lazy-load", "concurrent", "repeated-ready", "late-completion", "decode-failure", "explicit-retry", "shader-fallback", "idempotent-release"],
  createdTextures: created, releasedTextures: released,
  gpuVisualAcceptance: "UNVERIFIED",
}, null, 2));
