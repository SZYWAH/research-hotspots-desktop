import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import postcss from "postcss";
import ts from "typescript";
import { createAgentConversationToolStore, agentConversationToolOwnerKey } from "../src/lib/agentConversationTools.ts";
import * as workspace from "../src/lib/agentResearchWorkspace.ts";
import * as conversationTools from "../src/lib/agentConversationTools.ts";

// Execute production store, hook, navigation handlers and JSX. CPU only; no model,
// native window, PDF/Three renderer, database file, build or pixel acceptance claim.
const require = createRequire(import.meta.url);
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const ast = (path) => ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const agent = ast("src/components/AgentDualBackgroundPage.tsx"), app = ast("src/App.tsx");
const reader = ast("src/components/AgentResearchReader.tsx");
const plain = (value) => JSON.parse(JSON.stringify(value));
function find(file, predicate) {
  let found;
  const visit = (node) => { if (!found && predicate(node)) found = node; ts.forEachChild(node, visit); };
  visit(file); assert.ok(found, "production node must exist"); return found;
}
const callback = (file, name) => {
  const node = find(file, (node) => ts.isVariableDeclaration(node) && node.name.getText(file) === name).initializer;
  return (ts.isCallExpression(node) ? node.arguments[0] : node).getText(file);
};
const effect = (file, contains) => find(file, (node) => ts.isCallExpression(node)
  && ["useEffect", "useLayoutEffect"].includes(node.expression.getText(file))
  && node.arguments[0]?.getText(file).includes(contains)).arguments[0].getText(file);
function compile(source, values = {}, imports = {}) {
  const module = { exports: {} };
  const context = vm.createContext({ structuredClone, AbortController, Error, setTimeout, clearTimeout,
    ...values, module, exports: module.exports, require: (name) => name in imports ? imports[name] : require(name) });
  vm.runInContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText, context);
  return { api: module.exports, context };
}
const owner = (conversationId, workspaceKey = "library-a/project-a") => ({ workspaceKey, conversationId });
const catalog = { snapshotId: "snapshot-a", hotspotIds: ["black-hole", "spin", "sparse"] };
const changed = (store, action) => {
  const frame = store.getFrame(); return store.update(frame.ownerKey, frame.generation, action);
};
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const settle = async () => { for (let n = 0; n < 8; n++) await Promise.resolve(); };
const checks = [];
async function check(name, run) { await run(); checks.push(name); console.log(`PASS ${name}`); }

