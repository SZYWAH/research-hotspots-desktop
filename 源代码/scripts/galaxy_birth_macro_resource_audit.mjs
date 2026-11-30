import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import {
  createGalaxyBirthMacroArmLayer,
  GALAXY_BIRTH_MACRO_ARM_MAX_HALF_WIDTH,
} from "../src/visuals/galaxyBirthNebula/createGalaxyBirthMacroArmLayer.ts";
import { createGalaxyBirthOpticalLayer } from "../src/visuals/galaxyBirthNebula/createGalaxyBirthOpticalLayer.ts";

const source = await readFile(new URL("../src/visuals/galaxyBirthNebula/createGalaxyBirthMacroArmLayer.ts", import.meta.url), "utf8");
for (const forbidden of ["new THREE.WebGLRenderer", "new THREE.PerspectiveCamera", "new THREE.PlaneGeometry",
  "requestAnimationFrame(", "setInterval(", "TextureLoader", "new THREE.Texture", "Date.now(", "performance.now("]) {
  assert.equal(source.includes(forbidden), false, forbidden);
}
assert.equal((source.match(/new THREE\.InstancedMesh\(/g) ?? []).length, 1);
assert.equal((source.match(/new THREE\.BufferGeometry\(/g) ?? []).length, 1);
assert.equal((source.match(/new THREE\.ShaderMaterial\(/g) ?? []).length, 1);
assert(source.includes("#include <colorspace_fragment>"));
const shaderSources = [...source.matchAll(/const (?:VERTEX|FRAGMENT) = `([\s\S]*?)`;/g)].map((match) => match[1]);
for (const shader of shaderSources) {
  assert.equal(/\b(?:float|int|bool|vec[234]|mat[234])\s+(patch|sample|filter|input|output|common|partition|active|asm|class|union|enum|typedef|template|this|resource|packed|namespace|using|row_major)\b/.test(shader), false);
}

const macro = createGalaxyBirthMacroArmLayer();
const geometry = macro.object.geometry;
const material = macro.object.material;
const layout = { scale: 1200, armCount: 4, innerRadius: 0.18, outerRadius: 1, spiralCoefficient: 1.35 };
assert.equal(macro.object.visible, false);
assert.equal(macro.object.count, 0);
macro.setLayout(layout);
assert.equal(macro.object.count, 4, "the macro field owns exactly four instances");
assert.equal(macro.object.visible, true);
assert.equal(macro.diagnostics().drawCalls, 1);
assert.equal(macro.diagnostics().staticTime, 0);
assert.equal(macro.diagnostics().textureCount, 0);
assert.equal(macro.diagnostics().bloomDrawCalls, 0);
assert.equal(macro.object.layers.mask, 1, "only default layer zero, never bloom");
assert.equal(material.blending, THREE.NormalBlending);
assert.equal(material.depthWrite, false);
assert.equal(material.transparent, true);
assert.equal(material.toneMapped, false);
assert.equal(material.uniforms.uIntensity.value, 1);
macro.setIntensity(0.12);
assert.equal(material.uniforms.uIntensity.value, 0.12, "close-up reduces only the macro ribbon's light");
macro.setIntensity(2);
assert.equal(material.uniforms.uIntensity.value, 1, "ribbon cannot become an additive overexposed layer");
macro.setIntensity(NaN);
assert.equal(material.uniforms.uIntensity.value, 0);
macro.setIntensity(1);
const matrix = new THREE.Matrix4();
for (let arm = 0; arm < 4; arm += 1) {
  macro.object.getMatrixAt(arm, matrix);
  const origin = new THREE.Vector3().applyMatrix4(matrix);
  const direction = new THREE.Vector3(1, 0, 0).applyMatrix4(matrix);
  assert(origin.length() < 1e-8, "all ribbons use the shared macro center");
  const expected = new THREE.Vector3(Math.cos(arm * Math.PI / 2), Math.sin(arm * Math.PI / 2), 0)
    .multiplyScalar(layout.scale * 0.0047);
  assert(direction.distanceTo(expected) < 1e-6, "quarter turns and scale are each applied once");
}

const positions = geometry.getAttribute("position");
const uvs = geometry.getAttribute("uv");
assert(positions.array.every(Number.isFinite));
for (let index = 0; index < positions.count; index += 2) {
  const progress = uvs.getX(index);
  const radius = 0.18 + 0.82 * progress;
  const angle = 1.35 * Math.log(radius / 0.18);
  const centerX = (positions.getX(index) + positions.getX(index + 1)) / 2;
  const centerY = (positions.getY(index) + positions.getY(index + 1)) / 2;
  assert(Math.hypot(centerX - radius * Math.cos(angle), centerY - radius * Math.sin(angle)) < 1e-7,
    "ribbon center follows the same logarithmic curve as the hotspot layout");
  const halfWidth = Math.hypot(positions.getX(index) - centerX, positions.getY(index) - centerY);
  assert(halfWidth <= GALAXY_BIRTH_MACRO_ARM_MAX_HALF_WIDTH + 1e-7, "layout bounds can protect all ribbon vertices");
  assert(Math.hypot(positions.getX(index), positions.getY(index)) >= 0.14, "macro core remains an empty hole");
}
let triangleArea = 0;
let discontinuities = 0;
let previousTriangleProgress = -1;
const indices = geometry.index.array;
for (let index = 0; index < indices.length; index += 3) {
  const [a, b, c] = indices.slice(index, index + 3);
  const progress = Math.min(uvs.getX(a), uvs.getX(b), uvs.getX(c));
  if (previousTriangleProgress >= 0 && progress - previousTriangleProgress > 2 / 128) discontinuities += 1;
  previousTriangleProgress = progress;
  triangleArea += Math.abs((positions.getX(b) - positions.getX(a)) * (positions.getY(c) - positions.getY(a))
    - (positions.getY(b) - positions.getY(a)) * (positions.getX(c) - positions.getX(a))) / 2;
}
assert(discontinuities >= 3, "gaps omit actual triangles, not just transparent plane pixels");
assert(triangleArea > 0.01 && triangleArea < Math.PI * 0.10, "each arm rasterizes a narrow ribbon footprint");
const initialMatrices = macro.object.instanceMatrix.array.slice();
const initialPositions = positions.array.slice();
macro.setLayout({ ...layout });
assert.deepEqual(macro.object.instanceMatrix.array, initialMatrices, "reapplying Gate A cannot advance rotation");
assert.deepEqual(positions.array, initialPositions, "static geometry remains unchanged");
assert.equal(macro.object.geometry, geometry);
assert.equal(macro.object.material, material);
macro.setVisible(false);
macro.setLayout(layout);
assert.equal(macro.object.visible, false, "catalog/layout refresh respects isolation controls");
macro.setVisible(true);
assert.equal(macro.object.visible, true);
macro.setLayout(null);
assert.equal(macro.object.count, 0);
assert.equal(macro.object.visible, false);
macro.setLayout({ ...layout, scale: Number.NaN });
assert.equal(macro.object.count, 0);
assert.equal(macro.diagnostics().fallbackReason, "invalid-macro-arm-layout");
macro.setLayout(layout);
assert.equal(macro.object.visible, true);
macro.fail("compile-probe");
macro.setVisible(true);
assert.equal(macro.object.visible, false, "explicit visibility cannot reactivate a failed material");
macro.setLayout(layout);
const hits = [];
macro.object.raycast(new THREE.Raycaster(), hits);
assert.equal(hits.length, 0);
let geometryDisposals = 0;
let materialDisposals = 0;
geometry.addEventListener("dispose", () => { geometryDisposals += 1; });
material.addEventListener("dispose", () => { materialDisposals += 1; });
macro.dispose();
macro.dispose();
macro.setLayout(layout);
macro.setVisible(true);
assert.equal(geometryDisposals, 1);
assert.equal(materialDisposals, 1);
assert.equal(macro.diagnostics().released, true);
assert.equal(macro.object.count, 0);
assert.equal(macro.object.visible, false);

const fixture = (id, center) => ({
  hotspotId: id, morphology: "spiral", isPrimary: false,
  center, radius: 0.9, paperCount: 150,
  basisX: { x: 1, y: 0, z: 0 }, basisY: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 },
  axisRatio: 1, armCount: 2, armPitch: 3.1, armPhase: 0.6, barStrength: 0,
  coreRadiusFraction: 0.1, discThicknessFraction: 0.025,
});
const optical = createGalaxyBirthOpticalLayer();
const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.0001, 100);
camera.position.set(0, 0, 4);
camera.updateMatrixWorld();
optical.setCatalog([
  fixture("near", { x: 0, y: 0, z: 1 }),
  fixture("far", { x: 0, y: 0, z: -1 }),
  fixture("middle", { x: 0, y: 0, z: 0 }),
]);
optical.update({ camera });
const visibility = optical.object.geometry.getAttribute("opticalVisibility");
assert.deepEqual(Array.from(visibility.array.slice(0, 3)), [1, 1, 1], "omitted projection preserves approved optical behavior");
const projectedDiameterCssByHotspotId = new Map([["near", 180], ["far", 48], ["middle", 114]]);
optical.update({ camera, projectedDiameterCssByHotspotId });
assert.deepEqual(Array.from(visibility.array.slice(0, 3)), [0, 0.5, 1], "CSS nearMix follows hotspot identity after depth sorting");
optical.update({ camera, primaryHotspotId: "middle", projectedDiameterCssByHotspotId });
assert(Math.abs(visibility.getX(2) - 0.2) < 1e-6, "foreground dimming composes with nearMix");
assert.equal(visibility.getX(1), 0.5);
optical.update({ camera, projectedDiameterCssByHotspotId: new Map() });
assert.deepEqual(Array.from(visibility.array.slice(0, 3)), [0, 0, 0], "unprojected items do not leak local optical discs");
optical.update({ camera, projectedDiameterCssByHotspotId: null });
assert.deepEqual(Array.from(visibility.array.slice(0, 3)), [1, 1, 1], "explicit null restores legacy behavior");
optical.setVisible(false);
optical.setCatalog([fixture("moved", { x: 1200, y: -500, z: 0 })]);
optical.update({ camera });
assert.equal(optical.object.visible, false);
optical.object.getMatrixAt(0, matrix);
assert(Math.abs(matrix.elements[12] - 1200 * 0.0047) < 1e-6, "refreshed descriptors replace the old presentation centers");
assert(Math.abs(matrix.elements[13] + 500 * 0.0047) < 1e-6);
optical.setVisible(true);
assert.equal(optical.object.visible, true);
optical.dispose();

console.log(JSON.stringify({ status: "PASS", gate: "A-macro-arm-resource-contract", macroInstances: 4,
  geometryCount: 1, materialCount: 1, textureCount: 0, bloomDrawCalls: 0,
  rawCoordinateScale: 0.0047, cssNearMixEndpoints: [48, 180],
  normalizedRibbonAreaPerArm: triangleArea, visibleGapCount: discontinuities,
  gpuCompile: "UNVERIFIED", visualAcceptance: "UNVERIFIED" }, null, 2));
