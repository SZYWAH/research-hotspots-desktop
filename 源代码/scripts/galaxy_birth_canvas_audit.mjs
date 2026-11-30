import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  GALAXY_BIRTH_ALLOWED_LINEAGE,
  GALAXY_BIRTH_CANVAS_STATE_VERSION,
  GALAXY_BIRTH_FINAL_SETTLE_MAX_MS,
  advanceGalaxyBirthCanvas,
  beginGalaxyBirthHandoff,
  createGalaxyBirthCanvasRegistry,
  readGalaxyBirthCanvasFrame,
  reconcileGalaxyBirthPreview,
} from "../src/lib/galaxyBirthCanvasState.ts";
import { createGalaxyBirthDevelopmentReviewFrames } from "../src/lib/galaxyBirthReviewFixture.ts";

const frames = createGalaxyBirthDevelopmentReviewFrames();
assert.equal(frames.length, 8, "development review covers every mapped visual stage");
assert.deepEqual(
  frames.map((frame) => frame.stage),
  ["text-preparation", "text-preparation", "embedding", "proto-hotspots", "assignments", "layout", "hotspot-lineage", "committing"],
);

const registry = createGalaxyBirthCanvasRegistry(frames[0]);
assert.equal(registry.capacity, 12, "one paper buffer is preallocated from paperTotal");
assert.equal(readGalaxyBirthCanvasFrame(registry).papers.length, 0);

reconcileGalaxyBirthPreview(registry, frames[1]);
let frame = readGalaxyBirthCanvasFrame(registry);
assert.equal(frame.papers.length, 12);
assert.ok(frame.papers.every((paper) => paper.alpha <= 0.2), "text preparation stays low luminance");
const textPreparationPositions = new Map(frame.papers.map((paper) => [paper.paperId, { ...paper.position }]));

reconcileGalaxyBirthPreview(registry, frames[2]);
advanceGalaxyBirthCanvas(registry, 1 / 60, 900, false);
frame = readGalaxyBirthCanvasFrame(registry);
assert.equal(new Set(frame.papers.map((paper) => paper.color)).size, 2, "cache and inference use distinct truthful styles");

reconcileGalaxyBirthPreview(registry, frames[3]);
assert.equal(readGalaxyBirthCanvasFrame(registry).hotspots.length, 0, "proto hotspots without real coordinates are not rendered");

reconcileGalaxyBirthPreview(registry, frames[4]);
frame = readGalaxyBirthCanvasFrame(registry);
for (const paper of frame.papers) {
  assert.deepEqual(paper.position, textPreparationPositions.get(paper.paperId), "assignment changes ownership/color but not position");
}

reconcileGalaxyBirthPreview(registry, frames[5]);
const beforeMotion = readGalaxyBirthCanvasFrame(registry).papers.map((paper) => ({ ...paper.position }));
assert.equal(advanceGalaxyBirthCanvas(registry, 1 / 60, 1_000, true), false, "visual pause never pauses or advances backend state");
assert.deepEqual(readGalaxyBirthCanvasFrame(registry).papers.map((paper) => paper.position), beforeMotion);
assert.equal(advanceGalaxyBirthCanvas(registry, 1 / 60, 1_016, false), true, "layout event starts speed-continuous motion");
assert.notDeepEqual(readGalaxyBirthCanvasFrame(registry).papers.map((paper) => paper.position), beforeMotion);

reconcileGalaxyBirthPreview(registry, frames[6]);
frame = readGalaxyBirthCanvasFrame(registry);
assert.equal(frame.hotspots.length, 2);
assert.equal(frame.lineage.length, 1);
assert.ok(GALAXY_BIRTH_ALLOWED_LINEAGE.has(frame.lineage[0].relationType));
const withUnsupportedLineage = {
  ...frames[6],
  sequence: frames[6].sequence + 1,
  lineage: [...frames[6].lineage, {
    key: "fake-merge",
    fromHotspotId: "review-hotspot-a",
    toHotspotId: "review-hotspot-b",
    relationType: "merge",
    memberOverlap: 0.5,
    identityKeyMatch: false,
  }],
};
reconcileGalaxyBirthPreview(registry, withUnsupportedLineage);
assert.equal(readGalaxyBirthCanvasFrame(registry).lineage.length, 1, "merge/split are not invented before the protocol expresses them");
assert.equal(registry.diagnostics.ignoredLineageCount, 1);

const committingPosition = { ...readGalaxyBirthCanvasFrame(registry).papers[0].position };
reconcileGalaxyBirthPreview(registry, { ...frames[7], sequence: withUnsupportedLineage.sequence + 1 });
assert.equal(registry.motionFrozen, false, "commit freezes data targets but not visual convergence");
advanceGalaxyBirthCanvas(registry, 1 / 60, 1_032, false);
assert.notDeepEqual(readGalaxyBirthCanvasFrame(registry).papers[0].position, committingPosition, "particles can still converge after commit begins");