await check("A-B-A restores explicit hotspot positions and keeps global panel preference", () => {
  const store = createAgentConversationToolStore(owner("a"), catalog);
  changed(store, (state) => ({ ...workspace.focusAgentHotspot(state, "black-hole"), expanded: true,
    hotspot: { focusId: "black-hole", query: "gravity", page: 2, selectedPaperId: "paper-a" } }));
  let frame = store.select(owner("b"), catalog);
  assert.equal(frame.state.hotspot.focusId, ""); assert.equal(frame.state.open, true); assert.equal(frame.state.expanded, true);
  changed(store, (state) => workspace.focusAgentHotspot(state, "spin"));
  frame = store.select(owner("a"), catalog);
  assert.deepEqual(frame.state.hotspot, { focusId: "black-hole", query: "gravity", page: 2, selectedPaperId: "paper-a" });
  assert.equal(frame.state.hotspotRequest, null);
  assert.equal(store.select(owner("b"), catalog).state.hotspot.focusId, "spin");
});
await check("unrecorded conversations do not guess topics from their title or messages", () => {
  const store = createAgentConversationToolStore(owner("a"), catalog);
  changed(store, (state) => workspace.focusAgentHotspot(state, "black-hole"));
  for (const id of ["old-black-hole-chat", "no-hotspot-chat", null]) {
    const frame = store.select(owner(id), catalog);
    assert.equal(frame.state.hotspot.focusId, ""); assert.equal(frame.state.reader, null);
    assert.equal(frame.state.tool, "hotspots"); assert.equal(frame.state.hotspotRequest, null);
    assert.equal(workspace.agentResearchPromptContext(null).researchContext, undefined);
  }
});
await check("snapshot changes, missing catalogs and removed hotspot IDs safely invalidate focus", () => {
  for (const next of [{ ...catalog, snapshotId: "new" }, { hotspotIds: null },
    { ...catalog, hotspotIds: ["spin"] }]) {
    const store = createAgentConversationToolStore(owner("a"), catalog);
    changed(store, (state) => workspace.focusAgentHotspot(state, "black-hole"));
    store.select(owner("b"), catalog);
    const restored = store.select(owner("a"), next);
    assert.equal(restored.state.hotspot.focusId, ""); assert.match(restored.notice, /已失效|尚未核实/);
    assert.equal(store.select(owner("a"), catalog).state.hotspot.focusId, "");
  }
});
await check("catalog order does not reset tools; project/library changes clear the runtime cache", () => {
  const store = createAgentConversationToolStore(owner("a"), catalog);
  changed(store, (state) => workspace.focusAgentHotspot(state, "spin"));
  const frame = store.getFrame();
  assert.equal(store.select(owner("a"), { ...catalog, hotspotIds: [...catalog.hotspotIds].reverse() }), frame);
  store.select(owner("b"), catalog); assert.ok(store.getCachedCount());
  assert.equal(store.select(owner("a", "library-b/project-a"), catalog).state.open, false);
  assert.equal(store.getCachedCount(), 0);
  assert.equal(store.select(owner("a"), catalog).state.hotspot.focusId, "");
});
await check("reader version/page/zoom/offset and evidence browsing restore, but citation actions never replay", () => {
  const store = createAgentConversationToolStore(owner("a"), catalog);
  const view = { documentVersionId: "version-a", pageNumber: 8, scale: 1.4, scrollOffset: 723, updatedAtMs: 10 };
  changed(store, (state) => workspace.openAgentPaper(state, { paperId: "paper-a", versionId: "version-a",
    anchor: { id: "one-shot" }, view, returnTool: "evidence" }));
  changed(store, (state) => ({ ...state, evidence: { ...state.evidence, query: "seed", selectedId: "saved-a", scrollOffset: 81 } }));
  store.select(owner("b"), catalog); view.pageNumber = 1;
  const restored = store.select(owner("a"), catalog).state;
  assert.equal(restored.reader.paperId, "paper-a"); assert.equal(restored.reader.versionId, "version-a");
  assert.equal(restored.reader.view.pageNumber, 8); assert.equal(restored.reader.view.scale, 1.4);
  assert.equal(restored.reader.view.scrollOffset, 723); assert.equal(restored.reader.anchor, undefined);
  assert.equal(restored.reader.anchorConsumed, true); assert.equal(restored.reader.returnTool, "evidence");
  assert.equal(restored.evidence.selectedId, "saved-a"); assert.equal(restored.evidence.scrollOffset, 81);
});
await check("invalid reader positions are rejected without replacing exact versions", () => {
  for (const view of [{ documentVersionId: "other", pageNumber: 2, scale: 1, scrollOffset: 0 },
    { documentVersionId: "v", pageNumber: NaN, scale: 1, scrollOffset: 0 },
    { documentVersionId: "v", pageNumber: 2, scale: 0, scrollOffset: -1 }]) {
    const store = createAgentConversationToolStore(owner("a"), catalog);
    changed(store, (state) => workspace.openAgentPaper(state, { paperId: "p", versionId: "v", view }));
    store.select(owner("b"), catalog);
    const restored = store.select(owner("a"), catalog).state.reader;
    assert.equal(restored.versionId, "v"); assert.equal(restored.view, undefined);
  }
});
await check("bounded 64-entry records evict old views rather than creating persistent session fields", () => {
  const store = createAgentConversationToolStore(owner("a"), catalog);
  changed(store, (state) => workspace.focusAgentHotspot(state, "spin"));
  for (let n = 0; n < 70; n++) store.select(owner(`other-${n}`), catalog);
  assert.equal(store.getCachedCount(), 64);
  assert.equal(store.select(owner("a"), catalog).state.hotspot.focusId, "");
});
await check("old callbacks cannot mutate another conversation or a later A generation", () => {
  const store = createAgentConversationToolStore(owner("a"), catalog), old = store.getFrame();
  store.select(owner("b"), catalog); store.select(owner("a"), catalog);
  let executed = false;
  store.update(old.ownerKey, old.generation, () => { executed = true; return workspace.emptyAgentToolWorkspace(); });
  assert.equal(executed, false);
});
await check("only explicit initial-conversation adoption carries the preselected browsing view", () => {
  for (const adopt of [false, true]) {
    const store = createAgentConversationToolStore(owner(null), catalog);
    changed(store, (state) => workspace.focusAgentHotspot(state, "spin"));
    const frame = store.getFrame();
    if (adopt) store.adoptInitialConversation("a", frame.ownerKey, frame.generation);
    assert.equal(store.select(owner("a"), catalog).state.hotspot.focusId, adopt ? "spin" : "");
    const current = store.getFrame(); store.adoptInitialConversation("b", current.ownerKey, current.generation);
    assert.equal(store.select(owner("b"), catalog).state.hotspot.focusId, "");
  }
});

