import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { createRequire } from "node:module";
import { webcrypto } from "node:crypto";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Execute the shipped pure functions AND extracted production handlers/JSX.
// No DOM, PDF renderer, provider, SQLite file, GPU, or Rust host is started.
const require = createRequire(import.meta.url);
const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");
const globals = { structuredClone, crypto: webcrypto, TextEncoder, AbortController, DOMException, setTimeout, clearTimeout,
  nativeTextPreparing: false };
function compile(source, values = {}) {
  const module = { exports: {} };
  const context = vm.createContext({ ...globals, ...values, module, exports: module.exports, require });
  vm.runInContext(ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText, context);
  return { api: module.exports, context };
}
const actionsSource = await read("src/lib/agentReadingActions.ts");
const navigationSource = await read("src/lib/documentEvidenceNavigation.ts");
const actions = compile(actionsSource).api;
const navigation = compile(navigationSource).api;
const workspace = compile(await read("src/lib/agentResearchWorkspace.ts")).api;
const shellSource = await read("src/components/DocumentReaderShell.tsx");
const agentSource = await read("src/components/AgentDualBackgroundPage.tsx");
const appSource = await read("src/App.tsx");
const ast = (name, source) => ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function find(file, predicate) {
  let result;
  const walk = (node) => { if (!result && predicate(node)) result = node; ts.forEachChild(node, walk); };
  walk(file); assert.ok(result, "production handler must exist"); return result;
}
const shellAst = ast("DocumentReaderShell.tsx", shellSource);
const agentAst = ast("AgentDualBackgroundPage.tsx", agentSource);
const appAst = ast("App.tsx", appSource);
const effect = (file, contains) => find(file, (node) => ts.isCallExpression(node)
  && node.expression.getText(file) === "useEffect" && node.arguments[0]?.getText(file).includes(contains)).arguments[0].getText(file);
const callback = (file, name) => find(file, (node) => ts.isVariableDeclaration(node) && node.name.getText(file) === name).initializer;
const jsxCallback = (file, name) => find(file, (node) => ts.isJsxAttribute(node) && node.name.text === name).initializer.expression.getText(file);
const plain = (value) => JSON.parse(JSON.stringify(value));
const hash = async (value) => Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(value))).toString("hex");
const text = { documentVersionId: "v1", documentSha256: "sha-document", pageIndex: 2, pageLabel: "3",
  sourceKind: "native", text: "Before. Exact original formula α + β = 1. After.", blocks: [] };
const quote = "Exact original formula α + β = 1.";
const anchor = { id: "anchor-a", documentVersionId: "v1", documentSha256: "sha-document", pageIndex: 2,
  pageLabel: "3", sourceKind: "native", startOffsetUtf16: text.text.indexOf(quote),
  endOffsetUtf16: text.text.indexOf(quote) + quote.length, quote, quoteSha256: await hash(quote),
  prefix: "Before. ", suffix: " After.", rects: [{ x: 0.1, y: 0.2, width: 0.5, height: 0.03 }] };
const target = { databaseDir: "fixture-only", projectId: "project-a", paperId: "paper-a" };
const manifest = { ...target, documentVersionId: "v1", versions: [{ id: "v1", sha256: "sha-document" }] };
const selectionScope = { kind: "selected-anchor", paperId: "paper-a", documentVersionId: "v1", pageIndex: 2, anchor };
const pageScope = { kind: "current-page", paperId: "paper-a", documentVersionId: "v1", pageIndex: 2 };
const origin = { workspaceKey: "project-a", conversationId: "session-a", workspaceEpoch: 4, conversationRevision: 7 };
let checks = 0;
async function check(label, run) { await run(); checks++; console.log(`PASS ${label}`); }
const settle = async () => { for (let n = 0; n < 5; n++) await new Promise((resolve) => setTimeout(resolve, 2)); };

