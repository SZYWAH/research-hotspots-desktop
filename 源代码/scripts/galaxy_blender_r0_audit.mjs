import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assetRoot = path.join(root, "src", "visuals", "galaxyDetails");
const manifestPath = path.join(assetRoot, "asset-manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

assert.equal(manifest.schema, "sidera-galaxy-detailed-assets-v1");
assert.equal(manifest.stage, "8-R0");
assert.equal(manifest.assets.length, 4);

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function pngSize(buffer) {
  assert.equal(buffer.subarray(1, 4).toString("ascii"), "PNG");
  return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
}

function parseGlb(buffer) {
  assert.equal(buffer.toString("ascii", 0, 4), "glTF");
  assert.equal(buffer.readUInt32LE(4), 2);
  assert.equal(buffer.readUInt32LE(8), buffer.length);
  let offset = 12;
  let json;
  let bin;
  while (offset < buffer.length) {
    const length = buffer.readUInt32LE(offset);
    const type = buffer.readUInt32LE(offset + 4);
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) json = JSON.parse(body.toString("utf8").trim());
    if (type === 0x004e4942) bin = body;
    offset += 8 + length;
  }
  assert.ok(json && bin, "GLB must contain JSON and BIN chunks");
  return { json, bin };
}

for (const asset of manifest.assets) {
  const buffer = await readFile(path.join(assetRoot, asset.path));
  assert.equal(buffer.length, asset.bytes, `${asset.id} byte length`);
  assert.equal(sha256(buffer), asset.sha256, `${asset.id} SHA-256`);
  if (asset.size) assert.deepEqual(pngSize(buffer), asset.size, `${asset.id} dimensions`);
}

const paperEntry = manifest.assets.find((asset) => asset.id === "paper03-star");
const paperBuffer = await readFile(path.join(assetRoot, paperEntry.path));
const { json: paperJson, bin: paperBin } = parseGlb(paperBuffer);
assert.equal(paperJson.meshes.length, 1, "Paper03 single mesh");
assert.equal(paperJson.images.length, 4, "Paper03 four embedded images");
assert.ok(paperJson.images.every((image) => Number.isInteger(image.bufferView) && image.uri === undefined));
assert.ok(paperJson.buffers.every((buffer) => buffer.uri === undefined), "Paper03 embedded geometry");
for (const image of paperJson.images) {
  const view = paperJson.bufferViews[image.bufferView];
  const start = view.byteOffset ?? 0;
  const body = paperBin.subarray(start, start + view.byteLength);
  assert.deepEqual(pngSize(body), paperEntry.embeddedTextureSize, "Paper03 embedded texture dimensions");
}

const activity = JSON.parse(await readFile(path.join(assetRoot, "solar05", "assets", "activity.json"), "utf8"));
assert.equal(activity.schema, "solar03-activity-v1");
assert.equal(activity.coordinateSystem, "Blender Z-up");
assert.equal(activity.regions.length, 4);

const paperAssetFiles = await readdir(path.join(assetRoot, "paper03", "assets"));
assert.deepEqual(paperAssetFiles, ["paper-star.glb"], "Paper03 copies only the embedded GLB");
const solarAssetFiles = (await readdir(path.join(assetRoot, "solar05", "assets"))).sort();
assert.deepEqual(solarAssetFiles, ["activity-fields.png", "activity.json", "surface-fields.png"]);

