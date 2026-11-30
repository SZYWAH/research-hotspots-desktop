import assert from "node:assert/strict";
import ts from "typescript";
import { compile, read, plain, hooks, deferred, settle, elementWhere } from "./sidera_frontend_continuity_fixture.mjs";

const results = [];
async function check(name, work) {
  try { await work(); results.push({ name, passed: true }); }
  catch (error) { results.push({ name, passed: false, detail: String(error.stack || error) }); }
}
const app = await read("src/App.tsx");
const appTree = ts.createSourceFile("App.tsx", app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const functions = new Map();
let listener;
function visit(node) {
  if (ts.isVariableStatement(node)) for (const declaration of node.declarationList.declarations) {
    if (ts.isIdentifier(declaration.name)) functions.set(declaration.name.text, node.getText(appTree));
  }
  if (ts.isCallExpression(node) && node.expression.getText(appTree) === "useEffect"
    && node.arguments[0]?.getText(appTree).includes("listenSideraPiEvents((event)")) listener = node.arguments[0].getText(appTree);
  ts.forEachChild(node, visit);
}
visit(appTree);
assert.ok(listener, "actual production event subscription exists");
const { PiConversationRuntimes } = compile(await read("src/lib/piConversationRuntime.ts")).api;
const { AgentWorkspaceMemory, validateRememberedResearchScope } = compile(await read("src/lib/agentWorkspaceMemory.ts")).api;
const conversations = compile(await read("src/lib/sideraConversations.ts"), {}, {
  "@tauri-apps/api/core": { isTauri: () => true, invoke: () => { throw new Error("Unmocked desktop invoke"); } },
}).api;
const summary = id => ({ id, projectId: "project", title: id, status: "active", provider: "mock",
  model: "mock", contextAvailable: true, turnCount: 0, createdAtMs: 1, updatedAtMs: 1, lastOpenedAtMs: 1 });
const turn = id => ({ id, submittedAtMs: 1, userText: id,
  assistant: { id, status: "streaming", markdown: "", entityRefs: [] } });
const scope = { workspaceKey: "workspace", kind: "institution", label: "saved abstracts", institutionContext: { institutionId: "whu" } };

function fixture() {
  const state = { turns: [], error: "", generating: false, approval: null, activities: {}, scope: null,
    writes: [], aborts: [], stops: [], stopOwners: [], starts: [], submits: [], notices: [], statsRequests: [], handler: null };
  const values = {
    PiConversationRuntimes, useCallback: fn => fn, isDesktopRuntime: () => true,
    agentWorkspaceMemoryRef: { current: new AgentWorkspaceMemory() }, validateRememberedResearchScope,
    withDocumentReadingDeadline: work => work(),
    getPapersByIds: async () => [], getV20HotspotSnapshot: async () => null,
    documentReaderComposition: { service: { loadManifest: async () => { throw new Error("No document fixture"); } } },
    setAgentScopeRestoreIssue: value => { state.scopeIssue = value; },
    settings: { provider: "mock", model: "mock", baseUrl: "https://unused.invalid", useEnvKey: false, sideraCacheRetention: "auto" },
    activeProject: { id: "project" }, piDatabaseDir: "D:/fixture-library", agentWorkspaceKey: "workspace",
    currentAgentWorkspaceKey: { current: "workspace" }, agentWorkspaceEpoch: { current: 1 },
    piRuntimesRef: { current: new PiConversationRuntimes() }, piSessionRef: { current: null },
    piActiveConversationRef: { current: null }, piActiveTurnRef: { current: null },
    piConversationTurnsRef: { current: [] }, piPendingCheckpointIdsRef: { current: new Set() },
    piCheckpointTimerRef: { current: 0 }, piAgentActivityTimerRef: { current: 0 },
    piTurnSettledWaitersRef: { current: new Map() }, piPersistQueueRef: { current: Promise.resolve() },
    piRuntimeResetRef: { current: Promise.resolve() }, agentResearchContextRef: { current: null },
    agentReadingConversationRevisionRef: { current: 0 }, piConversationNavigationRequestRef: { current: 0 },
    piConversationScopeRevisionRef: { current: 0 }, activeViewRef: { current: "agent" },
    window: { clearTimeout() {}, setTimeout: () => 1,
      confirm() { throw new Error("Ordinary navigation must not ask to stop A"); } },
    setPiConversationTurns: value => { state.turns = value; },
    setPiGenerating: value => { state.generating = value; },
    setPiConversationError: value => { state.error = value; },
    setPiToolApproval: value => { state.approval = value; }, setPiSessionStats() {},
    setPiActiveConversation() {}, setPiConversationLoading() {}, setPiConversations() {},
    setPiConversationActivities: update => { state.activities = typeof update === "function" ? update(state.activities) : update; },
    setAgentResearchContext: value => { state.scope = value; values.agentResearchContextRef.current = value; },
    setAgentReadingDraftIntent() {}, setAgentTools() {}, setPiAgentTerminalActivity() {},
    publishPiAgentTerminalActivity() {}, showNotice: (...args) => state.notices.push(args),
    adoptAgentToolsForConversation() {}, describeSideraPiError: error => String(error.message || error),
    conversationTurnsFromSnapshot: conversations.conversationTurnsFromSnapshot,
    upsertSideraConversationTurn: async input => { state.writes.push(plain(input)); },
    listSideraConversations: async () => [summary("A"), summary("B")],
    getSideraPiStatus: async () => ({ supportsBackgroundSessions: true }),
    getSideraPiSessionStats: async id => { state.statsRequests.push(id); return { sessionId: id }; },
    startSideraPiSession: async input => { state.starts.push(plain(input)); return { sessionId: input.conversationId,
      provider: "mock", model: "mock", packageVersion: "0.82.1" }; },
    submitSideraPiPrompt: async input => { state.submits.push(plain(input)); },
    abortSideraPiTurn: async input => { state.aborts.push(plain(input)); },
    stopSideraPiSession: async (id, owner) => { state.stops.push(id); state.stopOwners.push(owner); },
    listenSideraPiEvents: async handler => { state.handler = handler; return () => {}; },
  };
  const names = ["restoreAgentResearchScope", "chooseAgentResearchContext", "replacePiConversationTurns", "syncPiConversationRuntime", "applyPiConversationSnapshot",
    "refreshPiConversationList", "persistPiTurn", "flushPiTurnCheckpoints", "checkpointPiTurn",
    "updatePiConversationTurn", "notifyPiTurnSettled", "resetPiConversationRuntimes", "submitSideraPrompt",
    "stopSideraGeneration", "preparePiConversationChange", "beginPiConversationNavigation", "openPiConversationById"];
  const code = names.map(name => { assert.ok(functions.has(name), name); return `export ${functions.get(name)}`; }).join("\n")
    + `\nexport const installEvents = ${listener};`;
  const { api, context } = compile(code, values);
  api.installEvents();
  const snapshot = id => ({ conversation: summary(id), turns: [] });
  context.openSideraConversation = async input => snapshot(input.conversationId);
  const open = id => api.applyPiConversationSnapshot(snapshot(id));
  const entry = id => values.piRuntimesRef.current.get("workspace", id);
  const begin = (id, message) => { if (!entry(id)) open(id); values.piRuntimesRef.current.begin(entry(id), turn(message));
    api.syncPiConversationRuntime(entry(id)); };
  const emit = event => state.handler(event);
  return { state, values, context, api, open, entry, begin, emit, snapshot };
}

await check("ordinary history navigation does not confirm, abort or stop A", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1");
  await f.api.openPiConversationById("B");
  assert.equal(f.values.piActiveConversationRef.current.id, "B");
  assert.equal(f.entry("A").active.messageId, "a1");
  assert.equal(f.state.generating, false);
  assert.deepEqual(f.state.aborts, []); assert.deepEqual(f.state.stops, []);
});
await check("A deltas while B is visible persist to A, not the active screen", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1");
  f.emit({ type: "turn-start", sequence: 1, revision: 1, sessionId: "A", messageId: "a1" });
  f.open("B");
  f.emit({ type: "assistant-delta", sequence: 2, revision: 1, sessionId: "A", messageId: "a1", delta: "owned by A" });
  await f.api.flushPiTurnCheckpoints();
  assert.equal(f.state.turns.length, 0);
  assert.equal(f.state.generating, false);
  assert.equal(f.state.writes.at(-1).conversationId, "A");
  assert.equal(f.state.writes.at(-1).assistantMarkdown, "owned by A");
  assert.equal(f.state.writes.at(-1).databaseDir, "D:/fixture-library");
});
await check("returning to A restores its live text and running state, not a stale DB snapshot", () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); f.open("B");
  f.emit({ type: "turn-start", sequence: 1, revision: 1, sessionId: "A", messageId: "a1" });
  f.emit({ type: "assistant-delta", sequence: 2, revision: 1, sessionId: "A", messageId: "a1", delta: "latest" });
  f.open("A");
  assert.equal(f.state.turns[0].assistant.markdown, "latest"); assert.equal(f.state.generating, true);
});
await check("A completion retains its exact citations while B keeps generating", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); f.open("B"); f.begin("B", "b1");
  f.emit({ type: "turn-start", sequence: 1, revision: 1, sessionId: "A", messageId: "a1" });
  f.emit({ type: "turn-start", sequence: 2, revision: 1, sessionId: "B", messageId: "b1" });
  const refs = [{ kind: "institution-abstract", entityId: "exact-a", citationIndex: 1, mentionOrder: 1, role: "cited", relationSummary: "A only" }];
  f.emit({ type: "turn-complete", sequence: 3, revision: 1, sessionId: "A", messageId: "a1", entityRefs: refs, citationStatus: "verified" });
  await settle(); await f.api.flushPiTurnCheckpoints();
  assert.equal(f.entry("A").activity, "complete"); assert.equal(f.entry("B").active.messageId, "b1");
  assert.equal(f.state.generating, true); assert.equal(f.state.turns[0].id, "b1");
  assert.deepEqual(plain(f.entry("A").turns[0].assistant.entityRefs), refs);
  assert.deepEqual(plain(f.entry("B").turns[0].assistant.entityRefs), []);
  assert.equal(f.state.writes.at(-1).conversationId, "A");
  assert.deepEqual(f.state.statsRequests, ["A"]);
});
await check("B submission starts B without stopping the already-running A", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); f.open("B");
  await f.api.submitSideraPrompt({ text: "B question", submittedAtMs: 2, researchWorkspaceKey: "workspace" });
  assert.equal(f.state.starts.length, 1); assert.equal(f.state.starts[0].conversationId, "B");
  assert.equal(f.state.submits[0].sessionId, "B"); assert.equal(f.entry("A").active.messageId, "a1");
  assert.deepEqual(f.state.stops, []); assert.deepEqual(f.state.aborts, []);
});

