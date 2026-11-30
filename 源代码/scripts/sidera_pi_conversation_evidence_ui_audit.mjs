import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { compile, find, plain } from "./sidera_frontend_continuity_fixture.mjs";
import { assertAssistantStreamGateWiring } from "./sidera_stream_gate_wiring_fixture.mjs";

const root = process.cwd();
const read = (file) => readFile(path.join(root, file), "utf8");
const [app, page, styles, markdown, bridge, focus, rust, rag, extension, packageText] = await Promise.all([
  read("src/App.tsx"),
  read("src/components/AgentDualBackgroundPage.tsx"),
  read("src/components/AgentDualBackgroundPage.css"),
  read("src/components/SideraMarkdown.tsx"),
  read("src/lib/sideraPi.ts"),
  read("src/lib/sideraFocus.ts"),
  read("src-tauri/src/sidera_pi_runtime.rs"),
  read("src-tauri/src/sidera_rag.rs"),
  read("src-tauri/resources/sidera_pi_paper_tools.ts"),
  read("package.json"),
]);
const pkg = JSON.parse(packageText);

assert.ok(focus.includes("type SideraConversationTurn"), "root turn contract is required");
assert.ok(app.includes("piConversationTurns"), "App must own the runtime conversation turns");
assert.ok(!page.includes("submittedPrompts"), "page-local submitted prompt history must be removed");
assert.ok(page.includes("visibleConversationTurns.map"), "turns must render in one ordered loop");
assert.ok(page.includes("sidera-user-record"), "user records must render inside each turn");
assert.ok(page.includes("<SideraMarkdown"), "assistant prose must use the safe Markdown renderer");

assert.equal(pkg.dependencies["react-markdown"], "10.1.0");
assert.equal(pkg.dependencies["remark-gfm"], "4.0.1");
assert.ok(markdown.includes("skipHtml"), "raw HTML must remain disabled");
assert.ok(markdown.includes("components={{"), "Markdown elements must be rendered through controlled components");
assert.ok(!markdown.includes("rehypeRaw"), "raw HTML plugins are forbidden");
assert.ok(markdown.includes("img: () => null"), "images must be suppressed");
assert.ok(markdown.includes("if (!safeHref)"), "unsafe links must be downgraded to text");
assert.ok(styles.includes("clamp(560px, 42vw, 760px)"), "reading preset width must be locked");
assert.ok(styles.includes("min(56vh, 580px)"), "reading history height must be locked");
assert.ok(!page.includes("agent-dual-dialog__resize-handle"), "custom resize handle must be removed");
assert.ok(!page.includes("research-agent:sidera-dialog-layout:v1"), "obsolete layout preferences must not be read");
assert.ok(!page.includes("SideraDialogLayoutPreference"), "obsolete layout preference types must be removed");
// Execute the current production handler. Its disclosure abstraction may change
// names without changing the required behavior; a source substring cannot prove
// that a valid submission opens the panel or that blocked submissions stay put.
const { node: submitDeclaration, tree: submitTree } = find(page, node =>
  ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "submitPrompt");
