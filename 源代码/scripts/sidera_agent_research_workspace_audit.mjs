import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import ts from "typescript";
import { compile, find } from "./sidera_frontend_continuity_fixture.mjs";
import { agentResearchWorkspaceKey, emptyAgentToolWorkspace, openAgentTool, openAgentPaper,
  focusAgentHotspot, closeAgentTools, rememberAgentReaderView, isAgentResearchContextCurrent, agentResearchPromptContext } from "../src/lib/agentResearchWorkspace.ts";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const app = read("src/App.tsx"), agent = read("src/components/AgentDualBackgroundPage.tsx");
const tools = read("src/components/AgentResearchTools.tsx"), reader = read("src/components/AgentResearchReader.tsx");
const shell = read("src/components/DocumentReaderShell.tsx"), css = read("src/components/agentResearchWorkspace.css");
const runtime = read("src-tauri/src/sidera_pi_runtime.rs"), rag = read("src-tauri/src/sidera_rag.rs");
const scope = read("src-tauri/src/sidera_research_context.rs");
const checks = [];
const check = (name, body) => { body(); checks.push(name); };
const key = agentResearchWorkspaceKey("D:/library", "project");

check("hidden-by-default-independent-return-state", () => {
  const first = emptyAgentToolWorkspace(), second = emptyAgentToolWorkspace();
  assert.equal(first.open, false); assert.equal(first.reader, null);
  first.hotspot.focusId = "modified";
  assert.equal(second.hotspot.focusId, "");
});
check("open-close-reopen-preserves-lightweight-selection-not-renderers", () => {
  const original = focusAgentHotspot(emptyAgentToolWorkspace(), "h1");
  original.hotspot.page = 3; original.hotspot.query = "quantum";
  const reading = openAgentPaper(original, { paperId: "p1", versionId: "v1" });
  const closed = closeAgentTools({ ...reading, expanded: true });
  assert.equal(closed.open, false); assert.equal(closed.expanded, false);
  assert.deepEqual(closed.reader, reading.reader); assert.equal(closed.hotspot.page, 3);
  const restored = openAgentTool(closed, "hotspots");
  assert.equal(restored.hotspot.query, "quantum"); assert.equal(restored.hotspot.page, 3);
  const next = focusAgentHotspot(restored, "h2");
  assert.equal(next.hotspot.page, 0); assert.equal(next.hotspot.selectedPaperId, "");
  assert.ok(next.hotspotRequest.nonce > original.hotspotRequest.nonce);
  assert.match(tools, /onFocusRequestHandled/);
  const view = { documentVersionId: "v1", pageNumber: 7, scrollOffset: 1300, scale: 1.2, updatedAtMs: 1 };
  const remembered = rememberAgentReaderView(reading, reading.reader.nonce, view);
  assert.equal(closeAgentTools(remembered).reader.view.pageNumber, 7);
  assert.equal(rememberAgentReaderView(remembered, reading.reader.nonce + 1, view), remembered);
  assert.equal(rememberAgentReaderView(remembered, reading.reader.nonce, { ...view, pageNumber: NaN }), remembered);
  view.pageNumber = 1;
  assert.equal(remembered.reader.view.pageNumber, 7);
  assert.match(reader, /initialReaderState=/);
  assert.match(reader, /!request\.anchorConsumed/);
  assert.match(shell, /readerStateChangeRef\.current\?\./);
});
check("workspace-and-snapshot-authority", () => {
  assert.equal(key, agentResearchWorkspaceKey(" d:\\LIBRARY\\ ", "project"));
  const hotspot = { kind: "hotspot", workspaceKey: key, label: "selected", snapshotId: "s", hotspotId: "h" };
  assert.equal(isAgentResearchContextCurrent(hotspot, key, "s"), true);
  assert.equal(isAgentResearchContextCurrent(hotspot, key, "new"), false);
  assert.equal(isAgentResearchContextCurrent(hotspot, agentResearchWorkspaceKey("D:/other", "project"), "s"), false);
  assert.equal(isAgentResearchContextCurrent(hotspot, agentResearchWorkspaceKey("D:/library", "other"), "s"), false);
});
check("one-explicit-scope-no-client-membership-authority", () => {
  assert.deepEqual(agentResearchPromptContext(null), {});
  assert.deepEqual(agentResearchPromptContext({ kind: "hotspot", snapshotId: "s", hotspotId: "h", workspaceKey: key, label: "private label" }),
    { researchContext: { kind: "hotspot", snapshotId: "s", hotspotId: "h" } });
  assert.deepEqual(agentResearchPromptContext({ kind: "paper", paperId: "p", workspaceKey: key, label: "paper" }),
    { researchContext: { kind: "paper", paperId: "p" } });
  assert.match(runtime, /usize::from\(input\.reading_context\.is_some\(\)\) \+ usize::from\(input\.research_context\.is_some\(\)\) \+ usize::from\(input\.institution_context\.is_some\(\)\) > 1/,
    "the host rejects every combination of two or more reading/local/online contexts");
  assert.match(scope, /deny_unknown_fields/);
});
check("submitted-document-scope-is-a-deep-copy", () => {
  const document = { kind: "document", workspaceKey: key, label: "selection", readingContext: {
    kind: "selected-anchor", paperId: "p", documentVersionId: "v", pageIndex: 1,
    anchor: { id: "a", documentVersionId: "v", documentSha256: "hash", pageIndex: 1, pageLabel: "2",
      sourceKind: "native", startOffsetUtf16: 0, endOffsetUtf16: 4, quote: "text", quoteSha256: "q", prefix: "", suffix: "",
      rects: [{ x: 0, y: 0, width: 0.2, height: 0.1 }] } } };
  const sent = agentResearchPromptContext(document);
  document.readingContext.anchor.quote = "changed"; document.readingContext.anchor.rects[0].x = 1;
  assert.equal(sent.readingContext.anchor.quote, "text"); assert.equal(sent.readingContext.anchor.rects[0].x, 0);
  assert.equal(sent.researchContext, undefined);
});
check("tools-use-main-conversation-never-create-a-second-composer", () => {
  for (const source of [tools, reader]) assert.doesNotMatch(source, /submitSideraPiPrompt|createSideraConversation|<textarea|<AgentDualBackgroundPage/);
  assert.match(shell, /presentation === "agent-tool".*onUseResearchScope\?\.\(scope\); return;/);
  assert.match(shell, /presentation === "standalone" && agentOpen && agentScope/);
  assert.match(reader, /presentation="agent-tool" onUseResearchScope=/);
  assert.doesNotMatch(reader, /onAskEvidence=/);
  assert.match(app, /researchContext: event\.researchContext/);
});
check("single-heavy-tool-and-background-handoff", () => {
  assert.match(agent, /!backgroundSuspended && mountedMode === "immersive"/);
  assert.match(agent, /!backgroundSuspended && mountedMode === "theory"/);
  assert.match(agent, /mountedMode && toolWorkspaceOpen \? <p role="status">.*切换研究工具/);
  assert.match(agent, /\(!mountedMode \|\| retainToolPanel\) && toolPanel\?\./);
  assert.match(agent, /toolWorkspaceOpen && \(!narrowTools \|\| toolView === "tool"\)/);
  assert.match(tools, /state\.tool === "hotspots" \?/);
  assert.match(tools, /lazy\(\(\) => import\("\.\/GalaxyResultBrowser"\)/);
  assert.match(tools, /lazy\(\(\) => import\("\.\/AgentResearchReader"\)/);
});
check("narrow-view-expansion-escape-and-explicit-citation-intents", () => {
  assert.match(css, /width: 400px/); assert.match(css, /@media \(max-width: 1279px\)/);
  assert.match(agent, /toolWorkspaceExpanded.*onExitToolExpanded/s);
  assert.match(agent, /document\.querySelector\('\[role="dialog"\]\[aria-modal="true"\]'\)/);
  assert.match(agent, /\[toolWorkspaceOpen, toolIntentNonce\]/);
  assert.match(app, /focusAgentHotspot\(value, hotspotId\)/);
  assert.match(reader, /request\.anchor\?\.documentVersionId === versionId/);
});
check("tools-left-conversation-right-with-history-and-responsive-expansion", () => {
  // Production CSS declarations and resulting geometry, not a rendered-pixel claim.
  const tree = postcss.parse(css);
  const declarations = (selector, media = null) => {
    const result = {};
    tree.walkRules((node) => {
      const parentMedia = node.parent.type === "atrule" && node.parent.name === "media" ? node.parent.params : null;
      if (node.selector !== selector || parentMedia !== media) return;
      node.walkDecls((decl) => { result[decl.prop] = decl.value; });
    });
    return result;
  };
  const workspaceSelector = ".agent-research-workspace";
  const dialogSelector = '.agent-dual-page[data-tool-workspace="true"] .agent-dual-dialog';
  const historySelector = '.agent-dual-page[data-tool-workspace="true"] .agent-conversation-drawer';
  const expandedSelector = '.agent-dual-page[data-tool-expanded="true"] .agent-research-workspace';
  const workspace = declarations(workspaceSelector);
  const dialog = declarations(dialogSelector), history = declarations(historySelector);
  const inset = workspace.inset.split(/\s+/).map((value) => Number.parseFloat(value));
  assert.deepEqual(inset, [58, 432, 16, 16]);
  for (const panel of [dialog, history]) {
    assert.equal(panel.left, "auto"); assert.equal(panel.right, "16px");
    assert.equal(panel.width, "400px"); assert.equal(panel.transform, "none");
  }
  for (const width of [1280, 1360, 1920, 2560]) {
    const tool = { left: inset[3], right: width - inset[1] };
    const conversation = { left: width - Number.parseFloat(dialog.right) - Number.parseFloat(dialog.width), right: width - Number.parseFloat(dialog.right) };
    assert.equal(conversation.left - tool.right, 16);
    assert.equal(conversation.right - conversation.left, 400);
    assert.equal(tool.right - tool.left, width - 448);
    assert.ok(tool.left < tool.right && tool.right < conversation.left);
  }
  assert.equal(declarations(expandedSelector).right, "16px");
  assert.equal(declarations('.agent-dual-page[data-tool-expanded="true"] .agent-dual-dialog').visibility, "hidden");
  const narrow = "(max-width: 1279px)";
  for (const selector of [workspaceSelector, dialogSelector, historySelector]) assert.equal(declarations(selector, narrow).inset, "84px 12px 12px");
  assert.equal(declarations(dialogSelector, narrow).width, "auto");
  assert.equal(declarations(historySelector, narrow).width, "auto");
  assert.equal(declarations(expandedSelector, narrow).right, "12px");
  assert.equal(declarations('.agent-dual-page[data-tool-workspace="true"][data-tool-view="tool"] .agent-dual-dialog', narrow).visibility, "hidden");
});
check("scope-is-transient-invalidation-and-async-library-epoch", () => {
  assert.doesNotMatch(read("src/lib/sideraConversations.ts"), /researchScopeLabel|researchContext/);
  assert.doesNotMatch(read("src/lib/agentResearchWorkspace.ts"), /localStorage|invoke\(/);
  // Execute the actual production predicate, rather than counting copies of a
  // former one-line guard (combined guards now also fence runtime and turn ID).
  const { node, tree } = find(app, value => ts.isVariableDeclaration(value)
    && value.name.getText() === "submissionIsCurrent");
  const state = { submittedWorkspaceEpoch: 1, agentWorkspaceEpoch: { current: 1 },
    workspaceKey: key, currentAgentWorkspaceKey: { current: key }, event: { researchWorkspaceKey: key } };
  const current = compile(`export const current = ${node.initializer.getText(tree)};`, state).api.current;
  assert.equal(current(), true);
  state.agentWorkspaceEpoch.current = 2; assert.equal(current(), false); state.agentWorkspaceEpoch.current = 1;
  state.currentAgentWorkspaceKey.current = "foreign-library"; assert.equal(current(), false);
  state.currentAgentWorkspaceKey.current = key;
  state.event.researchWorkspaceKey = "foreign-project"; assert.equal(current(), false);
  delete state.event.researchWorkspaceKey; assert.equal(current(), true);

  const guard = find(app, value => ts.isIfStatement(value)
    && value.expression.getText().includes("!submissionIsCurrent()")
    && value.expression.getText().includes("!piRuntimesRef.current.has(entry)")
    && value.expression.getText().includes("entry.active?.messageId !== messageId"));
  const entry = { active: { messageId: "current-turn" } }, instances = new Set([entry]);
  const blocked = compile(`export const blocked = () => (${guard.node.expression.getText(guard.tree)});`, {
    submissionIsCurrent: current, entry, messageId: "current-turn", piRuntimesRef: { current: { has: value => instances.has(value) } },
  }).api.blocked;
  assert.equal(blocked(), false);
  entry.active.messageId = "replaced-turn"; assert.equal(blocked(), true); entry.active.messageId = "current-turn";
  instances.delete(entry); assert.equal(blocked(), true); instances.add(entry);
  state.agentWorkspaceEpoch.current = 2; assert.equal(blocked(), true);
});
check("runtime-scope-memory-is-owned-by-library-project-and-conversation", () => {
  const { AgentWorkspaceMemory } = compile(read("src/lib/agentWorkspaceMemory.ts")).api;
  const memory = new AgentWorkspaceMemory();
  const otherLibrary = agentResearchWorkspaceKey("D:/other", "project");
  const otherProject = agentResearchWorkspaceKey("D:/library", "other-project");
  memory.rememberScope(key, "A", { workspaceKey: key, kind: "paper", paperId: "paper-A", label: "A" });
  memory.writeDraft(key, "A", "keep exact A draft");
  memory.rememberScope(key, "B", { workspaceKey: key, kind: "paper", paperId: "paper-B", label: "B" });
  assert.equal(memory.scope(key, "A").paperId, "paper-A");
  assert.equal(memory.scope(key, "B").paperId, "paper-B");
  assert.equal(memory.scope(otherLibrary, "A"), null);
  assert.equal(memory.scope(otherProject, "A"), null);
  assert.equal(memory.draft(otherLibrary, "A"), "");
  assert.equal(memory.draft(key, "A"), "keep exact A draft");
  const restarted = new AgentWorkspaceMemory();
  assert.equal(restarted.scope(key, "A"), null); assert.equal(restarted.draft(key, "A"), "");
});
check("metadata-only-capability-and-evidence-boundary-contracts", () => {
  assert.match(runtime, /!turn\.allowed_tools\.contains\(tool\)/);
  assert.match(runtime, /filter\(\|tool\| rag_turn\.allows_tool\(tool\)\)/);
  assert.match(rag, /\[SEARCH_TOOL, READ_TOOL, FINALIZE_TOOL, OVERVIEW_TOOL\]\.contains/);
  assert.match(rag, /scope\.authorize_read\(&ids, &turn\.read_ids\)/);
  assert.match(scope, /already_read\.union\(&requested\)\.count\(\) > 6/);
  assert.match(rag, /\|\| !turn\.read_ids\.contains\(&paper_id\)/);
  assert.match(rag, /scope\.allowed_ids\.contains\(query\)/);
  assert.match(rag, /AND \(\?6 IS NULL OR m\.hotspot_id=\?6\) AND \(\?7 IS NULL OR m\.paper_id=\?7\)/);
  assert.match(runtime, /Metadata and abstracts only, not full text/);
  const harness = read("src-tauri/conversation-store-test-harness/src/lib.rs");
  assert.match(harness, /src\/sidera_research_context\.rs/);
  assert.match(harness, /src\/sidera_rag\.rs/);
  assert.match(harness, /Embedding execution is forbidden in this policy-only test harness/);
  assert.doesNotMatch(read("src-tauri/conversation-store-test-harness/Cargo.toml"), /tauri-plugin|tauri\s*=/);
});

console.log(JSON.stringify({ status: "PASS", checks, groups: checks.length,
  method: "pure-state-behavior-and-source-wiring-contracts", nativeUI: "UNVERIFIED", rustExecution: "UNVERIFIED", realProvider: "NOT RUN" }, null, 2));