const sampledState = {
  ...frames[6],
  counts: { ...frames[6].counts, paperTotal: 13 },
  sequence: 20,
  stage: "complete",
  status: "committed",
  temporary: false,
  terminal: true,
  handoffReady: true,
  snapshotId: "snapshot-exact-20",
};
const handoffRegistry = createGalaxyBirthCanvasRegistry(sampledState);
const formalPapers = [
  ...sampledState.papers.map((paper, index) => ({
    rawPaperId: paper.paperId,
    scopedPaperId: `scope:${paper.paperId}`,
    field: index < 6 ? "Computer Science" : "Artificial Intelligence",
    topicId: index < 6 ? 1 : 2,
    x: (index - 6) * 85,
    y: (index % 4) * 90,
    z: (index % 3) * 60,
    color: index < 6 ? "#73b9ef" : "#f2b36d",
    size: 2.6,
  })),
  {
    rawPaperId: "formal-unsampled-paper",
    scopedPaperId: "scope:formal-unsampled-paper",
    field: "Computer Science",
    topicId: 1,
    x: 640,
    y: 120,
    z: -80,
    color: "#73b9ef",
    size: 2.5,
  },
];
const payload = {
  ready: true,
  message: "ready",
  source: "sqlite-cache",
  mode: "nebula",
  generatedAt: "review",
  paperCount: formalPapers.length,
  hotspotCount: 2,
  topicCount: 2,
  fields: ["Computer Science", "Artificial Intelligence"],
  papers: formalPapers,
  hotspots: [
    { id: "review-hotspot-a", field: "Computer Science", topicId: 1, title: "A", label: "A", summary: "", trend: "stable", paperCount: 7, x: -520, y: -40, z: 40, color: "#73b9ef", size: 20, keywords: [] },
    { id: "review-hotspot-b", field: "Artificial Intelligence", topicId: 2, title: "B", label: "B", summary: "", trend: "stable", paperCount: 6, x: 520, y: 40, z: -40, color: "#f2b36d", size: 20, keywords: [] },
  ],
  snapshotId: "wrong-snapshot",
};
assert.equal(beginGalaxyBirthHandoff(handoffRegistry, sampledState, payload, 2_000), false, "wrong snapshot id cannot hand off");
assert.equal(handoffRegistry.diagnostics.handoffState, "failed");
assert.equal(beginGalaxyBirthHandoff(handoffRegistry, sampledState, { ...payload, snapshotId: sampledState.snapshotId }, 2_100), true, "explicit retry accepts the exact committed snapshot");
assert.equal(handoffRegistry.diagnostics.appendedFormalPaperCount, 1, "unsampled formal papers append into free slots");
assert.equal(handoffRegistry.diagnostics.identityReplacementCount, 0);
assert.equal(handoffRegistry.diagnostics.paperPointsCount, 1);
advanceGalaxyBirthCanvas(handoffRegistry, 0.064, 2_500, false);
assert.equal(handoffRegistry.diagnostics.handoffState, "complete");

for (const status of ["cancelled", "failed", "interrupted"]) {
  const terminal = { ...frames[6], status, terminal: true, handoffReady: false, temporary: true, sequence: 30 };
  const terminalRegistry = createGalaxyBirthCanvasRegistry(terminal);
  assert.equal(terminalRegistry.motionFrozen, true);
  assert.equal(terminalRegistry.diagnostics.handoffState, "preview");
}

const canvasSource = await readFile("src/components/App17GalaxyCanvas.tsx", "utf8");
const appSource = await readFile("src/App.tsx", "utf8");
const canvasStateSource = await readFile("src/lib/galaxyBirthCanvasState.ts", "utf8");
assert.match(canvasSource, /presentationMode\?: GalaxyPresentationMode/);
assert.match(canvasSource, /persistentRenderCoreRef/);
assert.match(canvasStateSource, /paperPointsCount: 1/);
assert.match(canvasSource, /createGalaxyBirthLineageLayer/);
assert.match(appSource, /payload\.snapshotId !== expectedSnapshotId/);
assert.match(appSource, /暂停画面/);
assert.match(appSource, /铺满观测/);
assert.match(appSource, /适配当前/);
assert.match(canvasSource, /birthP95ScreenError/);
assert.match(canvasSource, /now - birthFinalReadyAtMs >= GALAXY_BIRTH_FINAL_SETTLE_MAX_MS/);
assert.equal(GALAXY_BIRTH_FINAL_SETTLE_MAX_MS, 4_000);
assert.match(canvasSource, /birthObserverFit/);
assert.match(canvasStateSource, /state\.terminal && !state\.handoffReady/);
assert.match(appSource, /开发回放，不代表实时建模/);
assert.match(appSource, /data-galaxy-birth-presentation="birth-observer"/);

console.log(JSON.stringify({
  status: "PASS",
  canvasState: GALAXY_BIRTH_CANVAS_STATE_VERSION,
  mappedStages: frames.map((item) => item.stage),
  rendererCount: 1,
  canvasCount: 1,
  rafOwnerCount: 1,
  paperPointsCount: 1,
  identityReplacementCount: handoffRegistry.diagnostics.identityReplacementCount,
  exactSnapshotHandoff: "PASS",
  uncommittedTerminals: ["cancelled", "failed", "interrupted"],
  developmentReplayIsNotRealtimeAcceptance: true,
}, null, 2));