const submitHandler = submitDeclaration.initializer.getText(submitTree);
function submissionFixture(overrides = {}) {
  const state = { disclosure: [], submitted: [], drafts: [], focusReleased: 0, exploreExited: 0, contexts: [] };
  const scope = { label: "synthetic page 2", workspaceKey: "synthetic-project" };
  const values = {
    draft: "  Assistant-only test question.  ", conversationGenerating: false, conversationLoading: false,
    researchScopeRestoreIssue: null, researchContext: scope, preferredMode: "theory", exploreTheory: true,
    focusPresentation: { synthetic: true },
    requestDialogCollapsed: (...args) => { state.disclosure.push(args); return Promise.resolve(true); },
    releaseFocus: () => { state.focusReleased++; },
    agentResearchPromptContext: context => { state.contexts.push(context); return { readingContext: "synthetic-scope" }; },
    setDraft: value => { state.drafts.push(value); },
    onPromptSubmit: event => { state.submitted.push(plain(event)); },
    beginTheoryExploreExit: () => { state.exploreExited++; },
    ...overrides,
  };
  return { state, scope, run: compile(`exports.run = ${submitHandler};`, values).api.run };
}
let submissionBehaviorChecks = 0;
for (const preferredMode of ["theory", "immersive"]) {
  const fixture = submissionFixture({ preferredMode }); fixture.run();
  assert.deepEqual(fixture.state.disclosure, [[false, true]], "a valid submission must restore the reading panel exactly once");
  assert.equal(fixture.state.submitted.length, 1, "one user action must submit only once");
  assert.equal(fixture.state.submitted[0].text, "Assistant-only test question.");
  assert.equal(fixture.state.submitted[0].researchScopeLabel, fixture.scope.label);
  assert.equal(fixture.state.submitted[0].researchWorkspaceKey, fixture.scope.workspaceKey);
  assert.equal(fixture.state.contexts[0], fixture.scope, "submission must retain the selected scope");
  assert.deepEqual(fixture.state.drafts, [""]);
  assert.equal(fixture.state.focusReleased, 1);
  assert.equal(fixture.state.exploreExited, preferredMode === "theory" ? 1 : 0);
  submissionBehaviorChecks++;
}
for (const blocked of [{ draft: "   " }, { conversationGenerating: true }, { conversationLoading: true },
  { researchScopeRestoreIssue: "Synthetic invalid scope" }]) {
  const fixture = submissionFixture(blocked); fixture.run();
  assert.deepEqual(fixture.state.disclosure, [], "a blocked submission must not change panel state");
  assert.deepEqual(fixture.state.submitted, [], "a blocked submission must not send a question");
  assert.deepEqual(fixture.state.drafts, [], "a blocked submission must preserve the draft");
  assert.equal(fixture.state.focusReleased, 0);
  submissionBehaviorChecks++;
}
console.log(JSON.stringify({ check: "production submitPrompt behavior", status: "PASS",
  checks: submissionBehaviorChecks, fullEvidenceUiAudit: "PENDING_REMAINING_ASSERTIONS" }));
assert.ok(page.includes("rows={1}"), "the conversation composer must use a one-row baseline");

assert.ok(extension.includes('"sidera_get_library_overview"'), "overview tool must be registered");
assert.ok(rag.includes("OVERVIEW_TOOL"), "overview tool must be in the Rust whitelist");
assert.ok(rag.includes("SQLITE_OPEN_READ_ONLY"), "library overview must use the read-only database path");
assert.ok(rag.includes("COUNT(DISTINCT field)"), "overview must count fields directly");
assert.ok(rust.includes('"type": "steer"'), "read evidence must trigger the internal evidence steer");
assert.ok(rust.includes("steer_sent"), "the evidence steer must be turn-bounded");
assertAssistantStreamGateWiring(rust);
assert.ok(rust.includes("SideraAssistantStreamGate"), "tool-process prose must use the event-driven stream gate");
assert.ok(rust.includes("evidence_gate_status"), "turn completion must expose the evidence gate");
assert.ok(bridge.includes('"reading-library-overview"'), "frontend must expose the safe overview stage");
assert.ok(bridge.includes("SideraEvidenceGateStatus"), "frontend gate status contract is required");

console.log(JSON.stringify({
  status: "PASS",
  conversation: "root-owned-turns",
  markdown: "safe-gfm",
  dialog: ["collapsed-composer", "fixed-reading"],
  submissionBehavior: { status: "PASS", checks: submissionBehaviorChecks, source: "actual production submitPrompt" },
  streamGateWiring: "source-contract-only; production Rust message-update behavior requires the bridge tests",
  overviewTool: "read-only-project-scoped",
  evidenceGate: "event-gate-steer-finalize",
}, null, 2));