await check("all three actions freeze the exact scope and carry bounded editable prompts", async () => {
  for (const action of ["translate-selection", "explain-selection", "summarize-page"]) {
    const scope = structuredClone(action === "summarize-page" ? pageScope : selectionScope);
    const intent = actions.createAgentReadingDraftIntent(action, scope, "Title", origin, 1);
    scope.pageIndex = 8; if (scope.anchor) scope.anchor.quote = "modified";
    assert.equal(intent.context.readingContext.pageIndex, 2);
    if (intent.context.readingContext.anchor) assert.equal(intent.context.readingContext.anchor.quote, quote);
    assert.match(intent.suggestedPrompt, action === "translate-selection" ? /简体中文/ : /区分/);
    assert.ok(!("readingContext" in intent.origin));
  }
  assert.throws(() => actions.createAgentReadingDraftIntent("translate-selection", pageScope, "Title", origin, 1));
});
await check("paper/version/hash/source/UTF16 text/hash/rects are verified before highlighting", async () => {
  navigation.validateDocumentEvidenceTarget(target, manifest, 5, anchor);
  assert.deepEqual(plain(await navigation.validateDocumentEvidenceText(anchor, text)), anchor);
  for (const bad of [{ paperId: "wrong" }, { projectId: "wrong" }, { documentVersionId: "wrong" }, { versions: [] }]) {
    assert.throws(() => navigation.validateDocumentEvidenceTarget(target, { ...manifest, ...bad }, 5, anchor));
  }
  assert.throws(() => navigation.validateDocumentEvidenceTarget(target, manifest, 2, anchor));
  for (const bad of [{ documentVersionId: "v2" }, { documentSha256: "other" }, { sourceKind: "ocr" },
    { pageIndex: 3 }, { text: "different text" }]) await assert.rejects(navigation.validateDocumentEvidenceText(anchor, { ...text, ...bad }));
  for (const bad of [{ quoteSha256: "wrong" }, { startOffsetUtf16: 0 }, { rects: [] },
    { rects: [{ x: 0.9, y: 0.9, width: 1, height: 1 }] }]) await assert.rejects(navigation.validateDocumentEvidenceText({ ...anchor, ...bad }, text));
});
await check("unavailable page text fails explicitly without OCR, indexing or larger scope", async () => {
  await assert.rejects(navigation.resolveDocumentReadingAction("summarize-page", pageScope,
    async () => ({ ...text, text: "  " }), () => true), /没有可用文字/);
  await assert.rejects(navigation.resolveDocumentReadingAction("explain-selection", selectionScope,
    async () => ({ ...text, sourceKind: "ocr" }), () => true), /文字来源不匹配/);
});
await check("asynchronous page preparation keeps the clicked page; late version/session results are rejected", async () => {
  let finish; let current = true; const scope = structuredClone(pageScope);
  const pending = navigation.resolveDocumentReadingAction("summarize-page", scope,
    () => new Promise((resolve) => { finish = resolve; }), () => current);
  scope.pageIndex = 9; finish(text);
  assert.equal((await pending).pageIndex, 2);
  const late = navigation.resolveDocumentReadingAction("summarize-page", pageScope,
    () => new Promise((resolve) => { finish = resolve; }), () => current);
  current = false; finish(text); assert.equal(await late, null);
});
await check("origin epochs fence A -> B -> A, library/project and conversation changes", async () => {
  const intent = actions.createAgentReadingDraftIntent("summarize-page", pageScope, "Title", origin, 4);
  for (const next of [{ ...origin, workspaceEpoch: 6 }, { ...origin, conversationRevision: 9 },
    { ...origin, workspaceKey: "project-b" }, { ...origin, conversationId: "session-b" }]) {
    assert.equal(actions.receiveAgentReadingDraft("", intent, next, 0), "ignore");
    assert.equal(actions.acceptAgentReadingDraft(intent, next), null);
  }
  assert.equal(actions.receiveAgentReadingDraft("", intent, origin, 4), "ignore");
  assert.equal(actions.receiveAgentReadingDraft("existing user words", intent, origin, 0), "confirm");
});

