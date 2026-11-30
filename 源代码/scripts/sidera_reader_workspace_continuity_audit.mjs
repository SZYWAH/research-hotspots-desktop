import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { compile, read, plain, deferred, settle, find, elementWhere, hooks, frames,
  conversationFixture } from "./sidera_frontend_continuity_fixture.mjs";

// Real production functions, hooks and JSX. All PDF sessions/DOM/transports are
// simulated; no user PDF, native GPU, database, network or model is touched.
const agentSource = await read("src/components/AgentDualBackgroundPage.tsx");
const shellSource = await read("src/components/DocumentReaderShell.tsx");
const viewportSource = await read("src/lib/documentViewportContinuity.ts");
const workspace = compile(await read("src/lib/agentResearchWorkspace.ts")).api;
const navigation = compile(await read("src/lib/documentEvidenceNavigation.ts")).api;
const actions = compile(await read("src/lib/agentReadingActions.ts")).api;
let checks = 0;
async function check(name, work) { await work(); checks++; console.log(`PASS ${name}`); }

await check("viewport geometry warms the visible adjacent page even before observer delivery", () => {
  const clock = frames();
  const api = compile(viewportSource, clock).api;
  const listeners = new Map(); let bottom = 700;
  const pages = [[1, -2400, -1400], [2, -1380, -380], [3, -360, 640], [4, 660, 1660], [5, 1680, 2680]];
  const viewport = { clientHeight: 600, clientWidth: 800,
    getBoundingClientRect: () => ({ top: 100, bottom }),
    querySelector: () => ({}), querySelectorAll: () => pages.map(([n, top, end]) => ({
      dataset: { readerPage: String(n) }, getBoundingClientRect: () => ({ top, bottom: end, height: end - top }) })),
    addEventListener: (name, work) => listeners.set(name, work), removeEventListener: (name) => listeners.delete(name) };
  const updates = [], dispose = api.observeDocumentViewportPages(viewport, (value) => updates.push(plain(value)));
  assert.deepEqual(updates[0], [2, 3, 4]);
  listeners.get("scroll")(); listeners.get("scroll")(); clock.resize(); assert.equal(clock.pending.size, 1);
  bottom = 1700; clock.flush(); assert.deepEqual(updates.at(-1), [2, 3, 4, 5]);
  viewport.clientHeight = 0; assert.deepEqual(plain(api.documentViewportPages(viewport)), []);
  listeners.get("scroll")(); dispose(); clock.flush(); assert.equal(updates.length, 2);
  assert.equal(listeners.size, 0); assert.equal(clock.listeners.size, 0);
  assert.ok(clock.observers.every((observer) => observer.disconnected));
});