function hookHarness() {
  let cursor = 0, dirty = false, result, args = [owner("a"), catalog];
  const slots = [], effects = [];
  const differs = (a, b) => !a || a.length !== b.length || a.some((value, index) => !Object.is(value, b[index]));
  const react = {
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useState(initial) { const i = cursor++; slots[i] ??= { value: typeof initial === "function" ? initial() : initial };
      return [slots[i].value, (value) => { const next = typeof value === "function" ? value(slots[i].value) : value;
        if (!Object.is(next, slots[i].value)) { slots[i].value = next; dirty = true; } }]; },
    useCallback(fn, deps) { const i = cursor++; if (differs(slots[i]?.deps, deps)) slots[i] = { fn, deps }; return slots[i].fn; },
    useLayoutEffect(fn, deps) { const i = cursor++; if (differs(slots[i]?.deps, deps)) { slots[i] = { deps }; effects.push(fn); } },
  };
  const hook = compile(read("src/components/useAgentConversationTools.ts"), {}, { react,
    "../lib/agentResearchWorkspace": workspace, "../lib/agentConversationTools": conversationTools }).api.useAgentConversationTools;
  const render = (nextArgs = args) => { args = nextArgs; cursor = 0; dirty = false; result = hook(...args); return result; };
  const flush = () => { for (let n = 0; n < 12; n++) { const pending = effects.splice(0); pending.forEach((fn) => fn());
    if (!dirty) return result; render(); } throw new Error("hook did not converge"); };
  render(); flush(); return { render, flush, get result() { return result; } };
}
await check("production hook does not paint a previous conversation target before layout commits", () => {
  const h = hookHarness(); h.result.update((state) => workspace.focusAgentHotspot(state, "black-hole")); h.render(); h.flush();
  const a = h.result.sessionKey, oldUpdate = h.result.update;
  const interim = h.render([owner("b"), catalog]);
  assert.equal(interim.ready, false); assert.equal(interim.state.hotspot.focusId, ""); assert.equal(interim.state.reader, null);
  oldUpdate((state) => workspace.focusAgentHotspot(state, "sparse")); h.flush();
  assert.equal(h.result.state.hotspot.focusId, ""); assert.notEqual(h.result.sessionKey, a);
  h.result.update((state) => workspace.focusAgentHotspot(state, "spin")); h.render(); h.flush();
  h.render([owner("a"), catalog]); h.flush(); oldUpdate((state) => workspace.focusAgentHotspot(state, "sparse"));
  h.render(); h.flush(); assert.equal(h.result.state.hotspot.focusId, "black-hole");
});
await check("production hook snapshot invalidation and first-prompt adoption settle without render loops", () => {
  const h = hookHarness(); h.render([owner(null), catalog]); h.flush();
  h.result.update((state) => workspace.focusAgentHotspot(state, "spin")); h.render(); h.flush();
  h.result.adoptInitialConversation("first"); h.render([owner("first"), catalog]); h.flush();
  assert.equal(h.result.state.hotspot.focusId, "spin");
  h.render([owner("first"), { ...catalog, snapshotId: "new" }]); h.flush();
  assert.equal(h.result.state.hotspot.focusId, ""); assert.match(h.result.notice, /未恢复提问范围/);
});