await check("A citation mismatch is saved unverified without changing B or rewriting the answer", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1");
  f.emit({ type: "turn-start", sequence: 1, revision: 1, sessionId: "A", messageId: "a1" });
  const markdown = "保留原回答 [1]，缺失的来源 [[9]]。";
  f.emit({ type: "assistant-delta", sequence: 2, revision: 1, sessionId: "A", messageId: "a1", delta: markdown });
  f.open("B"); f.begin("B", "b1");
  f.emit({ type: "turn-complete", sequence: 3, revision: 1, sessionId: "A", messageId: "a1",
    entityRefs: [{ kind: "document-anchor", entityId: "anchor", citationIndex: 1, mentionOrder: 0,
      role: "cited", relationSummary: "A evidence" }], citationStatus: "verified", evidenceGateStatus: "evidence-verified" });
  await settle(); await f.api.flushPiTurnCheckpoints();
  const saved = f.state.writes.at(-1);
  assert.equal(saved.conversationId, "A");
  assert.equal(saved.assistantMarkdown, markdown);
  assert.equal(saved.citationStatus, "unverified");
  assert.equal(saved.evidenceGateStatus, "invalid");
  assert.deepEqual(saved.entityRefs, []);
  assert.equal(f.entry("B").active.messageId, "b1");
  assert.equal(f.state.generating, true);
  assert.equal(f.state.error, "");
  assert.deepEqual(f.state.aborts, []); assert.deepEqual(f.state.submits, []);
});
await check("old desktop capability cannot silently replace A on B submission", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); f.open("B");
  f.context.getSideraPiStatus = async () => ({});
  await f.api.submitSideraPrompt({ text: "B question", submittedAtMs: 2 });
  assert.equal(f.state.starts.length, 0); assert.equal(f.state.submits.length, 0);
  assert.equal(f.entry("A").active.messageId, "a1"); assert.equal(f.entry("B").activity, "failed");
  assert.match(f.state.error, /运行时尚未更新/); assert.deepEqual(f.state.stops, []);
});
await check("switching while A start RPC is pending does not cancel or redirect A", async () => {
  const f = fixture(); f.open("A"); const gate = deferred();
  f.context.startSideraPiSession = () => gate.promise;
  const pending = f.api.submitSideraPrompt({ text: "A pending", submittedAtMs: 2 });
  await settle(); f.open("B");
  gate.resolve({ sessionId: "A", provider: "mock", model: "mock", packageVersion: "0.82.1" });
  await pending;
  assert.equal(f.state.submits[0].sessionId, "A"); assert.equal(f.state.generating, false);
  assert.equal(f.state.writes[0].conversationId, "A"); assert.deepEqual(f.state.stops, []);
});
await check("explicit stop targets B only and its cancelled turn exposes no citations", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); f.open("B"); f.begin("B", "b1");
  f.emit({ type: "turn-start", sequence: 1, revision: 1, sessionId: "B", messageId: "b1" });
  f.api.stopSideraGeneration(); await settle();
  assert.deepEqual(f.state.aborts, [{ sessionId: "B", messageId: "b1" }]);
  f.emit({ type: "turn-cancelled", sequence: 2, revision: 1, sessionId: "B", messageId: "b1" });
  assert.equal(f.entry("A").active.messageId, "a1"); assert.equal(f.state.generating, false);
  assert.equal(f.entry("B").turns[0].assistant.status, "cancelled");
  assert.deepEqual(plain(f.entry("B").turns[0].assistant.entityRefs), []);
});
await check("background approval and failure never overwrite B's approval or error", () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); f.open("B"); f.begin("B", "b1");
  f.emit({ type: "turn-start", sequence: 1, revision: 1, sessionId: "A", messageId: "a1" });
  f.emit({ type: "tool-approval-requested", sequence: 2, revision: 1, request: { approvalId: "approval-a", sessionId: "A", messageId: "a1" } });
  assert.equal(f.state.approval, null); assert.equal(f.entry("A").approval.approvalId, "approval-a");
  assert.equal(f.state.activities.A, "awaiting-approval");
  f.emit({ type: "runtime-error", sequence: 3, revision: 1, sessionId: "A", messageId: "a1", code: "FIXTURE", message: "A error" });
  assert.equal(f.state.error, ""); assert.equal(f.state.generating, true); assert.equal(f.entry("A").activity, "failed");
  assert.deepEqual(f.state.notices, []);
});
await check("per-conversation cursors tolerate interleaving but reject duplicates and foreign owners", () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); f.open("B"); f.begin("B", "b1");
  f.emit({ type: "turn-start", sequence: 100, revision: 1, sessionId: "A", messageId: "a1" });
  f.emit({ type: "turn-start", sequence: 1, revision: 1, sessionId: "B", messageId: "b1" });
  f.emit({ type: "assistant-delta", sequence: 2, revision: 1, sessionId: "B", messageId: "b1", delta: "B" });
  f.emit({ type: "assistant-delta", sequence: 2, revision: 1, sessionId: "B", messageId: "b1", delta: "duplicate" });
  for (const owner of [{ projectId: "other" }, { databaseDir: "D:/other-library" }, { conversationId: "other" }]) {
    f.emit({ type: "assistant-delta", sequence: 101, revision: 1, sessionId: "B", messageId: "b1", delta: "foreign", ...owner });
  }
  assert.equal(f.entry("B").turns[0].assistant.markdown, "B");
});
await check("late A completion cannot settle the next A question", () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1");
  f.emit({ type: "turn-cancelled", sequence: 1, revision: 1, sessionId: "A", messageId: "a1" });
  f.begin("A", "a2"); f.emit({ type: "turn-start", sequence: 2, revision: 2, sessionId: "A", messageId: "a2" });
  f.emit({ type: "turn-complete", sequence: 3, revision: 1, sessionId: "A", messageId: "a1", entityRefs: [] });
  assert.equal(f.entry("A").active.messageId, "a2"); assert.equal(f.state.generating, true);
});
await check("research scope follows its conversation rather than the visible prior conversation", () => {
  const f = fixture(); f.open("A"); f.values.agentResearchContextRef.current = scope;
  f.open("B"); assert.equal(f.state.scope, null);
  const bScope = { ...scope, label: "B only" }; f.values.agentResearchContextRef.current = bScope;
  f.open("A"); assert.equal(f.state.scope.label, "saved abstracts");
  f.open("B"); assert.equal(f.state.scope.label, "B only");
});
await check("queued persistence snapshots keep the original owner and terminal save order", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); const gate = deferred();
  f.context.upsertSideraConversationTurn = async input => {
    f.state.writes.push(plain(input)); if (f.state.writes.length === 1) await gate.promise;
  };
  const first = f.api.persistPiTurn(f.entry("A").turns[0]); await settle(); f.open("B");
  f.values.piRuntimesRef.current.update("a1", t => ({ ...t, assistant: { ...t.assistant, status: "complete", markdown: "final A" } }));
  const second = f.api.persistPiTurn(f.entry("A").turns[0]); await settle();
  assert.equal(f.state.writes.length, 1); gate.resolve(); await Promise.all([first, second]);
  assert.deepEqual(f.state.writes.map(w => w.conversationId), ["A", "A"]);
  assert.deepEqual(f.state.writes.map(w => w.assistantStatus), ["streaming", "complete"]);
  assert.equal(f.state.writes[1].assistantMarkdown, "final A");
});
await check("workspace reset cancels and flushes owners before clearing the registry", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); f.open("B"); f.begin("B", "b1");
  await f.api.resetPiConversationRuntimes(true);
  assert.equal(f.values.piRuntimesRef.current.values().length, 0);
  assert.equal(f.state.stops.length, 1);
  assert.deepEqual(f.state.writes.map(w => w.conversationId).sort(), ["A", "B"]);
  assert.ok(f.state.writes.every(w => w.assistantStatus === "cancelled"));
});
await check("actual draft hook isolates A/B drafts without transient text leakage or autosending", async () => {
  const h = hooks(); h.react.useCallback = (work, deps) => h.react.useMemo(() => work, deps);
  const { useConversationDraft } = compile(await read("src/components/useConversationDraft.ts"), {}, { react: h.react }).api;
  let current = h.render(() => useConversationDraft("workspace", "A")); current[1]("unsent A");
  current = h.render(() => useConversationDraft("workspace", "B")); assert.equal(current[0], ""); current[1]("unsent B");
  current = h.render(() => useConversationDraft("workspace", "A")); assert.equal(current[0], "unsent A");
  current = h.render(() => useConversationDraft("other-workspace", "A")); assert.equal(current[0], "");
  current = h.render(() => useConversationDraft("workspace", "B")); assert.equal(current[0], "unsent B");
});

