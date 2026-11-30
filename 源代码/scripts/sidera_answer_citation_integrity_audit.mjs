import assert from "node:assert/strict";
import { compile, read, plain } from "./sidera_frontend_continuity_fixture.mjs";

const { PiConversationRuntimes, answerCitationMarkersMatch } = compile(await read("src/lib/piConversationRuntime.ts")).api;
const results = [];
function check(name, work) {
  try { work(); results.push({ name, passed: true }); }
  catch (error) { results.push({ name, passed: false, detail: String(error.stack || error) }); }
}
const ref = (index, entityId = `anchor-${index}`) => ({
  kind: "document-anchor", entityId, citationIndex: index, mentionOrder: index - 1,
  role: "cited", relationSummary: "synthetic evidence", paperId: "paper", documentVersionId: "version", pageIndex: 1,
});
const refs = Array.from({ length: 8 }, (_, i) => ref(i + 1));

check("native missing ninth marker cannot pass an eight-reference map", () => {
  assert.equal(answerCitationMarkersMatch("事实 [[1]]。图示 [[9]]。", refs), false);
});
check("single, doubled and adjacent markers use their explicit numbers without reordering", () => {
  assert.equal(answerCitationMarkersMatch("结论 [11]，另一结论 [[3]][11]。", [ref(3), ref(11)]), true);
  assert.equal(answerCitationMarkersMatch("结论 [3][9]。", [ref(3)]), false);
});
check("duplicate citation numbers are ambiguous even when both anchors were read", () => {
  assert.equal(answerCitationMarkersMatch("事实 [1]。", [ref(1, "left"), ref(1, "right")]), false);
});
check("code, index expressions, escaped brackets and markdown links are not citation quotas", () => {
  const text = "事实 [1]，array[99]，`[[99]]`，\\[99]，[99](https://example.invalid).\n"
    + "```js\nconst a = [99];\n```\n~~~text\n[[99]]\n~~~\n[99]: https://example.invalid\n";
  assert.equal(answerCitationMarkersMatch(text, [ref(1)]), true);
});
check("repeated citations, sparse numbering and unused finalized evidence remain allowed", () => {
  assert.equal(answerCitationMarkersMatch("重复 [7] [7]。", [ref(7), ref(19)]), true);
  assert.equal(answerCitationMarkersMatch("材料不足，无法确定。", [ref(7)]), true);
});
check("ordinary answers without a structured evidence map are unchanged", () => {
  assert.equal(answerCitationMarkersMatch("数组 [99]，原文示例 [[123]]。", []), true);
});

function fixture() {
  const runtimes = new PiConversationRuntimes();
  const make = id => {
    const owner = { workspaceKey: "workspace", databaseDir: "D:/fixture", projectId: "project", conversationId: id };
    const entry = runtimes.ensure(owner, { id, projectId: "project", title: id }, []);
    runtimes.begin(entry, { id: `${id}-turn`, submittedAtMs: 1, userText: `${id} original question`,
      assistant: { id: `${id}-turn`, status: "streaming", markdown: "", entityRefs: [] } });
    runtimes.accept({ type: "turn-start", sequence: 1, revision: 1, sessionId: id, messageId: `${id}-turn` });
    return entry;
  };
  const a = make("A"), b = make("B");
  const emit = (type, sequence, rest = {}) => runtimes.accept({ type, sequence, revision: 1,
    sessionId: "A", messageId: "A-turn", ...rest });
  const complete = () => emit("turn-complete", 4, { entityRefs: refs, citationStatus: "verified", evidenceGateStatus: "evidence-verified" });
  return { runtimes, a, b, emit, complete };
}
check("production completion keeps raw answer but disables a phantom citation map", () => {
  const f = fixture();
  f.emit("assistant-delta", 2, { delta: "原文事实 [[1]]，错误编号 [[9]]。" });
  const before = f.a.turns[0]; f.complete();
  const saved = plain(f.a.turns[0]);
  assert.equal(saved.userText, before.userText);
  assert.equal(saved.assistant.markdown, before.assistant.markdown);
  assert.equal(saved.assistant.status, "complete");
  assert.equal(saved.assistant.citationStatus, "unverified");
  assert.equal(saved.assistant.evidenceGateStatus, "invalid");
  assert.deepEqual(saved.assistant.entityRefs, []);
  assert.match(f.a.error, /引用编号/);
  assert.equal(f.a.active, null);
  assert.equal(f.b.active.messageId, "B-turn");
  assert.equal(f.b.error, "");
});
check("production completion preserves a valid explicit map and exact anchors", () => {
  const f = fixture(); f.emit("assistant-delta", 2, { delta: "事实 [[8]]、[1]。" }); f.complete();
  assert.deepEqual(plain(f.a.turns[0].assistant.entityRefs), refs);
  assert.equal(f.a.turns[0].assistant.evidenceGateStatus, "evidence-verified");
  assert.equal(f.a.error, "");
});
check("validation uses the final replacement rather than retracted streamed text", () => {
  const f = fixture(); f.emit("assistant-delta", 2, { delta: "临时 [[9]]。" });
  f.emit("assistant-replace", 3, { markdown: "最终 [1]。" }); f.complete();
  assert.equal(f.a.turns[0].assistant.citationStatus, "verified");
  assert.equal(f.a.turns[0].assistant.markdown, "最终 [1]。");
});
check("a late completion cannot resurrect a completed bad map or alter B", () => {
  const f = fixture(); f.emit("assistant-delta", 2, { delta: "错误 [[9]]。" }); f.complete();
  const before = plain(f.a.turns);
  assert.equal(f.emit("turn-complete", 5, { entityRefs: refs, citationStatus: "verified", evidenceGateStatus: "evidence-verified" }), undefined);
  assert.deepEqual(plain(f.a.turns), before);
  assert.equal(f.b.active.messageId, "B-turn");
});

console.log(JSON.stringify({ passed: results.filter(r => r.passed).length,
  failed: results.filter(r => !r.passed).length, results }, null, 2));
if (results.some(r => !r.passed)) process.exitCode = 1;