function canvasFixture() {
  const h = hooks(), gates = [], paints = [], clock = frames(); let active = 0, maximum = 0;
  const canvas = { width: 1, height: 1 }, layer = { replaceChildren() {}, style: {}, dataset: {} };
  const observers = [];
  const { node, tree } = find(shellSource, (value) => ts.isFunctionDeclaration(value) && value.name?.text === "PdfPageCanvas");
  const api = compile(`export ${node.getText(tree)}`, { ...h.react, ...clock,
    isAbortError: (error) => error?.name === "AbortError", readerErrorMessage: (error) => error.message,
    highlightFillStyle: () => "blue",
    IntersectionObserver: class { constructor(work) { observers.push(work); } observe() {} disconnect() {} },
  }).api;
  const session = { async renderPage(input) {
    active++; maximum = Math.max(maximum, active); paints.push(input); const gate = deferred(); gates.push(gate);
    canvas.width = 600 * input.scale; canvas.height = 800 * input.scale;
    try { await gate.promise; if (input.signal.aborted) throw new DOMException("Aborted", "AbortError");
      return { width: canvas.width, height: canvas.height }; } finally { active--; }
  }, async renderTextLayer() { return { width: 600, height: 800 }; } };
  const props = { session, pageNumber: 3, pageLabel: "3", width: 600, height: 800, scale: 1,
    root: {}, highlights: [], viewportRequested: true, active: true, onNearViewport() {}, onSelectionChange() {} };
  const render = () => {
    const value = h.render(api.PdfPageCanvas, { ...props });
    for (const [type, target] of [["article", {}], ["canvas", canvas], ["div", layer]]) {
      const element = elementWhere(value, (item) => item.type === type && item.props.ref);
      if (element) element.props.ref.current = target;
    }
    h.flush(); return value;
  };
  return { h, props, render, canvas, paints, gates, observers, get maximum() { return maximum; } };
}
await check("cancelled canvas paint fully settles before the next scale starts", async () => {
  const c = canvasFixture(); c.render(); assert.equal(c.paints.length, 1);
  c.props.scale = 1.25; c.render(); assert.equal(c.paints[0].signal.aborted, true); assert.equal(c.paints.length, 1);
  c.gates[0].resolve(); await settle(); assert.equal(c.paints.length, 2);
  assert.equal(c.maximum, 1); c.gates[1].resolve(); await settle();
  assert.equal(c.render().props["data-reader-paint-state"], "ready"); c.h.unmount();
});
await check("offscreen canvas is not cleared while PDF.js is still releasing it", async () => {
  const c = canvasFixture(); c.render(); c.props.viewportRequested = false; c.render();
  assert.equal(c.paints[0].signal.aborted, true); assert.equal(c.canvas.width, 600);
  c.props.viewportRequested = true; c.render(); c.gates[0].resolve(); await settle();
  assert.equal(c.paints.length, 2); assert.equal(c.canvas.width, 600); assert.equal(c.maximum, 1);
  c.gates[1].resolve(); await settle(); c.h.unmount();
});
await check("hidden completed canvas retains pixels and reopens without another PDF paint", async () => {
  const c = canvasFixture(); c.render(); c.gates[0].resolve(); await settle(); c.render();
  c.props.active = false; c.render(); assert.equal(c.canvas.width, 600);
  c.props.active = true; const value = c.render(); await settle();
  assert.equal(c.paints.length, 1); assert.equal(value.props["data-reader-paint-state"], "ready");
  assert.doesNotMatch(renderToStaticMarkup(value), /正在绘制/); c.h.unmount();
});
await check("pending paint reports a real loading phase and failed paint never claims ready", async () => {
  const c = canvasFixture(); assert.match(renderToStaticMarkup(c.render()), /正在绘制第 3 页/);
  c.gates[0].reject(new Error("fixture paint failure")); await settle();
  const value = c.render(); assert.equal(value.props["data-reader-paint-state"], "failed");
  assert.match(renderToStaticMarkup(value), /fixture paint failure/); c.h.unmount();
});

await check("production shell keeps the same keyed reader while closed or in narrow conversation view", () => {
  const section = find(agentSource, (node) => ts.isJsxElement(node)
    && node.openingElement.getText().includes('className="agent-research-workspace"'));
  const calls = [];
  const values = { toolWorkspaceOpen: true, narrowTools: false, toolView: "tool", retainToolPanel: true,
    mountedMode: null, showToolConversation() {}, toolPanel: (_, active) => {
      calls.push(active); return React.createElement("fixture-reader", { key: "session-a", active }); } };
  const { api, context } = compile(`export const layout = () => (${section.node.parent.getText(section.tree)});`, values);
  const first = elementWhere(api.layout(), (node) => node.type === "fixture-reader");
  context.toolWorkspaceOpen = false; context.mountedMode = "theory";
  const closed = api.layout(); assert.equal(closed.props.hidden, true); assert.equal(closed.props.inert, true);
  const held = elementWhere(closed, (node) => node.type === "fixture-reader");
  assert.equal(first.type, held.type); assert.equal(first.key, held.key); assert.equal(held.props.active, false);
  context.toolWorkspaceOpen = true; context.narrowTools = true; context.toolView = "conversation";
  assert.equal(api.layout().props.hidden, true);
  context.toolView = "tool"; context.mountedMode = null;
  assert.equal(elementWhere(api.layout(), (node) => node.type === "fixture-reader").props.active, true);
  context.retainToolPanel = false; context.toolWorkspaceOpen = false; assert.equal(api.layout(), false);
  context.toolWorkspaceOpen = true; context.toolView = "conversation"; assert.equal(api.layout(), false);
  assert.deepEqual(calls, [true, false, false, true]);
});
await check("production retention boundary excludes other pages, unready contexts and non-PDF tools", async () => {
  const app = await read("src/App.tsx");
  const { node, tree } = find(app, (value) => ts.isJsxAttribute(value) && value.name.text === "retainToolPanel");
  const { api, context } = compile(`export const retain = () => (${node.initializer.expression.getText(tree)});`, {
    activeView: "agent", agentToolsReady: true, agentToolsKey: "a", agentWorkspaceKey: "a",
    agentTools: { tool: "reader", reader: { versionId: "exact" } } });
  assert.equal(api.retain(), true);
  for (const change of [{ activeView: "search" }, { agentToolsReady: false }, { agentToolsKey: "b" },
    { agentTools: { tool: "hotspots" } }, { agentTools: { tool: "evidence" } },
    { agentTools: { tool: "reader", reader: { paperId: "a" } } }]) {
    const original = {}; for (const name of Object.keys(change)) original[name] = context[name];
    Object.assign(context, change); assert.equal(api.retain(), false); Object.assign(context, original);
  }
});