await check("opening B does not wait for a slow but correctly owned A checkpoint", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); const gate = deferred();
  f.context.upsertSideraConversationTurn = async input => { f.state.writes.push(plain(input)); await gate.promise; };
  f.values.piPendingCheckpointIdsRef.current.add("a1");
  await f.api.openPiConversationById("B");
  assert.equal(f.values.piActiveConversationRef.current.id, "B");
  assert.equal(f.entry("A").active.messageId, "a1");
  assert.equal(f.state.writes[0].conversationId, "A");
  gate.resolve(); await f.api.flushPiTurnCheckpoints();
});
await check("a workspace change while start is pending cannot submit late or restore the old A target", async () => {
  const f = fixture(); f.open("A"); const gate = deferred();
  f.context.startSideraPiSession = () => gate.promise;
  const pending = f.api.submitSideraPrompt({ text: "pending A", submittedAtMs: 1 });
  await settle();
  f.values.agentWorkspaceEpoch.current++;
  await f.api.resetPiConversationRuntimes(true);
  gate.resolve({ sessionId: "A", provider: "mock", model: "mock", packageVersion: "0.82.1" });
  await pending;
  assert.equal(f.state.submits.length, 0); assert.equal(f.values.piRuntimesRef.current.values().length, 0);
});
await check("session-level background errors checkpoint their own last turn without a messageId", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); f.open("B");
  f.emit({ type: "turn-start", sequence: 1, revision: 1, sessionId: "A", messageId: "a1" });
  f.emit({ type: "runtime-error", sequence: 2, revision: 1, sessionId: "A", code: "FIXTURE", message: "A exited" });
  await f.api.flushPiTurnCheckpoints();
  assert.equal(f.state.writes.at(-1).conversationId, "A");
  assert.equal(f.state.writes.at(-1).assistantStatus, "failed"); assert.equal(f.state.error, "");
});