const runtimeFiles = [
  "createPaper03AssetController.ts",
  "createSolar05AssetController.ts",
  "paper03/createPaper03InspectionVisual.ts",
  "paper03/paperStarAssets.ts",
  "solar05/createSolar04BloomPipeline.ts",
  "solar05/createSolar04SystemStar.ts",
  "solar05/solar04Assets.ts",
];
const runtimeSource = (await Promise.all(runtimeFiles.map((file) => readFile(path.join(assetRoot, file), "utf8")))).join("\n");
assert.doesNotMatch(runtimeSource, /new\s+THREE\.WebGLRenderer|requestAnimationFrame|createElement\s*\(\s*["']canvas/i);
assert.match(runtimeSource, /loadPaper03Assets\(\)/);
assert.match(runtimeSource, /disposePaper03Assets\(assets\)/);
assert.match(runtimeSource, /loadSolar04Assets\(\)/);
assert.match(runtimeSource, /disposeSolar04Assets\(assets\)/);

const canvasSource = await readFile(path.join(root, "src", "components", "App17GalaxyCanvas.tsx"), "utf8");
const appSource = await readFile(path.join(root, "src", "App.tsx"), "utf8");
assert.match(canvasSource, /detailedAssetMode = "native"/);
assert.equal((canvasSource.match(/createPaper03AssetController\(/g) ?? []).length, 1);
assert.equal((canvasSource.match(/createSolar05AssetController\(/g) ?? []).length, 1);
assert.ok(canvasSource.indexOf("paper03AssetController.request") > canvasSource.indexOf("const focusAccepted"));
assert.match(canvasSource, /solar05AssetController\.activate/);
assert.match(canvasSource, /solar05AssetController\.deactivate/);
assert.match(canvasSource, /solar05AssetController\.renderBloomOverlay/);
assert.match(appSource, /galaxy-assets/);
assert.match(appSource, /GALAXY_SHARED_CLOSEUP_ASSET_MODE/);
const assetModeModule = await import(pathToFileURL(path.join(assetRoot, "galaxyDetailedAssets.ts")));
assert.equal(assetModeModule.GALAXY_SHARED_CLOSEUP_ASSET_MODE, "blender-r0");

const ownershipModule = await import(pathToFileURL(path.join(root, "src", "lib", "galaxyDetailedAssetOwnership.ts")));
const a1 = ownershipModule.nextGalaxyDetailedVisualRequest(null, {
  paperId: "paper-a", canonicalId: "canonical-a", hotspotId: "hotspot-1",
});
const b = ownershipModule.nextGalaxyDetailedVisualRequest(a1, {
  paperId: "paper-b", canonicalId: "canonical-b", hotspotId: "hotspot-1",
});
const a2 = ownershipModule.nextGalaxyDetailedVisualRequest(b, {
  paperId: "paper-a", canonicalId: "canonical-a", hotspotId: "hotspot-1",
});
assert.equal(ownershipModule.isGalaxyDetailedVisualRequestCurrent(a2, a1), false, "A→B→A rejects old A");
assert.equal(ownershipModule.isGalaxyDetailedVisualRequestCurrent(a2, b), false, "A→B→A rejects B");
assert.equal(ownershipModule.isGalaxyDetailedVisualRequestCurrent(a2, a2), true, "A→B→A accepts current A");
assert.equal(ownershipModule.isGalaxyDetailedVisualRequestCurrent(
  a2,
  { ...a2, hotspotId: "hotspot-2" },
), false, "hotspot switch rejects late completion");
assert.equal(ownershipModule.isGalaxyDetailedAssetGenerationCurrent(3, 2, false), false, "old load generation rejected");
assert.equal(ownershipModule.isGalaxyDetailedAssetGenerationCurrent(3, 3, true), false, "completion after unload rejected");
assert.equal(ownershipModule.isGalaxyDetailedAssetGenerationCurrent(4, 4, false), true, "explicit retry generation accepted");

const paperLoaderSource = await readFile(path.join(assetRoot, "paper03", "paperStarAssets.ts"), "utf8");
const solarLoaderSource = await readFile(path.join(assetRoot, "solar05", "solar04Assets.ts"), "utf8");
assert.match(paperLoaderSource, /entry\.leases \+= 1/);
assert.match(paperLoaderSource, /if \(disposed\) return/);
assert.match(paperLoaderSource, /if \(cache === entry\) cache = undefined/);
assert.match(paperLoaderSource, /leases\.delete\(assets\)/);
assert.match(solarLoaderSource, /current\.owners \+= 1/);
assert.match(solarLoaderSource, /if \(entry\.released\) return/);
assert.match(solarLoaderSource, /entry\.controller\.abort\(\)/);
assert.match(solarLoaderSource, /if \(current === entry\) current = undefined/);

console.log("PASS galaxy Blender R0 asset bridge audit");
console.log(JSON.stringify({
  assets: manifest.assets.map(({ id, bytes, sha256 }) => ({ id, bytes, sha256 })),
  paper03: { meshes: paperJson.meshes.length, embeddedImages: paperJson.images.length },
  solar05: { regions: activity.regions.length, textures: 2 },
  ownership: "A-B-A, hotspot and load generations fenced",
  leases: "concurrent, idempotent release, unload completion and retry contracts audited",
  rendererOwnership: "host-only",
}, null, 2));
