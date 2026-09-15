import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

// Resolve existing extensionless TypeScript imports in the headless audit.
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith(".") && context.parentURL?.endsWith(".ts")) {
    const candidate = new URL(`${specifier}.ts`, context.parentURL);
    if (fs.existsSync(candidate)) return nextResolve(candidate.href, context);
  }
  return nextResolve(specifier, context);
} });
const { createAgentTheoryVisibilityEnvelope: envelope, isAgentTheoryVisibilitySafe: safe } =
  await import("../src/lib/agentTheoryVisibilityGuard.ts");
const { executeAgentTheoryCruiseGuidance } = await import("../src/lib/agentTheoryCruiseGuidance.ts");
const { createAgentTheoryDepthProfile, applyAgentTheoryDepthProfile } = await import("../src/lib/agentTheoryDepth.ts");
const { createAgentTheoryPerimeterProfile, createAgentTheoryCruiseCheckpoint, APP15_THEORY_COORDINATE_SCALE: scale } =
  await import("../src/lib/agentTheoryPerimeter.ts");

for (const [width, height] of [[800, 600], [1440, 900], [2561, 1529]]) {
  assert.deepEqual(envelope(width, height, { paperCount: 25463, hotspotCount: 160 }), envelope(width, height));
  for (const [paperCount, hotspotCount] of [[1, 1], [48, 4], [512, 8]]) {
    const gate = envelope(width, height, { paperCount, hotspotCount });
    assert.ok(gate.paperHardFloor <= paperCount && gate.hotspotHardFloor <= hotspotCount);
    assert.ok(gate.hotspotCellHardFloor <= gate.hotspotHardFloor);
    assert.ok(gate.paperHardFloor <= gate.paperTarget && gate.paperTarget <= gate.paperTargetMaximum);
    assert.equal(safe({ paperCount: 0, hotspotCount: 0, hotspotCellCount: 0 }, gate), false);
  }
}
assert.equal(safe({ paperCount: 0, hotspotCount: 0, hotspotCellCount: 0 },
  envelope(1440, 900, { paperCount: 0, hotspotCount: 0 })), false);

const db = new DatabaseSync(fileURLToPath(new URL(
  "../src-tauri/target/stage7-native-preview-control-fixture-20260912/library/research-hotspots-v7.sqlite",
  import.meta.url,
)), { readOnly: true });
const { snapshotId } = db.prepare("SELECT active_snapshot_id AS snapshotId FROM v20_analysis_state WHERE project_id='project-default'").get();
const papers = db.prepare("SELECT paper_id AS rawPaperId, paper_id AS scopedPaperId, hotspot_id AS hotspotId,x,y,z FROM v20_paper_memberships WHERE snapshot_id=? ORDER BY paper_id").all(snapshotId);
const hotspots = db.prepare("SELECT hotspot_id AS id,x,y,z,paper_count AS paperCount FROM v20_hotspots WHERE snapshot_id=? ORDER BY hotspot_id").all(snapshotId);
db.close();
const payload = { snapshotId, papers, hotspots };
const display = applyAgentTheoryDepthProfile(payload, createAgentTheoryDepthProfile(payload));
const profile = createAgentTheoryPerimeterProfile(display);
const catalog = {
  profile,
  totalPaperCount: papers.length,
  paperPositions: new Float32Array(display.papers.flatMap((p) => [p.x * scale, p.y * scale, p.z * scale])),
  hotspotPositions: new Float32Array(display.hotspots.flatMap((p) => [p.x * scale, p.y * scale, p.z * scale])),
};
const checkpoints = ["small-library-0", "small-library-1", "small-library-2"];
const samples = checkpoints.map((seed) => {
  const checkpoint = createAgentTheoryCruiseCheckpoint(profile, seed);
  const result = executeAgentTheoryCruiseGuidance(catalog, {
    checkpoint, tangentWeight: checkpoint.tangentWeight, verticalAimRatio: 0, centerBlend: 0,
    directionSign: 1, speedScale: 1, width: 2561, height: 1529,
    quality: "balanced", fovDegrees: 42, near: 0.1, far: 240, broadSearch: true,
  });
  assert.equal(result.recommendedSafe, true, `no safe framing for ${seed}`);
  return { seed, currentSafe: result.currentSafe, recommendedSafe: result.recommendedSafe,
    minimumPapers: result.predictedMinimumPaperCount, minimumHotspots: result.predictedMinimumHotspotCount,
    minimumCells: result.predictedMinimumHotspotCellCount };
});
console.log(JSON.stringify({ status: "PASS", snapshotId,
  population: { paperCount: papers.length, hotspotCount: hotspots.length },
  envelope: envelope(2561, 1529, { paperCount: papers.length, hotspotCount: hotspots.length }),
  denseLibraryUnchanged: true, emptyFrameRejected: true, samples,
}, null, 2));