const page = await read("src/components/AgentDualBackgroundPage.tsx");
const pageTree = ts.createSourceFile("Agent.tsx", page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function pageNode(predicate) {
  let found;
  function walk(node) { if (!found && predicate(node)) found = node; ts.forEachChild(node, walk); }
  walk(pageTree); assert.ok(found, "production UI binding exists"); return found;
}
await check("actual history row shows background status and allows selecting B while A runs", () => {
  const row = pageNode(node => ts.isJsxElement(node) && node.openingElement.tagName.getText(pageTree) === "button"
    && node.openingElement.attributes.properties.some(property => property.name?.getText(pageTree) === "className"
      && property.initializer?.text === "agent-conversation-item__open"));
  const selected = [];
  const view = compile(`export const row = () => (${row.getText(pageTree)});`, {
    conversation: { ...summary("B"), updatedAtMs: 1 }, activeConversationId: "A", conversationLoading: false,
    conversationActivities: { A: "generating", B: "complete" }, onSelectConversation: id => selected.push(id),
    requestHistoryOpen: () => { throw new Error("B must be selected, not just close the drawer"); },
  }).api.row();
  assert.equal(view.props.disabled, false); view.props.onClick(); assert.deepEqual(selected, ["B"]);
  const status = elementWhere(view, node => node.props.role === "status"); assert.equal(status.props.children, "已完成");
});
await check("actual composer uses the conversation-owned draft hook at its production call site", async () => {
  const call = pageNode(node => ts.isCallExpression(node) && node.expression.getText(pageTree) === "useConversationDraft");
  const h = hooks(); h.react.useCallback = (work, deps) => h.react.useMemo(() => work, deps);
  const { useConversationDraft } = compile(await read("src/components/useConversationDraft.ts"), {}, { react: h.react }).api;
  const mounted = compile(`export const current = () => (${call.getText(pageTree)});`, {
    projectKey: "workspace", researchWorkspaceKey: "workspace", workspaceMemory: new AgentWorkspaceMemory(), activeConversationId: "A", useConversationDraft,
  });
  let current = h.render(mounted.api.current); current[1]("real A input");
  mounted.context.activeConversationId = "B"; current = h.render(mounted.api.current); assert.equal(current[0], "");
  current[1]("real B input"); mounted.context.activeConversationId = "A";
  current = h.render(mounted.api.current); assert.equal(current[0], "real A input");
});
await check("first conversation adopts an explicitly selected scope, while a later new B does not inherit A", () => {
  const f = fixture(); f.values.agentResearchContextRef.current = scope;
  f.open("A"); assert.equal(f.state.scope.label, scope.label);
  f.open("B"); assert.equal(f.state.scope, null);
});
await check("late statistics cannot overwrite a newer question in the same A conversation", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); const gate = deferred();
  f.context.getSideraPiSessionStats = () => gate.promise;
  f.emit({ type: "turn-complete", sequence: 1, revision: 1, sessionId: "A", messageId: "a1", entityRefs: [] });
  f.begin("A", "a2"); gate.resolve({ sessionId: "A", totalMessages: 999 }); await settle();
  assert.equal(f.entry("A").stats, null); assert.equal(f.entry("A").active.messageId, "a2");
});