const readerSource = await read("src/components/AgentResearchReader.tsx");
function metadataFixture(wait = false) {
  const h = hooks(), calls = [], gate = deferred();
  const snapshot = { projectId: "project-a", paperId: "paper-a", versions: [{ id: "v1" }] };
  const { api } = compile(readerSource, {}, { react: h.react,
    "../lib/desktop": {
      async getPapersByIds(db, project, ids) { calls.push([db, project, ids]); if (wait) await gate.promise;
        return [{ id: ids[0], title: "Fixture" }]; },
      async getPaperDocumentSnapshot(input) { calls.push(input); if (wait) await gate.promise;
        return { ...snapshot, ...input }; },
    }, "../lib/documentEvidenceNavigation": navigation, "../lib/agentReadingActions": actions,
    "./DocumentReaderShell": { DocumentReaderShell() { return null; } } });
  const props = { databaseDir: "fake-a", projectId: "project-a", workspaceKey: "a", active: true,
    readingOrigin: { workspaceKey: "a", conversationId: "a", workspaceEpoch: 1, conversationRevision: 1 },
    request: { paperId: "paper-a", versionId: "v1", nonce: 1 }, service: { async saveEvidence() {} }, pdfAdapter: {} };
  const render = () => { const value = h.render(api.AgentResearchReader, { ...props }); h.flush(); return value; };
  return { h, props, render, calls, gate, snapshot };
}
await check("loaded reader metadata survives repeated close/reopen without blank loading or duplicate fetch", async () => {
  const r = metadataFixture(); r.render(); await settle(); const first = r.render();
  const before = elementWhere(first, (node) => node.props.prepareNativeTextOnOpen);
  for (let i = 0; i < 3; i++) {
    r.props.active = false; const hidden = r.render();
    assert.equal(elementWhere(hidden, (node) => node.props.prepareNativeTextOnOpen).props.active, false);
    r.props.active = true; const shown = r.render();
    const after = elementWhere(shown, (node) => node.props.prepareNativeTextOnOpen);
    assert.equal(before.type, after.type); assert.equal(before.key, after.key);
    assert.doesNotMatch(renderToStaticMarkup(shown), /正在读取论文/);
  }
  assert.equal(r.calls.length, 2); r.h.unmount();
});
await check("metadata reuse never bypasses project/library identity or explicit version retry", async () => {
  const r = metadataFixture(); r.render(); await settle(); r.render();
  r.props.request = { ...r.props.request, versionId: "missing" };
  const failure = r.render(); assert.match(renderToStaticMarkup(failure), /精确文档版本已不可用/);
  r.snapshot.versions.push({ id: "missing" });
  elementWhere(failure, (node) => node.type === "button" && node.props.children === "重试文档版本").props.onClick();
  r.render(); await settle(); assert.equal(elementWhere(r.render(), (node) => node.props.prepareNativeTextOnOpen).props.versionId, "missing");
  assert.equal(r.calls.length, 4);
  r.props.projectId = "project-b"; r.props.databaseDir = "fake-b"; r.render(); await settle(); r.render();
  assert.equal(r.calls.length, 6); assert.equal(r.calls.at(-1).projectId, "project-b"); r.h.unmount();
});
await check("closing an unresolved metadata request discards its late completion", async () => {
  const r = metadataFixture(true); r.render(); await settle(); r.props.active = false; r.render();
  r.gate.resolve(); await settle(); assert.match(renderToStaticMarkup(r.render()), /正在读取论文/);
  assert.equal(elementWhere(r.render(), (node) => node.props.prepareNativeTextOnOpen), undefined);
  r.props.active = true; r.render(); await settle(); assert.ok(elementWhere(r.render(), (node) => node.props.prepareNativeTextOnOpen));
  assert.equal(r.calls.length, 4); r.h.unmount();
});
await check("close invalidates unconsumed citation intent but retains exact version and reader view", () => {
  let state = workspace.openAgentPaper(workspace.emptyAgentToolWorkspace(), {
    paperId: "a", versionId: "v1", anchor: { id: "old", documentVersionId: "v1" }, citationSummary: "old" });
  const view = { documentVersionId: "v1", pageNumber: 2, scale: 1.25, scrollOffset: 1800 };
  state = workspace.rememberAgentReaderView(state, state.reader.nonce, view);
  const closed = workspace.closeAgentTools(state);
  assert.equal(closed.reader.anchor, undefined); assert.equal(closed.reader.citationSummary, undefined);
  assert.equal(closed.reader.versionId, "v1"); assert.deepEqual(plain(closed.reader.view), view);
  const next = workspace.openAgentPaper(closed, { paperId: "a", versionId: "v1", anchor: { id: "new" } });
  assert.equal(next.reader.nonce, closed.reader.nonce + 1); assert.equal(next.reader.anchor.id, "new");
});

