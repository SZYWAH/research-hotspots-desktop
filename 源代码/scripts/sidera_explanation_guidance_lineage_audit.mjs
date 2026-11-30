import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";

// Run the actual audit checkpoint with virtual corruptions only. No file,
// provider, desktop, PDF or database is mutated by these negative controls.
const root = process.cwd();
const auditPath = "scripts/project_documentation_audit.mjs";
const evidencePath = "docs/evidence/sidera-explanation-guidance-local-verification-2026-10-28.json";
const source = fs.readFileSync(path.join(root, auditPath), "utf8");
const start = source.indexOf("// BEGIN_EXPLANATION_GUIDANCE_SUCCESSION");
const end = source.indexOf("// END_EXPLANATION_GUIDANCE_SUCCESSION", start);
assert.ok(start >= 0 && end > start);
const checkpoint = source.slice(start, end);
const base = JSON.parse(fs.readFileSync(path.join(root, evidencePath), "utf8"));
const hash = value => createHash("sha256").update(value).digest("hex");
function evaluate(mutate = () => {}) {
  const record = structuredClone(base), virtual = new Map();
  const replace = (file, content) => {
    const bytes = Buffer.from(content);
    virtual.set(file, bytes);
    const revision = record.sourceRevisions.find(item => item.path === file);
    if (revision) revision.currentSha256 = hash(bytes);
  };
  const changeRun = (name, change) => {
    const item = record.checks[name].files.find(file => file.path.endsWith(".result.json"));
    const value = JSON.parse(fs.readFileSync(path.join(root, item.path), "utf8").replace(/^\uFEFF/, ""));
    change(value);
    const bytes = Buffer.from(JSON.stringify(value));
    virtual.set(item.path, bytes); item.sha256 = hash(bytes); item.bytes = bytes.length;
  };
  mutate(record, replace, changeRun);
  virtual.set(evidencePath, Buffer.from(JSON.stringify(record)));
  const readFileSync = (file, encoding) => {
    const bytes = virtual.get(path.relative(root, file).replaceAll("\\", "/"));
    if (bytes) return encoding ? bytes.toString(encoding) : bytes;
    return fs.readFileSync(file, encoding);
  };
  const context = vm.createContext({ root, path, createHash,
    fs: { ...fs, readFileSync, statSync(file) {
      const bytes = virtual.get(path.relative(root, file).replaceAll("\\", "/"));
      return bytes ? { size: bytes.length } : fs.statSync(file);
    } },
    remainingBuildDocumentationPaths: new Set(["docs/PROJECT.md", "docs/ROADMAP.md", "docs/STATUS.md", auditPath]),
    readingLocalMaintenance: JSON.parse(fs.readFileSync(path.join(root, "docs/evidence/sidera-local-validation-maintenance-2026-10-23.json"), "utf8")),
  });
  context.readEvidenceJson = name => JSON.parse(readFileSync(path.join(root, "docs/evidence", name), "utf8"));
  context.readingMaintenanceRawHash = file => fs.existsSync(path.join(root, file)) ? hash(readFileSync(path.join(root, file))) : null;
  vm.runInContext(checkpoint, context);
  return { matches: vm.runInContext("explanationGuidanceCheckpointMatches", context),
    originals: () => vm.runInContext("[...explanationGuidanceParents].map(([file, expected]) => ({file, expected, actual: explanationGuidanceOriginalHash(file)}))", context) };
}
const results = [];
function check(name, mutate, expected = false) {
  const result = evaluate(mutate);
  if (result.matches !== expected) console.error(JSON.stringify(result.originals()));
  assert.equal(result.matches, expected, name);
  results.push({ name, status: "PASS" });
}
check("current raw sources and completed local tests allow the exact historical checkpoint", undefined, true);
check("incorrect predecessor hash is rejected", record => { record.sourceRevisions[0].previousSha256 = "0".repeat(64); });
check("unlisted source path is rejected", record => { record.sourceRevisions[0].path = "src/unlisted.ts"; });
check("missing revision is rejected", record => { record.sourceRevisions.pop(); });
check("duplicate path cannot substitute a missing revision", record => { record.sourceRevisions[0] = { ...record.sourceRevisions[1] }; });
check("unrelated source edit is rejected even with an updated current fingerprint", (_, replace) => {
  const file = "src/lib/agentReadingActions.ts";
  replace(file, fs.readFileSync(path.join(root, file), "utf8") + "\n// unrelated source mutation\n");
});
check("historical document edit is rejected even with an updated current fingerprint", (_, replace) => {
  const file = "docs/STATUS.md";
  replace(file, fs.readFileSync(path.join(root, file), "utf8").replace("## 2026-10-23 23:06", "## 2026-10-23 changed"));
});
check("unrelated audit edit is rejected even with an updated current fingerprint", (_, replace) => {
  replace(auditPath, source + "\n// unrelated audit mutation\n");
});
check("failed bridge run is rejected after log fingerprint update", (_, __, changeRun) => { changeRun("bridge", value => { value.ExitCode = 1; }); });
check("failed TypeScript run is rejected after log fingerprint update", (_, __, changeRun) => { changeRun("typescript", value => { value.ExitCode = 1; }); });
check("missing offline flag is rejected", (_, __, changeRun) => { changeRun("bridge", value => { value.Command = value.Command.filter(argument => argument !== "--offline"); }); });
check("changed job count is rejected", (_, __, changeRun) => { changeRun("bridge", value => { value.Command[value.Command.indexOf("-j") + 1] = "2"; }); });
check("resource-stopped run is rejected", (_, __, changeRun) => { changeRun("bridge", value => { value.StopReason = "AVAILABLE_BELOW_2GIB"; }); });
check("below-guard sample is rejected", (_, __, changeRun) => { changeRun("typescript", value => { value.LowestAvailableGiB = 1.8; }); });
check("rewritten native failure is rejected", (_, replace) => {
  const file = "docs/evidence/sidera-remaining-reading-explanation-native-2026-10-24.json";
  replace(file, fs.readFileSync(path.join(root, file), "utf8") + " ");
});
check("omitted frozen checkpoint is rejected", record => { record.predecessors.pop(); });
check("false desktop build claim is rejected", record => { record.boundaries.desktopBuilt = true; });
check("false milestone completion is rejected", record => { record.boundaries.stage8OrM4Complete = true; });
check("additional model submission is rejected", record => { record.modelBudget.submittedTotal = 7; });
check("unapproved memory waiver is rejected", record => { record.memoryPolicy.numericStopWaived = true; });
console.log(JSON.stringify({ status: "PASS", checks: results.length, positiveControls: 1,
  negativeControls: results.length - 1, filesystemMutations: 0, nativeAcceptance: "UNVERIFIED", results }, null, 2));