await check("stop during session startup suppresses the eventual prompt and reclaims only that process epoch", async () => {
  const f = fixture(); f.open("A"); const gate = deferred();
  f.context.startSideraPiSession = () => gate.promise;
  const pending = f.api.submitSideraPrompt({ text: "A not yet started", submittedAtMs: 1 });
  await settle(); f.api.stopSideraGeneration(); f.open("B");
  gate.resolve({ sessionId: "A", processEpoch: 17, provider: "mock", model: "mock", packageVersion: "0.82.1" });
  await pending; await f.api.flushPiTurnCheckpoints();
  assert.equal(f.state.submits.length, 0); assert.equal(f.entry("A").activity, "cancelled");
  assert.deepEqual(f.state.stops, ["A"]);
  assert.deepEqual(plain(f.state.stopOwners[0]), { databaseDir: "D:/fixture-library", projectId: "project", processEpoch: 17 });
  assert.equal(f.values.piActiveConversationRef.current.id, "B"); assert.equal(f.state.generating, false);
});
await check("stop before the first checkpoint finishes never starts a model process", async () => {
  const f = fixture(); f.open("A"); const gate = deferred();
  f.context.upsertSideraConversationTurn = async input => { f.state.writes.push(plain(input)); await gate.promise; };
  const pending = f.api.submitSideraPrompt({ text: "A queued", submittedAtMs: 1 });
  await settle(); f.api.stopSideraGeneration(); gate.resolve(); await pending;
  assert.equal(f.state.starts.length, 0); assert.equal(f.state.submits.length, 0);
  assert.equal(f.entry("A").activity, "cancelled");
});