await check("history replaces tool-mode chat without removing its mounted draft/scroll shell", () => {
  const main = find(agent, (node) => ts.isJsxOpeningElement(node) && node.tagName.getText(agent) === "main");
  const attributes = [...main.attributes.properties];
  const evaluate = (name, flags) => compile(`exports.value = ${attributes.find((attr) => attr.name?.text === name).initializer.expression.getText(agent)};`, flags).api.value;
  for (const tools of [false, true]) for (const history of [false, true]) {
    const flags = { toolWorkspaceOpen: tools, historyOpen: history, dialogTextSuppressed: false,
      toolWorkspaceExpanded: false, narrowTools: false, toolView: "conversation" };
    assert.equal(evaluate("aria-hidden", flags), tools && history ? true : undefined);
    assert.equal(evaluate("inert", flags), tools && history ? true : undefined);
  }
  const css = postcss.parse(read("src/components/agentResearchWorkspace.css"));
  const replacement = [];
  css.walkRules((rule) => { if (rule.selector === '.agent-dual-page[data-tool-workspace="true"][data-history-open="true"] .agent-dual-dialog')
    rule.walkDecls((decl) => replacement.push([decl.prop, decl.value])); });
  assert.deepEqual(replacement, [["visibility", "hidden"], ["pointer-events", "none"]]);
  const drawer = find(agent, (node) => ts.isJsxElement(node) && node.openingElement.tagName.getText(agent) === "aside"
    && node.openingElement.getText(agent).includes('className="agent-conversation-drawer"'));
  assert.ok(drawer.end < main.pos, "drawer does not wrap the chat subtree");
  const handler = callback(agent, "requestHistoryOpen");
  assert.doesNotMatch(handler, /setDraft|scrollTop|replacePiConversation|setAgentResearchContext/);
});
await check("history fills both wide and narrow columns; ordinary glass tokens remain shared", () => {
  const css = postcss.parse(read("src/components/agentResearchWorkspace.css"));
  let wide, narrow;
  css.walkRules((rule) => { if (rule.selector !== '.agent-dual-page[data-tool-workspace="true"] .agent-conversation-drawer') return;
    const declarations = {}; rule.walkDecls((decl) => { declarations[decl.prop] = decl.value; });
    if (rule.parent.type === "atrule") narrow = declarations; else wide = declarations;
  });
  assert.equal(wide.top, "58px"); assert.equal(wide.bottom, "16px"); assert.equal(wide.maxHeight, undefined);
  assert.equal(wide["max-height"], "none"); assert.equal(wide.width, "400px");
  assert.equal(narrow.inset, "84px 12px 12px"); assert.equal(narrow["max-width"], "none");
  const glass = postcss.parse(read("src/components/AgentDualBackgroundPage.css"));
  let shared;
  glass.walkRules((rule) => { if (rule.selector === ".agent-conversation-drawer") {
    shared = {}; rule.walkDecls((decl) => { shared[decl.prop] = decl.value; }); } });
  assert.equal(shared["--sidera-glass-fill"], "var(--sidera-dialog-glass-fill)");
});
await check("actual history header exposes independent close and new conversation controls", () => {
  const header = find(agent, (node) => ts.isJsxElement(node) && node.openingElement.getText(agent).includes('className="agent-conversation-drawer__header"'));
  const { api } = compile(`exports.header = () => (${header.getText(agent)});`, { conversations: [1, 2], conversationLoading: false,
    onNewConversation() {}, requestHistoryOpen() {}, historyCloseButtonRef: { current: null }, Plus: () => null, X: () => null });
  const html = renderToStaticMarkup(api.header());
  assert.ok(html.includes('aria-label="关闭对话历史"')); assert.ok(html.includes('title="新对话"'));
});
await check("Escape closes history first, leaves tools open, and respects existing modal ownership", () => {
  let listener, closes = 0, expanded = 0, focus = 0, history = 0, modal = false;
  const { api } = compile(`exports.effect = ${effect(agent, 'window.addEventListener("keydown", escape)')};`, {
    toolWorkspaceOpen: true, toolWorkspaceExpanded: false, historyOpen: true,
    requestHistoryOpen(next) { assert.equal(next, false); history++; }, onCloseTools() { closes++; }, onExitToolExpanded() { expanded++; },
    composerTextareaRef: { current: { focus() { focus++; } } }, document: { querySelector: () => modal },
    window: { addEventListener(type, fn) { listener = fn; }, removeEventListener() { listener = null; } } });
  const cleanup = api.effect();
  listener({ key: "Escape", defaultPrevented: false, preventDefault() {} });
  assert.equal(history, 1); assert.equal(closes, 0); assert.equal(expanded, 0); assert.equal(focus, 0);
  modal = true; listener({ key: "Escape", preventDefault() { throw new Error("modal must own Escape"); } });
  assert.equal(history, 1); cleanup(); assert.equal(listener, null);
});
await check("history close focus cannot be replayed into a different or later A conversation", async () => {
  for (const stale of [false, true]) {
    const done = deferred(); let focus = 0;
    const ref = { current: { ownerKey: "a", revision: 1, open: true } };
    const { api } = compile(`exports.close = ${callback(agent, "requestHistoryOpen")};`, {
      historyOpen: true, historyInteractionRef: ref, focusPresentation: false, releaseFocus() {},
      setHistoryOpen(open) { ref.current.open = open; },
      runDialogGeometryTransition(apply) { apply(); return done.promise; },
      historyCloseButtonRef: { current: { focus() {} } }, composerTextareaRef: { current: { focus() { focus++; } } } });
    const pending = api.close(false);
    if (stale) { ref.current = { ownerKey: "a", revision: 3, open: false }; }
    done.resolve(); await pending; assert.equal(focus, stale ? 0 : 1);
  }
});
await check("empty-history selection stays expanded in tool mode, while ordinary empty chats can collapse", () => {
  for (const tools of [false, true]) {
    const collapsed = [];
    const { api } = compile(`exports.reset = ${effect(agent, 'setHistoryQuery("")')};`, {
      dialogMotionEpochRef: { current: 0 }, dialogMotionCleanupRef: { current() {} }, dialogMotionPhaseRef: { current: "visible" },
      setDialogMotionPhase() {}, setHistoryOpen() {}, setHistoryQuery() {}, conversationTurns: [], toolWorkspaceOpen: tools,
      setDialogCollapsed(value) { collapsed.push(value); } });
    api.reset(); assert.deepEqual(collapsed, [!tools]);
  }
});
await check("expanded or narrow tool ownership closes history instead of letting it overlay tool text", () => {
  for (const flags of [{ toolWorkspaceExpanded: true, narrowTools: false, toolView: "conversation" },
    { toolWorkspaceExpanded: false, narrowTools: true, toolView: "tool" },
    { toolWorkspaceExpanded: false, narrowTools: false, toolView: "tool" }]) {
    let closed = 0;
    const { api } = compile(`exports.hide = ${effect(agent, 'historyOpen && toolWorkspaceOpen && (toolWorkspaceExpanded')};`, {
      historyOpen: true, toolWorkspaceOpen: true, ...flags, setHistoryOpen(value) { assert.equal(value, false); closed++; } });
    api.hide(); assert.equal(closed, flags.toolWorkspaceExpanded || flags.narrowTools ? 1 : 0);
  }
});

