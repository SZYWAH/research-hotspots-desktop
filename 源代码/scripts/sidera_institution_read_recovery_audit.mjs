import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";

// Run the shipped extension's real tool handlers with controlled host replies.
// No model, WHU connection, user library, credential or native UI is accessed.
const source = await readFile(new URL("../src-tauri/resources/sidera_pi_paper_tools.ts", import.meta.url), "utf8");
const module = { exports: {} };
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText, { module, exports: module.exports, process: { env: { SIDERA_PI_TOOL_NONCE: "fixture" } },
  setTimeout, clearTimeout, AbortController });
const tools = [];
module.exports.default({ registerTool: (tool) => tools.push(tool) });
const read = tools.find((tool) => tool.name === "sidera_get_institution_papers_by_ids");
const finalize = tools.find((tool) => tool.name === "sidera_finalize_institution_evidence");
let checks = 0;
async function check(label, run) { await run(); checks++; console.log(`PASS ${label}`); }
const context = (reply, requests) => ({ ui: { editor: async (_title, text) => {
  requests.push(JSON.parse(text)); return JSON.stringify(reply);
} } });
const signal = () => new AbortController().signal;

await check("mixed previous candidate and saved evidence IDs reach the host unchanged", async () => {
  const params = { searchId: "previous-search", candidateIds: ["metadata-only"], evidenceIds: ["saved-a", "saved-b"] };
  const payload = { records: [{ evidenceId: "saved-a", evidenceOrigin: "historical-snapshot", capturedAtMs: 20 }],
    metadataOnlyIds: ["metadata-only"], unreadIds: [], coverage: "complete-request",
    turnContext: { freshSearchCount: 0, freshSearchStatus: "not-requested" } };
  const requests = [];
  const result = await read.execute("mixed", params, signal(), null, context({ ok: true, result: payload }, requests));
  assert.deepEqual(requests[0].params, params);
  assert.equal(requests[0].toolCallId, "mixed");
  assert.deepEqual(JSON.parse(result.content[0].text), payload);
});

await check("recoverable stale read exposes host correction guidance, not bridge-aborted", async () => {
  const requests = [];
  await assert.rejects(read.execute("stale", { searchId: "missing", candidateIds: ["metadata"] }, signal(), null,
    context({ ok: false, error: "SIDERA_INSTITUTION_AGENT_SNAPSHOT_STALE",
      recovery: { retryable: true, instruction: "Read the saved evidenceIds separately; do not replace the searchId." },
      remainingBudget: { search: null, read: null } }, requests)), (error) => {
    assert.match(error.message, /SIDERA_INSTITUTION_AGENT_SNAPSHOT_STALE/);
    assert.match(error.message, /Recovery: Read the saved evidenceIds separately/);
    assert.doesNotMatch(error.message, /SIDERA_TOOL_BRIDGE_ABORTED/);
    return true;
  });
  assert.equal(requests.length, 1);
});

await check("caller correction is a separate tool read, never an automatic question or search", async () => {
  const requests = [];
  const ctx = context({ ok: true, result: { records: [{ evidenceId: "saved-a", capturedAtMs: 20 }],
    turnContext: { freshSearchStatus: "not-requested" } } }, requests);
  const result = await read.execute("corrected", { evidenceIds: ["saved-a"] }, signal(), null, ctx);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].tool, read.name);
  assert.deepEqual(requests[0].params, { evidenceIds: ["saved-a"] });
  assert.equal(JSON.parse(result.content[0].text).records[0].capturedAtMs, 20);
});

await check("finalize correction guidance does not turn unread evidence into success", async () => {
  await assert.rejects(finalize.execute("unread", { references: [] }, signal(), null,
    context({ ok: false, error: "SIDERA_INSTITUTION_AGENT_REFERENCE_NOT_READ",
      recovery: { retryable: true, instruction: "Read exact available evidence before finalizing." } }, [])),
  /SIDERA_INSTITUTION_AGENT_REFERENCE_NOT_READ.*Read exact available evidence/);
});

await check("fatal errors and cancelled calls gain no recovery or automatic transport retry", async () => {
  const requests = [];
  await assert.rejects(read.execute("foreign", { evidenceIds: ["foreign"] }, signal(), null,
    context({ ok: false, error: "SIDERA_INSTITUTION_AGENT_OWNER_MISMATCH" }, requests)), (error) => {
    assert.match(error.message, /SIDERA_INSTITUTION_AGENT_OWNER_MISMATCH/);
    assert.doesNotMatch(error.message, /Recovery:/); return true;
  });
  assert.equal(requests.length, 1);
  const cancelled = new AbortController(); cancelled.abort();
  await assert.rejects(read.execute("cancelled", { evidenceIds: ["saved-a"] }, cancelled.signal, null,
    context({ ok: true }, requests)), /SIDERA_TOOL_BRIDGE_ABORTED/);
  assert.equal(requests.length, 1);
});

await check("read guidance retains historical identity and introduces no count quotas", () => {
  assert.match(read.description, /previous search in this same conversation/);
  assert.match(read.description, /historical snapshots, not a new search/);
  for (const property of Object.values(read.parameters.properties)) assert.equal(property.maxItems, undefined);
  assert.equal(new Set(tools.map((tool) => tool.name)).size, tools.length);
});

console.log(`PASS institution read recovery extension: ${checks} checks; Rust and native acceptance remain separate`);