await check("background waiting badges return to generating after approval or authentication resumes", () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); f.open("B");
  f.emit({ type: "turn-start", sequence: 1, revision: 1, sessionId: "A", messageId: "a1" });
  f.emit({ type: "tool-approval-requested", sequence: 2, revision: 1,
    request: { approvalId: "approve-a", sessionId: "A", messageId: "a1" } });
  assert.equal(f.state.activities.A, "awaiting-approval");
  f.emit({ type: "tool-approval-resolved", sequence: 3, revision: 1, approvalId: "approve-a", decision: "approved" });
  assert.equal(f.state.activities.A, "generating");
  f.emit({ type: "tool-stage", sequence: 4, revision: 1, sessionId: "A", messageId: "a1", stage: "awaiting-institution-auth" });
  assert.equal(f.state.activities.A, "awaiting-auth");
  f.emit({ type: "tool-stage", sequence: 5, revision: 1, sessionId: "A", messageId: "a1", stage: "reading-institution-abstracts" });
  assert.equal(f.state.activities.A, "generating"); assert.equal(f.state.generating, false);
});

await check("late old process errors and readiness cannot fail a pending or newer question", () => {
  const f = fixture(); f.open("A"); f.begin("A", "a-new");
  f.emit({ type: "runtime-error", sequence: 1, revision: 3, sessionId: "A", processEpoch: 4,
    code: "EXIT", message: "old worker exiting" });
  assert.equal(f.entry("A").active.messageId, "a-new");
  f.emit({ type: "session-ready", sequence: 2, revision: 0, sessionId: "A", processEpoch: 5,
    provider: "mock", model: "mock" });
  f.emit({ type: "turn-start", sequence: 3, revision: 1, sessionId: "A", messageId: "a-new", processEpoch: 5 });
  f.emit({ type: "runtime-error", sequence: 4, revision: 1, sessionId: "A", processEpoch: 4,
    code: "EXIT", message: "old worker exiting" });
  f.emit({ type: "session-ready", sequence: 5, revision: 0, sessionId: "A", processEpoch: 4,
    provider: "old", model: "old" });
  f.emit({ type: "assistant-delta", sequence: 6, revision: 1, sessionId: "A", messageId: "a-new", processEpoch: 5, delta: "new answer" });
  assert.equal(f.entry("A").session.processEpoch, 5);
  assert.equal(f.entry("A").turns[0].assistant.markdown, "new answer");
  assert.equal(f.state.generating, true); assert.equal(f.state.error, "");
});
await check("message-less owned failures checkpoint the correct turn even with an explicit undefined ID", async () => {
  const f = fixture(); f.open("A"); f.begin("A", "a1"); f.open("B");
  f.emit({ type: "turn-start", sequence: 1, revision: 1, sessionId: "A", messageId: "a1" });
  f.emit({ type: "runtime-error", sequence: 2, revision: 1, sessionId: "A", messageId: undefined,
    code: "EXIT", message: "A exited" });
  await settle(); await f.api.flushPiTurnCheckpoints();
  assert.equal(f.state.writes.at(-1).conversationId, "A");
  assert.equal(f.state.writes.at(-1).assistantStatus, "failed");
  assert.equal(f.state.turns.length, 0); assert.equal(f.state.error, "");
});