const queue = compile(await read("src/lib/documentParseQueue.ts")).api;
const native = compile(await read("src/lib/documentNativeTextPreparation.ts"), {}, { "./documentParseQueue": queue }).api;
const nativeHookSource = await read("src/components/useDocumentNativeTextPreparation.ts");
function nativeFixture() {
  const h = hooks(), calls = [], gates = [], prepared = [];
  const target = { databaseDir: "fake", projectId: "p", paperId: "a", versionId: "v1" };
  const manifest = { projectId: "p", paperId: "a", documentVersionId: "v1", contentUri: "sidera-document://v1",
    versions: [{ id: "v1", sha256: "sha" }], pages: [{ textAvailable: true }], parseState: "ready" };
  const input = { enabled: true, active: true, target, manifest, ownerKey: "a", service: {
    prepareNativeText(value, signal) { const gate = deferred(); gates.push(gate); calls.push({ value, signal }); return gate.promise; },
    async loadManifest() { return manifest; } }, onPrepared: (value) => prepared.push(value) };
  const api = compile(nativeHookSource, {}, { react: h.react, "../lib/documentNativeTextPreparation": native }).api;
  const render = () => { const value = h.render(api.useDocumentNativeTextPreparation, { ...input }); h.flush(); return value; };
  const finish = (index) => gates[index].resolve({ documentVersionId: "v1", state: "ready" });
  return { h, input, render, calls, finish, prepared };
}
await check("ready native-text owner survives close/reopen without repeated preparation", async () => {
  const f = nativeFixture(); f.render(); await settle(); f.finish(0); await settle(); assert.equal(f.render().state, "ready");
  f.input.active = false; f.render(); f.input.active = true; f.render(); await settle();
  assert.equal(f.calls.length, 1); assert.equal(f.render().state, "ready"); f.h.unmount();
});
await check("close cancels only pending caller; reopen does not auto-retry cancelled native text", async () => {
  const f = nativeFixture(); f.render(); await settle(); f.render();
  f.input.active = false; f.render(); assert.equal(f.calls[0].signal.aborted, true);
  assert.equal(f.render().state, "cancelled"); f.finish(0); await settle(); assert.equal(f.prepared.length, 0);
  f.input.active = true; f.render(); await settle(); assert.equal(f.calls.length, 1);
  f.render().retry(); await settle(); f.finish(1); await settle(); assert.equal(f.render().state, "ready"); f.h.unmount();
});
await check("initially dormant reader starts native text only on its first visible activation", async () => {
  const f = nativeFixture(); f.input.active = false; f.render(); await settle(); assert.equal(f.calls.length, 0);
  f.input.active = true; f.render(); await settle(); assert.equal(f.calls.length, 1);
  f.finish(0); await settle(); assert.equal(f.render().state, "ready"); f.h.unmount();
});

