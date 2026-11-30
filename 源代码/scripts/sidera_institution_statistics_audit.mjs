import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";

// Exercise the shipped extension transport with the same sanitized contract
// fixtures as the Rust production-function tests. This is not Rust execution.
const source = await readFile(new URL("../src-tauri/resources/sidera_pi_paper_tools.ts", import.meta.url), "utf8");
const fixtures = JSON.parse(await readFile(new URL("../src-tauri/core/test-fixtures/institution_search_statistics.json", import.meta.url), "utf8"));
const module = { exports: {} };
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText, { module, exports: module.exports, process: { env: { SIDERA_PI_TOOL_NONCE: "fixture" } },
  setTimeout, clearTimeout, AbortController });
const tools = [];
module.exports.default({ registerTool: (tool) => tools.push(tool) });
const search = tools.find((tool) => tool.name === "sidera_search_institution_papers");
let checks = 0;
async function check(name, run) { await run(); checks++; console.log(`PASS ${name}`); }

for (const fixture of fixtures) {
  await check(`shipped search bridge preserves named counts and completeness: ${fixture.name}`, async () => {
    const original = fixture.truth;
    const truth = { ...original, recordsAcceptedBeforeMergeAndDisplayLimit: original.recordsAccepted,
      returnedCandidateCount: fixture.returnedCandidates, reportedTotalHits: original.totalHits,
      distinctProviderCount: original.coverage };
    delete truth.coverage; delete truth.recordsAccepted; delete truth.totalHits;
    const payload = { searchId: "fixture-search", status: fixture.status, truth,
      statistics: { executionStatus: "finished", resultStatus: fixture.status, topicCoveragePercent: null, summary: fixture.expectedSummary },
      candidates: Array.from({ length: fixture.returnedCandidates }, (_, index) => ({ candidateId: `c${index}` })),
      turnContext: { freshSearchStatus: "completed", freshSearchCount: 1 }, remainingBudget: { search: null, read: null } };
    const result = await search.execute("fixture-call", { query: "fixture", resultLimit: original.resultLimit },
      new AbortController().signal, null, { ui: { editor: async (_title, serialized) => {
        const request = JSON.parse(serialized);
        assert.equal(request.tool, search.name);
        assert.equal(request.params.resultLimit, original.resultLimit);
        assert.equal(request.toolCallId, "fixture-call");
        return JSON.stringify({ ok: true, result: payload });
      } } });
    const delivered = JSON.parse(result.content[0].text);
    assert.deepEqual(delivered, payload);
    assert.equal(delivered.statistics.topicCoveragePercent, null);
    assert.equal(delivered.truth.returnedCandidateCount, delivered.candidates.length);
    assert.ok(!("coverage" in delivered.truth));
    assert.ok(!("recordsAccepted" in delivered.truth));
    assert.equal(delivered.statistics.summary, fixture.expectedSummary);
  });
}

await check("error response remains an error, never synthetic successful statistics", async () => {
  await assert.rejects(search.execute("failure", { query: "fixture" }, new AbortController().signal, null,
    { ui: { editor: async () => JSON.stringify({ ok: false, error: "SIDERA_INSTITUTION_AUTH_PARENT_VERIFY_TIMEOUT" }) } }),
  /SIDERA_INSTITUTION_AUTH_PARENT_VERIFY_TIMEOUT/);
});
await check("statistics explanation adds no tools, paper quotas or new result-limit options", () => {
  assert.equal(new Set(tools.map((tool) => tool.name)).size, tools.length);
  assert.equal(search.parameters.properties.resultLimit.enum.join(","), "40,100");
  for (const name of ["sidera_get_institution_papers_by_ids", "sidera_finalize_institution_evidence"]) {
    const tool = tools.find((item) => item.name === name);
    for (const value of Object.values(tool.parameters.properties)) assert.equal(value.maxItems, undefined);
  }
  assert.match(search.description, /distinctProviderCount.*not a percentage/);
  assert.match(search.description, /recordsAcceptedBeforeMergeAndDisplayLimit.*returnedCandidateCount/);
});

console.log(`PASS institution statistics extension contract: ${checks} checks; Rust production tests and native/model quality are separate gates`);