function staleStoppedContext(f, id = "B") {
  f.open(id);
  Object.assign(f.values.piActiveConversationRef.current, { contextAvailable: false, turnCount: 1 });
  f.entry(id).turns = [{ ...turn(`${id}-stopped`), assistant: {
    ...turn(`${id}-stopped`).assistant, status: "cancelled", evidenceGateStatus: "invalid",
  } }];
}
await check("first-turn stop cannot strand the next prompt on a stale missing-context summary", async () => {
  const f = fixture(); staleStoppedContext(f);
  const reads = [];
  f.context.listSideraConversations = async input => { reads.push(plain(input)); return [{ ...summary("B"), turnCount: 1 }]; };
  await f.api.submitSideraPrompt({ text: "manual continuation", submittedAtMs: 2 });
  assert.equal(reads.length, 1);
  assert.deepEqual(reads[0], { databaseDir: "D:/fixture-library", projectId: "project", status: "all" });
  assert.equal(f.state.starts[0].conversationId, "B"); assert.equal(f.state.submits[0].sessionId, "B");
  assert.equal(f.entry("B").turns[0].assistant.status, "cancelled");
  assert.equal(f.values.piActiveConversationRef.current.contextAvailable, true);
});
await check("known recoverable or empty conversations do not add a context read", async () => {
  for (const available of [true, false]) {
    const f = fixture(); f.open("B");
    f.values.piActiveConversationRef.current.contextAvailable = available;
    f.context.listSideraConversations = async () => { throw new Error("No extra read for a ready/empty conversation"); };
    await f.api.submitSideraPrompt({ text: "first question", submittedAtMs: 2 });
    assert.equal(f.state.submits.length, 1);
  }
});
await check("genuinely missing context still fails without creating a replacement model session", async () => {
  const f = fixture(); staleStoppedContext(f);
  f.context.listSideraConversations = async () => [{ ...summary("B"), contextAvailable: false, turnCount: 1 }];
  await f.api.submitSideraPrompt({ text: "must not replace context", submittedAtMs: 2 });
  assert.equal(f.state.starts.length, 0); assert.equal(f.state.submits.length, 0);
  assert.match(f.state.error, /上下文不可恢复/);
});
await check("same ID in a foreign project is not a valid context recovery", async () => {
  const f = fixture(); staleStoppedContext(f);
  f.context.listSideraConversations = async () => [{ ...summary("B"), projectId: "foreign" }, summary("A")];
  await f.api.submitSideraPrompt({ text: "exact owner only", submittedAtMs: 2 });
  assert.equal(f.state.starts.length, 0); assert.equal(f.state.submits.length, 0);
});
await check("context verification failure is surfaced, never retried or replaced", async () => {
  const f = fixture(); staleStoppedContext(f); let reads = 0;
  f.context.listSideraConversations = async () => { reads++; throw new Error("context read failed"); };
  await f.api.submitSideraPrompt({ text: "one check only", submittedAtMs: 2 });
  assert.equal(reads, 1); assert.match(f.state.error, /context read failed/);
  assert.equal(f.state.starts.length, 0);
});
await check("navigation during context verification continues A without changing B's selection or scope", async () => {
  const f = fixture(); staleStoppedContext(f, "A"); const gate = deferred();
  f.context.listSideraConversations = () => gate.promise;
  const pending = f.api.submitSideraPrompt({ text: "A continuation", submittedAtMs: 2 });
  await settle(); f.open("B");
  gate.resolve([{ ...summary("A"), turnCount: 1 }, summary("B")]); await pending;
  assert.equal(f.state.submits[0].sessionId, "A");
  assert.equal(f.values.piActiveConversationRef.current.id, "B"); assert.equal(f.state.scope, null);
  assert.equal(f.state.generating, false); assert.equal(f.entry("A").conversation.contextAvailable, true);
});
await check("stop during context verification suppresses late recovery and model submission", async () => {
  const f = fixture(); staleStoppedContext(f); const gate = deferred();
  f.context.listSideraConversations = () => gate.promise;
  const pending = f.api.submitSideraPrompt({ text: "stop the check", submittedAtMs: 2 });
  await settle(); f.api.stopSideraGeneration();
  gate.resolve([{ ...summary("B"), turnCount: 1 }]); await pending;
  assert.equal(f.state.starts.length, 0); assert.equal(f.state.submits.length, 0);
  assert.equal(f.entry("B").activity, "cancelled"); assert.equal(f.state.error, "");
});
await check("workspace change discards late context recovery without restoring the old conversation", async () => {
  const f = fixture(); staleStoppedContext(f); const gate = deferred();
  f.context.listSideraConversations = () => gate.promise;
  const pending = f.api.submitSideraPrompt({ text: "old workspace", submittedAtMs: 2 });
  await settle(); f.values.agentWorkspaceEpoch.current++;
  await f.api.resetPiConversationRuntimes(true);
  gate.resolve([{ ...summary("B"), turnCount: 1 }]); await pending;
  assert.equal(f.state.starts.length, 0); assert.equal(f.state.submits.length, 0);
  assert.equal(f.values.piRuntimesRef.current.values().length, 0);
});