function navigationHarness() {
  const requests = [], changes = [], loading = [], failures = [];
  const values = { settings: { provider: "fixture", model: "fixture" }, activeProject: { id: "project" }, piDatabaseDir: "D:/fixture",
    agentWorkspaceKey: "workspace-a", currentAgentWorkspaceKey: { current: "workspace-a" }, agentWorkspaceEpoch: { current: 0 },
    piConversationNavigationRequestRef: { current: 0 }, piConversationScopeRevisionRef: { current: 0 },
    piActiveConversationRef: { current: { id: "a" } }, isDesktopRuntime: () => true,
    preparePiConversationChange: async (reason, valid) => valid(), setPiConversationLoading: (value) => loading.push(value),
    setAgentResearchContext: (value) => { assert.equal(value, null); },
    applyPiConversationSnapshot: (snapshot) => { changes.push(snapshot.conversation.id); values.piActiveConversationRef.current = snapshot.conversation; },
    refreshPiConversationList: async () => {}, setPiConversationError: (error) => failures.push(error), describeSideraPiError: String,
    openSideraConversation: () => { const pending = deferred(); requests.push(pending); return pending.promise; },
    createSideraConversation: () => { const pending = deferred(); requests.push(pending); return pending.promise; },
  };
  const compiled = compile(`const beginPiConversationNavigation = ${callback(app, "beginPiConversationNavigation")};
    exports.open = ${callback(app, "openPiConversationById")}; exports.create = ${callback(app, "createNewPiConversation")};`, values);
  return { ...compiled, values, requests, changes, loading, failures };
}
await check("actual conversation navigation rejects late A-B-A results and errors", async () => {
  const h = navigationHarness(); const old = h.api.open("b"); await settle();
  const fresh = h.api.open("c"); await settle();
  h.requests[0].resolve({ conversation: { id: "b" } }); await old;
  assert.deepEqual(h.changes, []); assert.deepEqual(h.loading, [true, true]);
  h.requests[1].resolve({ conversation: { id: "c" } }); await fresh;
  assert.deepEqual(h.changes, ["c"]); assert.equal(h.loading.at(-1), false);
  const stale = h.api.open("b"); await settle(); const toA = h.api.open("a"); await settle();
  h.requests[2].reject(new Error("late failure")); await stale; assert.deepEqual(h.failures, []);
  h.requests[3].resolve({ conversation: { id: "a" } }); await toA; assert.deepEqual(h.changes, ["c", "a"]);
});
await check("new conversation and workspace ABA cannot apply obsolete snapshots or clear another load", async () => {
  const h = navigationHarness(); const pending = h.api.create(); await settle();
  h.values.agentWorkspaceEpoch.current += 2;
  h.requests[0].resolve({ conversation: { id: "new-old-workspace" } }); await pending;
  assert.deepEqual(h.changes, []); assert.deepEqual(h.loading, [true]);
  h.values.currentAgentWorkspaceKey.current = "different";
  const staleHandler = h.api.open("other"); await staleHandler; assert.equal(h.requests.length, 1);
});
await check("actual teardown invalidates reading intent but does not stop or update a superseding session", async () => {
  const checkpoint = deferred(); let current = true, stopped = 0, generatingWrites = 0, intent = 0;
  const values = { piActiveTurnRef: { current: null }, piSessionRef: { current: { id: "previous" } },
    piRuntimeResetRef: { current: Promise.resolve() },
    agentReadingConversationRevisionRef: { current: 0 }, setAgentReadingDraftIntent() { intent++; }, setAgentTools() {},
    flushPiTurnCheckpoints: () => checkpoint.promise, stopSideraPiSession: async () => { stopped++; },
    setPiConversationError() {}, describeSideraPiError: String, setPiGenerating() { generatingWrites++; }, setPiToolApproval() {} };
  const { api } = compile(`exports.prepare = ${callback(app, "preparePiConversationChange")};`, values);
  const pending = api.prepare("switch", () => current);
  assert.equal(intent, 1); assert.equal(values.agentReadingConversationRevisionRef.current, 1);
  current = false; checkpoint.resolve(); assert.equal(await pending, false);
  assert.equal(stopped, 0); assert.equal(generatingWrites, 0); assert.equal(values.piSessionRef.current.id, "previous");
});
await check("initial history load cannot override explicit navigation or terminate its newer loading state", async () => {
  const recent = deferred(); let listed = 0, applied = 0; const loading = [];
  const values = { settings: { provider: "fixture", model: "fixture" }, activeProject: { id: "project" }, piDatabaseDir: "D:/fixture",
    isDesktopRuntime: () => true, agentWorkspaceKey: "w", currentAgentWorkspaceKey: { current: "w" }, agentWorkspaceEpoch: { current: 0 },
    piConversationScopeRevisionRef: { current: 0 }, piConversationNavigationRequestRef: { current: 0 },
    piSessionRef: { current: null }, piActiveTurnRef: { current: null }, setPiToolApproval() {}, setPiGenerating() {},
    resetPiConversationRuntimes: async () => {}, getSideraPiStatus: async () => ({ supportsBackgroundSessions: true }),
    recoverInterruptedSideraConversationTurns: async () => {}, openRecentSideraConversation: () => recent.promise,
    createSideraConversation: async () => { throw new Error("obsolete initialization must not create"); },
    listSideraConversations: async () => { listed++; return []; }, applyPiConversationSnapshot() { applied++; }, setPiConversations() {},
    setPiConversationLoading(value) { loading.push(value); }, setPiConversationError(error) { throw new Error(error); }, describeSideraPiError: String };
  const { api } = compile(`exports.initialize = ${effect(app, "const navigationRequest = ++piConversationNavigationRequestRef.current")};`, values);
  const cleanup = api.initialize(); values.piConversationNavigationRequestRef.current++;
  recent.resolve(null); await settle(); assert.equal(applied, 0); assert.equal(listed, 0); assert.deepEqual(loading, [true]); cleanup();
});
await check("production scope-switch effect keeps restored conversation scope and clears only transient handoffs", () => {
  let cleared = 0, intent = 0, handoff = 0;
  const { api } = compile(`exports.change = ${effect(app, "researchConversationRef.current =")};`, {
    researchConversationRef: { current: "a" }, piActiveConversation: { id: "b" },
    setAgentReadingDraftIntent(value) { assert.equal(value, null); intent++; },
    setInstitutionAcquisitionHandoff(value) { assert.equal(value, null); handoff++; },
    setAgentResearchContext(value) { assert.equal(value, null); cleared++; } });
  api.change(); assert.equal(cleared, 0); assert.equal(intent, 1); assert.equal(handoff, 1);
  const store = createAgentConversationToolStore(owner("a"), catalog);
  changed(store, (state) => workspace.focusAgentHotspot(state, "spin"));
  store.select(owner("b"), catalog); const restored = store.select(owner("a"), catalog);
  assert.equal(restored.state.hotspot.focusId, "spin"); assert.equal(restored.state.researchContext, undefined);
  assert.equal(workspace.agentResearchPromptContext(null).readingContext, undefined);
});
await check("production reader rejects missing exact versions and isolates cleanup-before-load results", async () => {
  for (const disposed of [false, true]) {
    const pending = deferred(); const errors = [], papers = [], documents = [];
    const { api } = compile(`exports.load = ${effect(reader, "getPapersByIds(")};`, {
      active: true, loadedMetadataOwner: { current: undefined }, metadataOwner: "fixture-reader-owner",
      databaseDir: "D:/fixture", projectId: "project", request: { paperId: "p", versionId: "missing", nonce: 2 },
      getPapersByIds: async () => { await pending.promise; return [{ id: "p", title: "Fixture" }]; },
      getPaperDocumentSnapshot: async () => { await pending.promise; return { projectId: "project", paperId: "p", versions: [{ id: "other" }] }; },
      withDocumentReadingDeadline: (operation) => operation(), setPaper: (value) => papers.push(value), setDocuments: (value) => documents.push(value),
      setError() {}, setDocumentError: (value) => errors.push(value) });
    const cleanup = api.load(); if (disposed) cleanup(); pending.resolve(); await settle();
    // Version validity is derived from the current request, not an older metadata
    // effect closure. Execute the actual render guard and its explicit error.
    const versionError = find(reader, (node) => ts.isVariableDeclaration(node) && node.name.getText(reader) === "versionError").initializer;
    const renderGuard = find(reader, (node) => ts.isConditionalExpression(node)
      && ts.isJsxSelfClosingElement(node.whenTrue) && node.whenTrue.tagName.getText(reader) === "DocumentReaderShell").condition;
    const derived = compile(`exports.error = ${versionError.getText(reader)}; exports.canRead = ${renderGuard.getText(reader)};`, {
      versionId: "missing", reading: true, documents: documents.at(-1), documentError: errors.at(-1) }).api;
    assert.equal(Boolean(derived.error?.includes("不会替换成其他版本")), !disposed);
    assert.equal(Boolean(derived.canRead), false);
    assert.equal(papers.filter(Boolean).length, disposed ? 0 : 1);
  }
});
console.log(JSON.stringify({ status: "PASS", groups: checks.length, checks, boundaries:
  "Production code + controlled CPU/React hooks/JSX/CSS checks only; native visual/performance UNVERIFIED" }, null, 2));