await check("latest-answer follow survives tool close, reopen, expansion and exploration", async () => {
  const h = await conversationFixture(agentSource); h.render(); h.flush(); assert.equal(h.node.scrollTop, 2600);
  h.render({ toolWorkspaceOpen: true }); h.flush(); assert.equal(h.node.scrollTop, 2600);
  h.node.scrollHeight = 3400; h.render({ toolWorkspaceExpanded: true }); h.flush();
  h.node.top = 0; h.node.clientHeight = 700;
  h.render({ toolWorkspaceExpanded: false, toolWorkspaceOpen: false }); h.flush(); assert.equal(h.node.scrollTop, 2700);
  h.enter(); h.node.top = 0; h.exit(); h.flush(); assert.equal(h.node.scrollTop, 2700); h.unmount();
});
await check("reading history preserves the same paragraph across width and height reflow", async () => {
  const h = await conversationFixture(agentSource); h.render(); h.flush(); h.manual(600);
  h.node.turns[0].blocks[2].offset = 660; h.node.turns[0].blocks[2].height = 300;
  h.render({ toolWorkspaceOpen: true }); h.flush(); assert.equal(h.node.scrollTop, 870);
  h.node.clientHeight = 600; h.clock.resize(); h.flush(); assert.equal(h.node.scrollTop, 870);
  h.node.scrollHeight += 400; h.render({ visibleConversationTurns: [...h.state.visibleConversationTurns] });
  h.flush(); assert.equal(h.node.scrollTop, 870); h.unmount();
});
await check("inline Markdown list text retains its own reflow anchor instead of the following heading", async () => {
  const api = compile(await read("src/lib/conversationViewportContinuity.ts")).api;
  const node = { clientHeight: 400, scrollHeight: 2200, scrollTop: 350,
    getBoundingClientRect: () => ({ top: 100 }) };
  const blocks = [
    { tag: "h3", offset: 100, height: 24 },
    { tag: "li", offset: 150, height: 500 },
    { tag: "h3", offset: 680, height: 24 },
  ].map((block) => ({ ...block, getBoundingClientRect() {
    return { top: 100 + this.offset - node.scrollTop,
      bottom: 100 + this.offset + this.height - node.scrollTop, height: this.height };
  } }));
  const turn = { dataset: { turnId: "inline-list-turn" },
    getBoundingClientRect: () => ({ top: 100 - node.scrollTop, bottom: 1300 - node.scrollTop, height: 1200 }),
    querySelectorAll: (selector) => blocks.filter((block) => selector.split(", ").includes(block.tag)) };
  node.querySelectorAll = () => [turn];
  const view = api.captureConversationViewport(node);
  assert.equal(view.blockIndex, 1); assert.equal(view.blockFraction, 0.4);
  blocks[1].offset = 250; blocks[1].height = 800;
  api.restoreConversationViewport(node, view); assert.equal(node.scrollTop, 570);
});
await check("hidden zero-height scroll cannot erase saved history or latest-follow intent", async () => {
  const h = await conversationFixture(agentSource); h.render(); h.flush(); h.manual(600);
  h.render({ narrowTools: true, toolWorkspaceOpen: true, toolView: "tool" });
  h.node.clientHeight = 0; h.node.top = 0; h.onScroll(); h.flush();
  h.node.clientHeight = 400; h.render({ toolView: "conversation" }); h.flush(); assert.equal(h.node.scrollTop, 600);
  h.unmount();
});
await check("new user turn follows latest; owner changes discard historical viewport and stale RAF", async () => {
  const h = await conversationFixture(agentSource); h.render(); h.flush(); h.manual(600);
  h.node.scrollHeight = 3500; h.render({ visibleConversationTurns: [{}, {}, {}] }); h.flush(); assert.equal(h.node.scrollTop, 3100);
  h.manual(600); h.clock.resize(); const late = [...h.clock.pending.values()];
  h.render({ activeConversationId: "b" }); h.flush(); assert.equal(h.node.scrollTop, 3100);
  h.node.top = 200; for (const fn of late) fn(); assert.equal(h.node.scrollTop, 200);
  h.unmount(); assert.equal(h.clock.pending.size, 0); assert.ok(h.clock.observers.every((value) => value.disconnected));
});
await check("dormant reader rejects late reading-action and position callbacks before effect cleanup", () => {
  const preparation = find(shellSource, (node) => ts.isVariableDeclaration(node) && node.name.getText() === "prepareReadingAction");
  const calls = [];
  const api = compile(`export const prepare = ${preparation.node.initializer.arguments[0].getText(preparation.tree)};`, {
    readerActiveRef: { current: false }, onPrepareReadingAction: (...args) => calls.push(args) }).api;
  assert.doesNotThrow(() => api.prepare("summarize-page")); assert.equal(calls.length, 0);
  const restoration = find(shellSource, (node) => ts.isCallExpression(node) && node.expression.getText() === "useEffect"
    && node.arguments[0]?.getText().includes("const positionSequence = readerPositionSequenceRef.current"));
  const restore = compile(`export const restore = ${restoration.node.arguments[0].getText(restoration.tree)};`, {
    active: false, pendingRestoreRef: { current: { pageNumber: 2 } } }).api;
  assert.equal(restore.restore(), undefined);
});
console.log(JSON.stringify({ status: "PASS", checks, productionCodeExecuted: true,
  nativeContinuity: "UNVERIFIED", performance: "UNVERIFIED", modelCalls: 0, networkCalls: 0, pdfGpuStarted: false }));