await check("workspace reset stops old workers but returning restores this conversation's scope, not tasks", async () => {
  const f = fixture(); f.open("A"); f.api.chooseAgentResearchContext(scope); f.begin("A", "a1");
  f.values.agentWorkspaceMemoryRef.current.writeDraft("workspace", "A", "exact A draft");
  f.entry("A").approval = { approvalId: "old-approval" };
  await f.api.resetPiConversationRuntimes(true);
  assert.equal(f.values.piRuntimesRef.current.values().length, 0);
  assert.equal(f.state.stops.length, 1);
  f.values.currentAgentWorkspaceKey.current = "library-b";
  f.values.agentWorkspaceEpoch.current++;
  f.open("A"); await settle();
  assert.equal(f.state.scope, null); assert.equal(f.state.generating, false); assert.equal(f.state.approval, null);
  await f.api.resetPiConversationRuntimes(true);
  f.values.currentAgentWorkspaceKey.current = "workspace";
  f.values.agentWorkspaceEpoch.current++;
  f.open("A"); await settle();
  assert.equal(f.state.scope.kind, "institution"); assert.equal(f.entry("A").active, null);
  assert.equal(f.entry("A").approval, null); assert.equal(f.state.generating, false);
  assert.equal(f.values.agentWorkspaceMemoryRef.current.draft("workspace", "A"), "exact A draft");
});
await check("actual App scope restoration rejects foreign project paper and never submits without acknowledgement", async () => {
  const f = fixture(); const memory = f.values.agentWorkspaceMemoryRef.current;
  memory.rememberScope("workspace", "A", { workspaceKey: "workspace", kind: "paper", paperId: "removed", label: "removed paper" });
  memory.writeDraft("workspace", "A", "my draft");
  f.open("A"); await settle();
  assert.equal(f.state.scope, null); assert.match(f.state.scopeIssue, /保留草稿/);
  await f.api.submitSideraPrompt({ text: "my draft", submittedAtMs: 1 });
  assert.equal(f.state.starts.length, 0); assert.equal(f.state.submits.length, 0);
  assert.equal(memory.draft("workspace", "A"), "my draft");
  f.api.chooseAgentResearchContext(null);
  assert.equal(f.state.scopeIssue, "");
  await f.api.submitSideraPrompt({ text: "explicitly unscoped", submittedAtMs: 2 });
  assert.equal(f.state.submits.length, 1);
});
await check("actual App ignores old scope checks after the user selects another scope", async () => {
  const f = fixture(); const gate = deferred();
  f.context.getPapersByIds = () => gate.promise;
  f.values.agentWorkspaceMemoryRef.current.rememberScope("workspace", "A", {workspaceKey:"workspace",kind:"paper",paperId:"old",label:"old"});
  f.open("A"); await settle(); assert.match(f.state.scopeIssue, /正在核验/);
  f.api.chooseAgentResearchContext(scope);
  gate.resolve([]); await settle();
  assert.equal(f.state.scope.kind, "institution"); assert.equal(f.state.scopeIssue, "");
  assert.equal(f.values.agentWorkspaceMemoryRef.current.scope("workspace", "A").kind, "institution");
});
await check("actual composer retains draft while scope verification is blocked", () => {
  const node = pageNode(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(pageTree) === "submitPrompt"));
  let draft = "unsent"; let submits = 0;
  compile(`export ${node.getText(pageTree)};`, {draft, conversationGenerating:false, conversationLoading:false,
    researchScopeRestoreIssue:"scope unavailable", setDraft: value => { draft = value; },
    onPromptSubmit: () => { submits++; }, requestDialogCollapsed: () => { throw new Error("Must not submit"); },
  }).api.submitPrompt();
  assert.equal(draft, "unsent"); assert.equal(submits, 0);
});

const failed = results.filter(result => !result.passed);
console.log(JSON.stringify({ audit: "sidera-agent-background-conversations", status: failed.length ? "FAIL" : "PASS",
  checks: results.length, results, boundaries: { modelCalls: 0, networkCalls: 0, databaseWrites: "mock-only",
    nativeAcceptance: "UNVERIFIED", rustCompilation: "SEPARATE", performance: "UNVERIFIED" } }, null, 2));
if (failed.length) process.exitCode = 1;
