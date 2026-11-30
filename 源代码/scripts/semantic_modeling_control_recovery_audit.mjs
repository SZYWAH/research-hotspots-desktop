import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  reduceModelingPreview,
  selectNewerModelingPreview,
  needsModelingPreviewRecovery,
  isTerminalModelingPreview,
} from "../src/lib/modelingPreview.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "target", `stage7-control-recovery-${Date.now()}`);
await mkdir(output, { recursive: true });
const binary = path.join(root, "src-tauri/target/debug/audit_semantic_modeling_preview.exe");
const traceIndex = process.argv.indexOf("--trace");
let backend;
if (traceIndex >= 0) {
  backend = JSON.parse(await readFile(process.argv[traceIndex + 1], "utf8"));
} else {
  const run = spawnSync(binary, ["--root", path.join(output, "fixture")], {
    cwd: root, encoding: "utf8", timeout: 90000, maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(run.error, undefined, String(run.error));
  assert.equal(run.status, 0, run.stderr || run.stdout);
  backend = JSON.parse(run.stdout);
}
await writeFile(path.join(output, "backend.json"), JSON.stringify(backend, null, 2));
assert.equal(backend.controlRecovery.status, "PASS");

const arrays = ["papers", "hotspots", "assignments", "layouts", "lineage"];
function normalize(snapshot) {
  const copy = structuredClone(snapshot);
  // v1.1 keeps incomplete checkpoint assembly client-side only. It is not
  // part of the authoritative backend snapshot and must not affect protocol
  // replay equality once no checkpoint is pending.
  assert.equal(copy.pendingLayoutCheckpoint ?? null, null, "completed replay/query must not retain an incomplete client checkpoint");
  delete copy.pendingLayoutCheckpoint;
  for (const key of arrays) copy[key].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return copy;
}
const results = [];
for (const scenario of backend.controlRecovery.cases) {
  const { events, terminalSnapshot: terminal, pausedSnapshot: paused } = scenario;
  const full = events.reduce(reduceModelingPreview, null);
  assert.deepEqual(normalize(full), normalize(terminal), `${scenario.action}: full real-event replay`);
  assert.deepEqual(selectNewerModelingPreview(null, paused), paused, "return/reload loads paused backend snapshot");
  assert.deepEqual(paused, scenario.recoveredPausedSnapshot, "actual worker stayed paused");

  // Drop the real terminal event: no later event exists to reveal this loss.
  const lostTerminal = events.slice(0, -1).reduce(reduceModelingPreview, null);
  assert.equal(isTerminalModelingPreview(lostTerminal), false);
  assert.deepEqual(normalize(selectNewerModelingPreview(lostTerminal, terminal)), normalize(terminal), "query recovers lost terminal");

  // Drop an actual entity batch and replay all remaining events, including the
  // terminal event. An equal-sequence query must repair missing entities too.
  const dropped = events.findIndex((event) => event.kind === "proto-hotspot-batch" && event.hotspots.length > 0);
  assert.ok(dropped > 0, "real one-shot hotspot batch exists");
  let damaged = null;
  let gapDetected = false;
  for (const [index, event] of events.entries()) {
    if (index === dropped) continue;
    if (damaged && needsModelingPreviewRecovery(damaged, event)) gapDetected = true;
    damaged = reduceModelingPreview(damaged, event);
  }
  assert.equal(gapDetected, true);
  assert.equal(damaged.sequence, terminal.sequence);
  assert.ok(damaged.hotspots.length < terminal.hotspots.length, "lost batch really leaves entities missing");
  assert.deepEqual(normalize(selectNewerModelingPreview(damaged, terminal)), normalize(terminal), "same-sequence authoritative repair");

  const stale = { ...paused, generation: paused.generation - 1, sequence: terminal.sequence + 100 };
  assert.equal(selectNewerModelingPreview(terminal, stale), terminal);
  const staleOperation = { ...terminal, operationId: "old-operation", sequence: terminal.sequence + 1 };
  assert.equal(selectNewerModelingPreview(terminal, staleOperation), terminal);
  const staleRevision = { ...terminal, inputLibraryRevision: terminal.inputLibraryRevision - 1, sequence: terminal.sequence + 1 };
  assert.equal(selectNewerModelingPreview(terminal, staleRevision), terminal);
  results.push({ action: scenario.action, status: "PASS", events: events.length,
    terminal: terminal.status, paperTotal: terminal.counts.paperTotal,
    pauseObservedMs: scenario.pauseObservedMs,
    activeFingerprintBefore: scenario.activeFingerprintBefore,
    activeFingerprintAfter: scenario.activeFingerprintAfter,
    replay: "PASS", lostBatchSameSequenceRecovery: "PASS", lostTerminalRecovery: "PASS",
    returnReloadSnapshotSelection: "PASS", staleQueryRejection: "PASS" });
}
// Wiring assertions supplement actual reducer execution; these are not native
// WebView navigation or IPC acceptance.
const runtime = await readFile(path.join(root, "src/lib/modelingPreviewRuntime.ts"), "utf8");
const app = await readFile(path.join(root, "src/App.tsx"), "utf8");
assert.match(runtime, /needsModelingPreviewRecovery\(current, event\)/);
assert.match(runtime, /recoveryTimer = setInterval/);
assert.match(runtime, /!isTerminalModelingPreview\(state\.snapshot\)/);
assert.match(runtime, /clearInterval\(recoveryTimer\)/);
assert.match(app, /useModelingPreviewRuntime/);
const report = { status: "PASS", scope: "headless real worker + frontend reducer, not native UI",
  fixturePapers: 48, cases: results, freshRegistry: backend.controlRecovery.freshProcessRegistry,
  controlCleanup: backend.controlRecovery.controlCleanup, recoveryWiring: "STATIC_PASS",
  nativeControlsAndReload: "UNVERIFIED", throughput25K100K: "UNVERIFIED", output };
await writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
