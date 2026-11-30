import assert from "node:assert/strict";
import ts from "typescript";
import { compile, plain, read, settle } from "./sidera_frontend_continuity_fixture.mjs";

// Execute the production reducer, subscription, checkpoint and persistence code.
// Timers do not fire in this fixture: a replacement must save immediately.
export async function assertAssistantReplacementBehavior(sources = {}, verifyCompletion = false) {
  const app = sources.app ?? await read("src/App.tsx");
  const runtime = sources.runtime ?? await read("src/lib/piConversationRuntime.ts");
  const tree = ts.createSourceFile("App.tsx", app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations = new Map();
  let listener;
  function visit(node) {
    if (ts.isVariableStatement(node)) for (const value of node.declarationList.declarations) {
      if (ts.isIdentifier(value.name)) declarations.set(value.name.text, node.getText(tree));
    }
    if (ts.isCallExpression(node) && node.expression.getText(tree) === "useEffect"
      && node.arguments[0]?.getText(tree).includes("listenSideraPiEvents((event)")) listener = node.arguments[0].getText(tree);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.ok(listener, "production subscription exists");
  const { PiConversationRuntimes } = compile(runtime).api;
  const registry = new PiConversationRuntimes();
  const timers = new Map();
  let nextTimer = 0;
  const state = { turns: [], writes: [], handler: null };
  const values = {
    useCallback: fn => fn, isDesktopRuntime: () => true,
    piRuntimesRef: { current: registry }, currentAgentWorkspaceKey: { current: "workspace" },
    piActiveConversationRef: { current: null }, piConversationTurnsRef: { current: [] },
    piSessionRef: { current: null }, piActiveTurnRef: { current: null },
    piPersistQueueRef: { current: Promise.resolve() }, piPendingCheckpointIdsRef: { current: new Set() },
    piCheckpointTimerRef: { current: 0 }, piAgentActivityTimerRef: { current: 0 },
    setPiConversationTurns: turns => { state.turns = turns; },
    setPiConversationActivities() {}, setPiGenerating() {}, setPiToolApproval() {},
    setPiSessionStats() {}, setPiConversationError() {}, setPiAgentTerminalActivity() {},
    notifyPiTurnSettled() {}, refreshPiConversationList: async () => {},
    getSideraPiSessionStats: async sessionId => ({ sessionId }),
    describeSideraPiError: error => String(error.message || error),
    listenSideraPiEvents: async handler => { state.handler = handler; return () => {}; },
    upsertSideraConversationTurn: async input => { state.writes.push(plain(input)); },
    window: { setTimeout: work => { const id = ++nextTimer; timers.set(id, work); return id; },
      clearTimeout: id => { timers.delete(id); } },
  };
  const names = ["replacePiConversationTurns", "syncPiConversationRuntime", "persistPiTurn",
    "flushPiTurnCheckpoints", "checkpointPiTurn"];
  const code = names.map(name => {
    assert.ok(declarations.has(name), `production ${name} exists`);
    return `export ${declarations.get(name)}`;
  }).join("\n") + `\nexport const installEvents = ${listener};`;
  const { api } = compile(code, values);
  api.installEvents();
  const entries = ["A", "B"].map(id => {
    const conversation = { id, projectId: "project" };
    const entry = registry.ensure({ workspaceKey: "workspace", databaseDir: "D:/fixture-library",
      projectId: "project", conversationId: id }, conversation, []);
    registry.begin(entry, { id: `${id}-turn`, submittedAtMs: 1, userText: "fixture",
      assistant: { id: `${id}-turn`, status: "streaming", markdown: "", entityRefs: [] } });
    return entry;
  });
  const [a, b] = entries;
  values.piActiveConversationRef.current = a.conversation;
  const emit = (type, sequence, rest = {}) => state.handler({ type, sequence, revision: 1,
    sessionId: "A", messageId: "A-turn", ...rest });
  emit("turn-start", 1);
  emit("assistant-delta", 2, { delta: "provisional narration" });
  await settle();
  assert.equal(state.turns[0].assistant.markdown, "provisional narration");
  assert.equal(state.writes.length, 0, "ordinary deltas use the pending checkpoint");
  assert.equal(timers.size, 1);

  emit("assistant-replace", 3, { markdown: "" });
  await settle();
  assert.equal(state.turns[0].assistant.markdown, "", "replacement retracts instead of appending");
  assert.equal(state.writes.length, 1, "retraction saves without firing a timer or manual flush");
  assert.equal(state.writes[0].assistantMarkdown, "");
  assert.equal(timers.size, 0, "retraction cancels the pending provisional checkpoint");

  emit("assistant-delta", 4, { delta: "another provisional answer" });
  values.piActiveConversationRef.current = b.conversation;
  api.syncPiConversationRuntime(b);
  emit("assistant-replace", 5, { markdown: "verified answer [1]." });
  await settle();
  assert.equal(state.turns[0].id, "B-turn", "background A does not replace visible B");
  assert.equal(state.turns[0].assistant.markdown, "");
  assert.equal(a.turns[0].assistant.markdown, "verified answer [1].");
  assert.equal(state.writes.length, 2);
  assert.deepEqual(state.writes.map(write => [write.databaseDir, write.projectId,
    write.conversationId, write.id, write.assistantMarkdown]), [
    ["D:/fixture-library", "project", "A", "A-turn", ""],
    ["D:/fixture-library", "project", "A", "A-turn", "verified answer [1]."],
  ]);
  emit("assistant-replace", 6, { revision: 99, markdown: "stale" });
  await settle();
  assert.equal(a.turns[0].assistant.markdown, "verified answer [1].");
  assert.equal(state.writes.length, 2, "stale replacement cannot checkpoint another revision");
  if (verifyCompletion) {
    const refs = [{ kind: "paper", entityId: "exact-paper", citationIndex: 1, mentionOrder: 0,
      role: "cited", relationSummary: "only read evidence" }];
    emit("turn-complete", 7, { entityRefs: refs, citationStatus: "verified", evidenceGateStatus: "evidence-verified" });
    await settle();
    assert.equal(a.active, null);
    assert.equal(a.turns[0].assistant.status, "complete");
    assert.deepEqual(plain(a.turns[0].assistant.entityRefs), refs, "completion retains the exact verified mapping");
    assert.equal(state.turns[0].id, "B-turn");
    assert.equal(state.writes.length, 3, "completion saves immediately to its own conversation");
    const saved = state.writes[2];
    assert.equal(saved.conversationId, "A");
    assert.equal(saved.assistantStatus, "complete");
    assert.equal(saved.citationStatus, "verified");
    assert.equal(saved.evidenceGateStatus, "evidence-verified");
    assert.deepEqual(saved.entityRefs, refs);
  }
  return { scenarios: 3, timersFired: 0, desktopOrProviderCalls: 0,
    ...(verifyCompletion ? { verifiedCompletionChecks: 1 } : {}) };
}
