import assert from "node:assert/strict";
import { describeSideraPiError } from "../src/lib/sideraPi.ts";

process.env.SIDERA_PI_TOOL_NONCE = "document-budget-fixture";
const { default: register } = await import("../src-tauri/resources/sidera_pi_paper_tools.ts");
const tools = new Map();
register({ registerTool(tool) { tools.set(tool.name, tool); } });
const checks = [];
const check = async (name, run) => { await run(); checks.push(name); };
const execute = async (name, params, result) => {
  const controller = new AbortController();
  let captured;
  const reply = await tools.get(name).execute("fixture-call", params, controller.signal, null, {
    ui: { editor(title, data) {
      assert.equal(title, "SIDERA_TOOL_BRIDGE_V1:document-budget-fixture");
      captured = JSON.parse(data);
      return Promise.resolve(JSON.stringify({ ok: true, result }));
    } },
  });
  assert.deepEqual(captured.params, params);
  assert.equal(reply.isError ?? false, false);
  return reply.details.result;
};

await check("document-schema-no-eight-fragment-or-six-citation-gate", () => {
  assert.equal(tools.get("sidera_get_document_segments_by_ids").parameters.properties.segmentIds.maxItems, undefined);
  assert.equal(tools.get("sidera_finalize_document_evidence").parameters.properties.references.maxItems, undefined);
  assert.equal(tools.get("sidera_search_document_segments").parameters.properties.limit.maximum, 100);
  // Existing paper policies are deliberately unchanged by the document repair.
  assert.equal(tools.get("sidera_get_papers_by_ids").parameters.properties.paperIds.maxItems, 6);
});

await check("actual-extension-passes-eight-plus-one-and-nine-in-one-request", async () => {
  for (const ids of [Array.from({ length: 8 }, (_, index) => `segment-${index}`), ["segment-8"], Array.from({ length: 9 }, (_, index) => `segment-${index}`)]) {
    const result = await execute("sidera_get_document_segments_by_ids", { segmentIds: ids }, {
      status: "read-complete", recoverable: false, segments: ids.map(segmentId => ({ segmentId, text: "fixture evidence" })),
      unreadSegmentIds: [], remainingBudget: { read: null, search: null, document: { textBytesRemaining: 32_000 } },
    });
    assert.equal(result.segments.length, ids.length);
    assert.equal(result.remainingBudget.read, null);
  }
});

await check("partial-text-budget-is-not-a-bridge-error-or-silent-complete-page", async () => {
  const result = await execute("sidera_get_document_segments_by_ids", { segmentIds: ["read", "unread"] }, {
    status: "document-text-budget-exhausted", recoverable: true, segments: [{ segmentId: "read", text: "read evidence" }],
    unreadSegmentIds: ["unread"], remainingBudget: { document: { scopeFullyRead: false, textBytesRemaining: 0 } },
  });
  assert.equal(result.recoverable, true);
  assert.deepEqual(result.unreadSegmentIds, ["unread"]);
  assert.equal(result.remainingBudget.document.scopeFullyRead, false);
});

await check("search-coverage-and-repeat-ids-survive-the-real-extension", async () => {
  const response = { hits: [{ segmentId: "same-passage" }], remainingBudget: {
    search: null, document: { scopeSegmentCount: 9, scopeFullyRead: false },
  } };
  const first = await execute("sidera_search_document_segments", { query: "current page", limit: 9 }, response);
  const second = await execute("sidera_search_document_segments", { query: "current page", limit: 9 }, response);
  assert.deepEqual(first.hits, second.hits);
  assert.equal(second.remainingBudget.document.scopeSegmentCount, 9);
});

await check("document-errors-do-not-prescribe-agent-connection-detection", () => {
  for (const code of ["SIDERA_DOCUMENT_AGENT_SEGMENT_LIMIT_EXCEEDED", "SIDERA_DOCUMENT_AGENT_TEXT_LIMIT_EXCEEDED",
    "SIDERA_DOCUMENT_AGENT_SEGMENT_NOT_SEARCHED", "SIDERA_DOCUMENT_AGENT_REFERENCE_NOT_READ",
    "SIDERA_DOCUMENT_AGENT_SCOPE_VIOLATION", "SIDERA_DOCUMENT_EVIDENCE_QUOTE_MISMATCH", "SIDERA_DOCUMENT_PARSER_TIMEOUT"]) {
    const message = describeSideraPiError(code);
    assert.doesNotMatch(message, /检测 Agent|模型服务连接失败/);
    assert.match(message, /文档|引用/);
  }
  assert.match(describeSideraPiError("ECONNRESET"), /模型服务连接失败/);
});

await check("document-bridge-cancellation-remains-active", async () => {
  const controller = new AbortController();
  const pending = tools.get("sidera_get_document_segments_by_ids").execute("cancel", { segmentIds: ["fixture"] },
    controller.signal, null, { ui: { editor() { return new Promise(() => {}); } } });
  const rejected = assert.rejects(pending, /SIDERA_TOOL_BRIDGE_ABORTED/);
  controller.abort();
  await rejected;
});

console.log(JSON.stringify({ status: "PASS", checks, checkCount: checks.length,
  scope: "actual TypeScript extension and error formatter; Rust behavior tested separately",
  provider: "NOT_RUN", native: "UNVERIFIED", gpu: "NOT_RUN" }, null, 2));