// Actual reader callback: freeze selected anchor/current page across async work, not a look-alike test implementation.
const prepareNode = callback(shellAst, "prepareReadingAction");
const prepareSource = prepareNode.arguments[0].getText(shellAst);
function makePreparation() {
  const state = { callbacks: [], errors: [], busy: [], requests: [], sheet: true, resolve: null, selectedResolve: null };
  const values = { readerActiveRef: { current: true }, presentation: "agent-tool", onPrepareReadingAction: (...args) => state.callbacks.push(args),
    activeVersionId: "v1", currentPage: 3, measuredSelection: { pageNumber: 3, text: quote },
    versionEpochRef: { current: 2 }, readingActionSequenceRef: { current: 0 }, readingActionControllerRef: {}, mountedRef: { current: true },
    paperId: "paper-a", target,
    resolveSelectionAnchor: async () => anchor,
    service: { loadPageText: (request) => { state.requests.push(request); return new Promise((resolve) => { state.resolve = resolve; }); } },
    setReadingActionBusy: (value) => state.busy.push(value), setReadingActionError: (value) => state.errors.push(value),
    setEvidenceOpen: (value) => { state.sheet = value; }, setMeasuredSelection() {}, clearNativeTextSelection() {},
    isAbortError: (error) => error?.name === "AbortError", readerErrorMessage: (error) => error.message,
    ...navigation };
  const { api, context } = compile(`exports.prepare = ${prepareSource};`, values);
  return { ...state, state, api, context };
}
await check("live reader summary handler freezes page and emits no answer or send", async () => {
  const { state, api, context } = makePreparation();
  const run = api.prepare("summarize-page"); await settle();
  context.currentPage = 9; state.resolve(text); await run;
  assert.equal(state.callbacks.length, 1); assert.equal(state.callbacks[0][1].pageIndex, 2);
  assert.equal(state.requests.length, 1); assert.equal(state.requests[0].pageIndex, 2);
  assert.equal(state.sheet, false, "modal evidence drawer closes before the main composer receives its draft");
  assert.equal(state.busy.at(-1), false);
});
await check("native text preparation blocks a scoped draft until its evidence is ready", async () => {
  const { state, api, context } = makePreparation(); context.nativeTextPreparing = true;
  await api.prepare("summarize-page"); assert.equal(state.callbacks.length, 0); assert.equal(state.requests.length, 0);
  assert.match(state.errors.at(-1), /文字准备/);
});
await check("live reader translation/explanation freeze selections and obsolete requests cannot hand off", async () => {
  for (const action of ["translate-selection", "explain-selection"]) {
    const { state, api, context } = makePreparation();
    const run = api.prepare(action); await settle(); context.measuredSelection = undefined;
    state.resolve(text); await run;
    assert.equal(state.callbacks[0][0], action); assert.equal(state.callbacks[0][1].anchor.quote, quote);
  }
  const { state, api, context } = makePreparation();
  const run = api.prepare("summarize-page"); await settle(); context.versionEpochRef.current++;
  state.resolve(text); await run; assert.equal(state.callbacks.length, 0);
});
await check("live reader repeated clicks cancel preparation, and an empty page settles as an error", async () => {
  const { state, api, context } = makePreparation();
  const first = api.prepare("summarize-page"); await settle(); const old = state.resolve;
  const second = api.prepare("summarize-page"); await settle(); old(text);
  state.resolve({ ...text, text: "" }); await Promise.all([first, second]);
  assert.equal(state.callbacks.length, 0); assert.equal(state.busy.at(-1), false);
  assert.match(state.errors.at(-1), /没有可用文字/);
  assert.equal(context.readingActionControllerRef.current, undefined);
});
await check("actual cancel-preparation button stops pending handoff and late text cannot restart it", async () => {
  const { state, api, context } = makePreparation();
  const run = api.prepare("summarize-page"); await settle();
  const cancel = find(shellAst, (node) => ts.isJsxElement(node) && node.openingElement.tagName.getText(shellAst) === "button"
    && node.children.some((child) => ts.isJsxText(child) && child.text === "取消准备"));
  const handler = cancel.openingElement.attributes.properties.find((attr) => attr.name?.text === "onClick").initializer.expression;
  vm.runInContext(ts.transpileModule(`(${handler.getText(shellAst)})();`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
  await run; state.resolve(text); await settle();
  assert.equal(state.callbacks.length, 0); assert.equal(state.busy.at(-1), false); assert.equal(context.readingActionControllerRef.current, undefined);
});
await check("changing reader owner cancels pending action without remounting the PDF or handing off stale scope", async () => {
  const { state, api, context } = makePreparation();
  const run = api.prepare("summarize-page"); await settle();
  Object.assign(context, { setInitialEvidenceBusy() {}, setInitialEvidenceError() {}, setLocalEvidenceAnchor() {}, setFocusedEvidenceAnchor() {}, setFocusedEvidencePresentation() {}, setEvidenceNavigationPage() {} });
  const reset = effect(shellAst, "setLocalEvidenceAnchor(undefined); setFocusedEvidenceAnchor(undefined)");
  vm.runInContext(ts.transpileModule(`(${reset})();`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
  await run; state.resolve(text); await settle();
  assert.equal(state.callbacks.length, 0); assert.equal(state.busy.at(-1), false);
});
await check("production selection menu exposes compact reading actions only in Agent and dispatches both correctly", async () => {
  const menu = find(shellAst, (node) => ts.isJsxElement(node) && node.openingElement.attributes.properties.some((attr) =>
    attr.name?.text === "className" && attr.initializer?.text === "document-reader-selection-menu"));
  const invoked = [], icon = () => null, noop = () => {};
  const { api, context } = compile(`exports.menu = () => (${menu.getText(shellAst)});`, {
    measuredSelection: { viewportAnchor: { left: 300, top: 200 } }, clamp: (v, min, max) => Math.min(max, Math.max(min, v)),
    window: { innerWidth: 800 }, selectionAction: undefined, evidenceMutationId: undefined,
    saveSelectionHighlight: noop, beginSelectionNote: noop, saveSelectionEvidence: noop, openSelectedEvidenceAgent: noop,
    onAskEvidence: undefined, onUseResearchScope: noop, presentation: "agent-tool", onPrepareReadingAction: noop,
    readingActionBusy: false, prepareReadingAction: (v) => invoked.push(v),
    Highlighter: icon, MessageSquare: icon, Bookmark: icon, Sparkles: icon,
  });
  const element = api.menu(), markup = renderToStaticMarkup(element);
  assert.match(markup, /阅读助手/); assert.ok(!markup.includes("textarea"));
  const details = element.props.children.at(-1), buttons = details.props.children.at(-1).props.children;
  buttons[0].props.onClick(); buttons[1].props.onClick();
  assert.deepEqual(invoked, ["translate-selection", "explain-selection"]);
  context.presentation = "standalone"; assert.ok(!renderToStaticMarkup(api.menu()).includes("阅读助手"));
});

// Run the actual App acceptance callback against live references.
function makeComposer(existing = "") {
  const state = { draft: existing, scope: { kind: "paper", paperId: "old" }, pending: null, pendingOnline: true, shown: 0, handled: [], sends: 0 };
  const values = { ...actions, readingDraftOrigin: origin, readingDraftIntent: null, draft: existing,
    consumedReadingNonceRef: { current: 0 }, getAgentReadingOrigin: () => values.readingDraftOrigin,
    agentReadingNonceRef: { current: 1 }, agentReadingAcceptedNonceRef: { current: 0 }, piConversationLoading: false,
    chooseAgentResearchContext: (value) => { state.scope = value; },
    setDraft: (value) => { state.draft = value; }, setPendingReadingDraft: (value) => { state.pending = value; },
    setPendingInstitutionSource: (value) => { state.pendingOnline = value; },
    showToolConversation: () => state.shown++, onReadingDraftIntentHandled: (value) => state.handled.push(value),
    onPromptSubmit: () => state.sends++ };
  const parent = compile(`exports.accept = ${jsxCallback(appAst, "onAcceptReadingDraft")};`, values);
  const child = compile(`exports.useReadingDraft = ${callback(agentAst, "useReadingDraft").getText(agentAst)};`, {
    ...values, onAcceptReadingDraft: parent.api.accept,
  });
  const receipt = compile(`exports.receive = ${effect(agentAst, "receiveAgentReadingDraft(")};`, {
    ...values, useReadingDraft: child.api.useReadingDraft,
  });
  const setIntent = (intent) => { receipt.context.readingDraftIntent = intent; child.context.readingDraftOrigin = values.readingDraftOrigin; };
  return { state, values, parent, child, receipt, setIntent };
}
const intent = actions.createAgentReadingDraftIntent("explain-selection", selectionScope, "Title", origin, 1);
await check("live empty composer atomically prepares scope/draft, exactly once, never auto-sends", async () => {
  const c = makeComposer(); c.setIntent(intent); c.receipt.api.receive(); c.receipt.api.receive();
  assert.equal(c.state.draft, intent.suggestedPrompt); assert.equal(c.state.scope.readingContext.anchor.quote, quote);
  assert.equal(c.state.sends, 0); assert.equal(c.parent.context.agentReadingAcceptedNonceRef.current, 1);
  assert.equal(c.state.pendingOnline, false, "reading handoff invalidates any pending online-source confirmation");
});
const confirmation = compile(await read("src/components/AgentReadingDraftConfirm.tsx")).api.AgentReadingDraftConfirm;
await check("actual confirmation JSX defaults to keeping user words and scope", async () => {
  const c = makeComposer("my unsent question"); c.setIntent(intent); c.receipt.api.receive();
  assert.equal(c.state.draft, "my unsent question"); assert.equal(c.state.scope.paperId, "old");
  const element = confirmation({ intent, onKeep: () => { c.state.pending = null; }, onUse: () => c.child.api.useReadingDraft(intent) });
  const markup = renderToStaticMarkup(React.createElement(confirmation, { intent, onKeep() {}, onUse() {} }));
  assert.ok(!markup.includes("textarea")); assert.match(markup, /保留现有问题.*使用阅读问题/);
  const buttons = element.props.children.at(-1).props.children;
  buttons[0].props.onClick(); assert.equal(c.state.draft, "my unsent question"); assert.equal(c.state.scope.paperId, "old");
  buttons[1].props.onClick(); assert.equal(c.state.draft, intent.suggestedPrompt); assert.equal(c.state.scope.kind, "document");
  assert.equal(c.state.sends, 0);
});
await check("live parent rejects stale confirmation, duplicate acceptance and preparation during session load", async () => {
  const c = makeComposer("keep this"); c.setIntent(intent); c.receipt.api.receive();
  c.values.readingDraftOrigin = { ...origin, conversationRevision: 9 };
  c.child.api.useReadingDraft(intent); assert.equal(c.state.draft, "keep this"); assert.equal(c.state.scope.paperId, "old");
  c.values.readingDraftOrigin = origin; c.parent.context.piConversationLoading = true;
  assert.equal(c.parent.api.accept(intent), false);
  c.parent.context.piConversationLoading = false;
  assert.equal(c.parent.api.accept(intent), true); assert.equal(c.parent.api.accept(intent), false);
});
await check("actual conversation-change handler fences view intent without stopping background work", async () => {
  const node = callback(appAst, "preparePiConversationChange");
  const log = [], revision = { current: 5 }, activeTurn = { current: null };
  const { api, context } = compile(`exports.change = ${node.arguments[0].getText(appAst)};`, {
    piActiveTurnRef: activeTurn, agentReadingConversationRevisionRef: revision,
    setAgentReadingDraftIntent: () => log.push("invalidated"), window: { confirm: () => false },
    setAgentTools() {},
    piRuntimeResetRef: { current: Promise.resolve() },
    flushPiTurnCheckpoints: async () => { log.push("flush"); },
    stopSideraPiSession: async () => log.push("stop"), piSessionRef: {}, setPiGenerating() {}, setPiToolApproval() {},
    setPiConversationError() {}, describeSideraPiError: String,
  });
  assert.equal(await api.change("switch"), true); assert.deepEqual(log, ["invalidated", "flush"]);
  context.piActiveTurnRef.current = { sessionId: "old", messageId: "old" };
  assert.equal(await api.change("switch"), true); assert.equal(revision.current, 7);
  assert.equal(context.piActiveTurnRef.current.messageId, "old");
  assert.equal(log.includes("stop"), false);
});
await check("draft prepared during generation cannot mutate the already frozen submitted scope", async () => {
  const sent = workspace.agentResearchPromptContext(intent.context);
  const c = makeComposer(); c.setIntent(intent); c.receipt.api.receive();
  c.state.scope.readingContext.anchor.quote = "next question selection";
  assert.equal(sent.readingContext.anchor.quote, quote); assert.equal(c.state.sends, 0);
});

const initialEffectSource = effect(shellAst, "validateDocumentEvidenceTarget(");
function makeNavigation() {
  const state = { errors: [], busy: [], focused: [], pages: [], consumed: 0, loads: [], frames: new Map(), frame: 0 };
  const page = { dataset: { readerPaintState: "ready" } };
  const viewport = { querySelector: () => page, scrollTo() {} };
  const values = { ...navigation, active: true, readerActiveRef: { current: true }, initialEvidenceAnchor: anchor, localEvidenceAnchor: undefined, activeVersionId: "v1", session: {}, presentation: "agent-tool",
    navigationAnchor: anchor, activeLocalEvidenceAnchor: undefined, evidenceNavigationOwner: "session-a:1", evidenceNavigationNonce: 1, initialEvidenceSummary: undefined,
    handledEvidenceRequestRef: {}, localEvidenceOwnerRef: {}, latestEvidenceRequestRef: { current: { anchor, owner: "session-a:1" } },
    manifest, target, pageCount: 5, pendingRestoreRef: {}, restoredEvidenceAnchorIdRef: {}, mountedRef: { current: true },
    versionEpochRef: { current: 2 }, readerPositionSequenceRef: { current: 0 }, viewportRef: { current: viewport },
    window: { requestAnimationFrame: (fn) => { const id = ++state.frame; state.frames.set(id, fn); return id; },
      cancelAnimationFrame: (id) => state.frames.delete(id) },
    service: { loadPageText: async (request) => { state.loads.push(request); return text; } },
    setInitialEvidenceBusy: (v) => state.busy.push(v), setInitialEvidenceError: (v) => state.errors.push(v),
    setCurrentPage: (v) => state.pages.push(v), setPageDraft() {}, setFocusedEvidenceAnchor: (v) => state.focused.push(v),
    setFocusedEvidencePresentation() {},
    setEvidenceNavigationPage() {}, flushSync: (run) => run(),
    scrollReaderViewportToEvidence: (_, value) => state.pages.push(value.pageIndex + 1),
    scrollReaderViewportToPage: (_, page) => state.pages.push(page), goToPage: (page) => state.pages.push(page),
    initialAnchorHandledRef: { current: () => state.consumed++ }, readerErrorMessage: (error) => error.message };
  values.ensurePageText = (pageNumber) => values.service.loadPageText({ ...target, versionId: "v1", pageIndex: pageNumber - 1 });
  const { api, context } = compile(`exports.navigate = ${initialEffectSource};`, values);
  const frames = () => { for (const [id, fn] of state.frames) { state.frames.delete(id); fn(); } };
  return { state, api, context, viewport, frames };
}
await check("actual citation handler consumes only after exact verification and successful positioning", async () => {
  const n = makeNavigation(); n.api.navigate(); assert.equal(n.state.consumed, 0); await settle();
  assert.equal(n.state.consumed, 0); n.frames(); assert.equal(n.state.consumed, 1);
  assert.equal(n.state.focused[0].quote, quote); assert.equal(n.state.pages.at(-1), 3);
  n.api.navigate(); await settle(); n.frames(); assert.equal(n.state.consumed, 1); assert.equal(n.state.loads.length, 1);
});
await check("citation page not ready can retry same request; no early consume or fake highlight", async () => {
  const n = makeNavigation(); n.viewport.querySelector = () => null; n.api.navigate(); await settle(); n.frames();
  assert.equal(n.state.consumed, 0); assert.match(n.state.errors.at(-1), /页面尚未就绪/); assert.equal(n.state.focused.length, 0);
  n.viewport.querySelector = () => ({ dataset: { readerPaintState: "ready" } }); n.api.navigate(); await settle(); n.frames(); assert.equal(n.state.consumed, 1);
});
await check("saved original evidence uses the same exact-position validator and does not consume unrelated citations", async () => {
  const n = makeNavigation(); n.context.initialEvidenceAnchor = undefined;
  n.context.setLocalEvidenceAnchor = (value) => {
    n.context.localEvidenceAnchor = value; n.context.activeLocalEvidenceAnchor = value; n.context.navigationAnchor = value;
  };
  n.context.setEvidenceOpen = () => {};
  const node = callback(shellAst, "focusEvidenceAnchor");
  vm.runInContext(ts.transpileModule(`exports.focus = ${node.arguments[0].getText(shellAst)};`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, n.context);
  n.context.exports.focus(anchor); assert.equal(n.state.focused.length, 0);
  n.api.navigate(); await settle(); n.frames(); assert.equal(n.state.focused[0].quote, quote);
  assert.equal(n.state.consumed, 0); assert.equal(n.state.pages.at(-1), 3);
});
await check("citation fingerprint/anchor failure settles visibly and does not substitute versions", async () => {
  const n = makeNavigation(); n.context.manifest = { ...manifest, versions: [] }; n.api.navigate(); await settle();
  assert.equal(n.state.consumed, 0); assert.equal(n.state.loads.length, 0); assert.equal(n.state.busy.at(-1), false);
  assert.match(n.state.errors.at(-1), /指纹不匹配/);
  const t = makeNavigation(); t.context.service.loadPageText = async () => ({ ...text, text: "invalid" });
  t.api.navigate(); await settle(); t.frames(); assert.equal(t.state.consumed, 0); assert.equal(t.state.focused.length, 0);
});
await check("unmount/version changes isolate late citation responses and pending restoration", async () => {
  const n = makeNavigation(); let finish;
  n.context.service.loadPageText = () => new Promise((resolve) => { finish = resolve; });
  const dispose = n.api.navigate(); await settle(); dispose(); finish(text); await settle(); n.frames();
  assert.equal(n.state.consumed, 0); assert.equal(n.state.focused.length, 0);
  const r = makeNavigation(); r.context.pendingRestoreRef.current = { pageNumber: 1 };
  r.api.navigate(); await settle(); assert.equal(r.state.loads.length, 0);
  r.context.pendingRestoreRef.current = undefined; r.api.navigate(); await settle(); r.frames(); assert.equal(r.state.consumed, 1);
});
await check("standalone citation handler keeps its previous behavior; no Agent-only actions are invoked", async () => {
  const n = makeNavigation(); n.context.presentation = "standalone"; n.api.navigate(); n.frames();
  assert.equal(n.state.consumed, 1); assert.equal(n.state.loads.length, 0); assert.equal(n.state.pages.at(-1), 3);
});
await check("tool close/reopen preserves version/page/zoom and consumed citation cannot pull it back", async () => {
  let tools = workspace.openAgentPaper(workspace.emptyAgentToolWorkspace(), { paperId: "paper-a", versionId: "v1", anchor });
  const nonce = tools.reader.nonce;
  tools = { ...tools, reader: { ...tools.reader, anchorConsumed: true } };
  const view = { documentVersionId: "v1", pageNumber: 4, scale: 1.25, scrollOffset: 123, updatedAtMs: 1 };
  tools = workspace.rememberAgentReaderView(tools, nonce, view);
  tools = workspace.openAgentTool(workspace.closeAgentTools(tools), "reader");
  assert.deepEqual(plain(tools.reader.view), view); assert.equal(tools.reader.anchor, undefined);
  assert.equal(workspace.rememberAgentReaderView(tools, nonce + 1, { ...view, pageNumber: 1 }), tools);
});
await check("production restoration preserves view and its delayed reapply cannot override later navigation", async () => {
  const node = effect(shellAst, "const positionSequence = readerPositionSequenceRef.current");
  const frames = [], timers = [], scrolls = [], views = [];
  const pending = { documentVersionId: "v1", pageNumber: 4, scale: 1.25, scrollOffset: 123 };
  const refs = { pendingRestoreRef: { current: pending }, readerPositionSequenceRef: { current: 0 }, restoredRef: {} };
  const { api } = compile(`exports.restore = ${node};`, {
    ...refs, active: true, readerActiveRef: { current: true }, manifest: { ...manifest, pageCount: 5, pages: [], parseState: "ready" }, session: { pageCount: 5 }, sessionError: undefined,
    manifestRequestRef: { current: { sequence: 1 } }, mountedRef: { current: true }, MIN_SCALE: 0.5, MAX_SCALE: 2.5,
    clamp: (v, min, max) => Math.min(max, Math.max(min, v)), setCurrentPage() {}, setPageDraft() {}, setScale() {}, setScrollOffset() {},
    setReaderRestoreRevision() {}, readerStateChangeRef: { current: (v) => views.push(v) },
    viewportRef: { current: { scrollTo: (v) => scrolls.push(v) } }, scrollReaderViewportToPage() {},
    window: { requestAnimationFrame: (fn) => frames.push(fn), setTimeout: (fn) => timers.push(fn), cancelAnimationFrame() {}, clearTimeout() {} },
  });
  api.restore(); while (frames.length) frames.shift()();
  assert.equal(views[0].pageNumber, 4); assert.equal(views[0].scale, 1.25); assert.equal(scrolls[0].top, 123);
  refs.readerPositionSequenceRef.current++; timers.shift()(); assert.equal(scrolls.length, 1);
});
await check("actual original-evidence save runs only on explicit action and failure always clears busy state", async () => {
  const node = callback(shellAst, "saveSelectionEvidence");
  const state = { saves: [], notices: [], busy: [], settled: [], focused: [], records: [] };
  const refs = { versionEpochRef: { current: 1 }, savedEvidenceMutationSequenceRef: { current: 0 }, selectionActionTokenRef: {} };
  const { api, context } = compile(`exports.save = ${node.arguments[0].getText(shellAst)};`, {
    ...refs, activeVersionId: "v1", measuredSelection: { pageNumber: 3, text: quote }, selectionAction: undefined, evidenceMutationId: undefined,
    beginSavedEvidenceMutationSequence: () => ++refs.savedEvidenceMutationSequenceRef.current,
    setSelectionAction: (v) => state.busy.push(v), resolveSelectionAnchor: async () => anchor,
    service: { saveEvidence: async (value) => { state.saves.push(value); return { id: "saved-a", anchor: value.anchor }; } },
    target, setSavedEvidence: (update) => { state.records = update(state.records); }, finishSelectionAction: (v) => state.focused.push(v),
    settleSavedEvidenceMutationSequence: (v) => state.settled.push(v), onNotice: (...args) => state.notices.push(args),
    readerErrorMessage: (error) => error.message,
  });
  assert.equal(state.saves.length, 0); await api.save();
  assert.equal(state.saves.length, 1); assert.equal(state.saves[0].anchor.quote, quote); assert.equal(state.busy.at(-1), undefined);
  context.service.saveEvidence = async () => { throw new Error("fixture save failed"); };
  await api.save(); assert.equal(state.busy.at(-1), undefined); assert.equal(state.notices.at(-1)[1], "error");
  assert.equal(state.records.length, 1); assert.equal(state.settled.length, 2);
});
await check("bounded reader deadlines release timers/listeners on success/abort/timeout and handle late rejection", async () => {
  const timers = new Map(); let next = 0;
  const controlled = compile(navigationSource, { setTimeout: (fn) => { const id = ++next; timers.set(id, fn); return id; },
    clearTimeout: (id) => timers.delete(id) }).api;
  const trackedController = () => {
    const controller = new AbortController(), listeners = new Set();
    const add = controller.signal.addEventListener.bind(controller.signal), remove = controller.signal.removeEventListener.bind(controller.signal);
    controller.signal.addEventListener = (type, fn, options) => { listeners.add(fn); return add(type, fn, options); };
    controller.signal.removeEventListener = (type, fn, options) => { listeners.delete(fn); return remove(type, fn, options); };
    return { controller, listeners };
  };
  const tracked = trackedController(), success = tracked.controller;
  assert.equal(await controlled.withDocumentReadingDeadline(async () => 42, success), 42); assert.equal(timers.size, 0); assert.equal(tracked.listeners.size, 0);
  const abort = new AbortController(); const canceled = controlled.withDocumentReadingDeadline(() => new Promise(() => {}), abort);
  abort.abort(); await assert.rejects(canceled, (error) => error.name === "AbortError"); assert.equal(timers.size, 0);
  const timeout = new AbortController(); let rejectLate;
  const never = controlled.withDocumentReadingDeadline(() => new Promise((_, reject) => { rejectLate = reject; }), timeout);
  await Promise.resolve(); [...timers.values()][0](); await assert.rejects(never, /超时/); assert.equal(timers.size, 0);
  assert.equal(timeout.signal.aborted, true); rejectLate(new Error("late")); await settle();
  const pre = new AbortController(); pre.abort(); let starts = 0;
  await assert.rejects(controlled.withDocumentReadingDeadline(async () => starts++, pre), (error) => error.name === "AbortError"); assert.equal(starts, 0);
});

console.log(JSON.stringify({ status: "PASS", checks, providers: "NOT CALLED", nativeAcceptance: "UNVERIFIED", performance: "UNVERIFIED" }));
