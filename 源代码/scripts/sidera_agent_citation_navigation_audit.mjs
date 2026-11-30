import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Real shipped state functions, component hooks/JSX and navigation lifecycle.
// Mock DOM/paint readiness only: no native PDF/GPU, database, model or network.
const require = createRequire(import.meta.url);
const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");
const plain = (value) => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const settle = async () => { for (let n = 0; n < 6; n++) await new Promise((resolve) => setTimeout(resolve, 2)); };
function compile(source, values = {}, imports = {}) {
  const module = { exports: {} };
  const context = vm.createContext({ crypto: webcrypto, TextEncoder, structuredClone, AbortController, DOMException,
    setTimeout, clearTimeout, ...values, module, exports: module.exports,
    require: (name) => name in imports ? imports[name] : require(name) });
  vm.runInContext(ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText, context);
  return { api: module.exports, context };
}
function find(source, predicate) {
  const tree = ts.createSourceFile("production.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let result;
  function walk(node) { if (!result && predicate(node, tree)) result = node; ts.forEachChild(node, walk); }
  walk(tree); assert.ok(result, "production node exists"); return { node: result, tree };
}
function walkElement(element, visit) {
  if (!React.isValidElement(element)) return;
  visit(element);
  React.Children.forEach(element.props.children, (child) => walkElement(child, visit));
}
function elementWhere(element, predicate) { let found; walkElement(element, (node) => { if (predicate(node)) found = node; }); return found; }
function hooks() {
  let cursor = 0; const slots = [], pending = [];
  const react = { ...React,
    useRef(value) { const index = cursor++; return slots[index] ??= { current: value }; },
    useState(value) { const index = cursor++; if (!(index in slots)) slots[index] = typeof value === "function" ? value() : value;
      return [slots[index], (next) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }]; },
    useMemo(fn, deps) { const index = cursor++, old = slots[index];
      if (!old || deps.some((value, i) => !Object.is(value, old.deps[i]))) slots[index] = { value: fn(), deps };
      return slots[index].value; },
    useEffect(fn, deps) { const index = cursor++, old = slots[index];
      if (!old || deps.some((value, i) => !Object.is(value, old.deps[i]))) pending.push(() => {
        old?.cleanup?.(); slots[index] = { deps, cleanup: fn() };
      }); },
  };
  return { react, render(fn, props) { cursor = 0; return fn(props); }, flush() { while (pending.length) pending.shift()(); },
    unmount() { for (const slot of slots) slot?.cleanup?.(); } };
}
const workspace = compile(await read("src/lib/agentResearchWorkspace.ts")).api;
const navigationSource = await read("src/lib/documentEvidenceNavigation.ts");
const navigation = compile(navigationSource).api;
const actions = compile(await read("src/lib/agentReadingActions.ts")).api;
const readerSource = await read("src/components/AgentResearchReader.tsx");
const toolsSource = await read("src/components/AgentResearchTools.tsx");
const shellSource = await read("src/components/DocumentReaderShell.tsx");
const canvasNode = find(shellSource, (node) => ts.isFunctionDeclaration(node) && node.name?.text === "PdfPageCanvas");
const canvasSource = `export ${canvasNode.node.getText(canvasNode.tree)}`;
const colorNode = find(await read("src/lib/documentPdfJsAdapter.ts"), (node) => ts.isFunctionDeclaration(node) && node.name?.text === "highlightFillStyle");
const highlightFillStyle = compile(colorNode.node.getText(colorNode.tree)).api.highlightFillStyle;
const effectNode = find(shellSource, (node, tree) => ts.isCallExpression(node) && node.expression.getText(tree) === "useEffect"
  && node.arguments[0]?.getText(tree).includes("validateDocumentEvidenceTarget("));
const navigationEffect = effectNode.node.arguments[0].getText(effectNode.tree);
const target = { databaseDir: "fixture-only", projectId: "project-a", paperId: "paper-a" };
const manifest = { ...target, documentVersionId: "v1", versions: [{ id: "v1", sha256: "document-sha" }] };
const text = { documentVersionId: "v1", documentSha256: "document-sha", pageIndex: 1, sourceKind: "native",
  text: "Before. Exact original passage. After.", pageLabel: "2", spans: [] };
const quote = "Exact original passage.";
const anchor = { id: "a1", documentVersionId: "v1", documentSha256: "document-sha", sourceKind: "native",
  pageIndex: 1, pageLabel: "2", startOffsetUtf16: text.text.indexOf(quote), endOffsetUtf16: text.text.indexOf(quote) + quote.length,
  quote, quoteSha256: Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(quote))).toString("hex"),
  rects: [{ x: 0.12, y: 0.45, width: 0.35, height: 0.03 }], prefix: "Before. ", suffix: " After." };
const view = { documentVersionId: "v1", pageNumber: 4, scale: 1.25, scrollOffset: 1500, updatedAtMs: 1 };
let checks = 0;
async function check(label, test) { await test(); checks++; console.log(`PASS ${label}`); }

await check("same exact document retains zoom/position, but every click has a fresh navigation request", async () => {
  let state = workspace.openAgentPaper(workspace.emptyAgentToolWorkspace(), { paperId: "paper-a", title: "Title", versionId: "v1" });
  state = workspace.rememberAgentReaderView(state, 1, view);
  state.reader.anchorConsumed = true;
  const next = workspace.openAgentPaper(state, { paperId: "paper-a", versionId: "v1", anchor });
  assert.deepEqual(plain(next.reader.view), view); assert.equal(next.reader.title, "Title");
  assert.equal(next.reader.nonce, 2); assert.notEqual(next.reader.anchorConsumed, true);
  for (const request of [{ paperId: "paper-b", versionId: "v1" }, { paperId: "paper-a", versionId: "v2" }, { paperId: "paper-a" }]) {
    assert.equal(workspace.openAgentPaper(state, request).reader.view, undefined);
  }
  assert.equal(workspace.rememberAgentReaderView(next, 1, view), next);
});

await check("actual tool JSX uses document identity, not navigation nonce, for reader lifetime", async () => {
  const harness = hooks();
  const tools = compile(toolsSource, {}, { react: harness.react,
    "../lib/agentResearchWorkspace": workspace, "../lib/desktop": {} }).api;
  let state = workspace.openAgentPaper(workspace.emptyAgentToolWorkspace(), { paperId: "paper-a", versionId: "v1", anchor, view });
  const props = { ...target, workspaceKey: "workspace-a", state, onChange(update) { state = update(state); } };
  const first = elementWhere(harness.render(tools.AgentResearchTools, props), (node) => Boolean(node.props.request));
  state = workspace.openAgentPaper(state, { paperId: "paper-a", versionId: "v1", anchor }); props.state = state;
  const second = elementWhere(harness.render(tools.AgentResearchTools, props), (node) => Boolean(node.props.request));
  assert.equal(first.key, second.key); assert.equal(first.type, second.type);
  first.props.onInitialAnchorHandled(1); assert.notEqual(state.reader.anchorConsumed, true);
  second.props.onInitialAnchorHandled(2); assert.equal(state.reader.anchorConsumed, true);
  second.props.onVersionChange("v2"); assert.equal(state.reader.versionId, "v2");
  assert.equal(state.reader.anchor, undefined); assert.equal(state.reader.view, undefined);
  props.workspaceKey = "workspace-b";
  assert.notEqual(elementWhere(harness.render(tools.AgentResearchTools, props), (node) => Boolean(node.props.request)).key, first.key);
});

function readerHarness(pending = false) {
  const harness = hooks(), gate = deferred(), calls = [], versions = [];
  const snapshot = { ...target, versions: [{ id: "v1" }, { id: "v2" }] };
  const reader = compile(readerSource, {}, {
    react: harness.react, "../lib/desktop": {
      async getPapersByIds(...args) { calls.push(["paper", ...args]); if (pending) await gate.promise; return [{ id: "paper-a", title: "Title" }]; },
      async getPaperDocumentSnapshot(input) { calls.push(["versions", input]); if (pending) await gate.promise; return snapshot; },
    }, "../lib/documentEvidenceNavigation": navigation, "../lib/agentReadingActions": actions,
    "./DocumentReaderShell": { DocumentReaderShell() { return null; } },
  }).api;
  const props = { ...target, workspaceKey: "workspace-a", request: { paperId: "paper-a", versionId: "v1", nonce: 1, anchor, view },
    readingOrigin: { workspaceKey: "workspace-a", conversationId: "session-a", workspaceEpoch: 1, conversationRevision: 1 },
    service: { async saveEvidence() {} }, pdfAdapter: {}, onVersionChange: (id) => versions.push(id), onInitialAnchorHandled() {} };
  const render = () => { const element = harness.render(reader.AgentResearchReader, props); harness.flush(); return element; };
  return { harness, props, render, calls, gate, versions };
}
await check("actual reader hooks reuse metadata and PDF child across same-version citation clicks", async () => {
  const r = readerHarness(); r.render(); await settle(); const before = r.render();
  const first = elementWhere(before, (node) => Boolean(node.props.evidenceNavigationNonce));
  r.props.request = { ...r.props.request, nonce: 2, anchor: { ...anchor, id: "a2" } };
  const after = r.render(); const second = elementWhere(after, (node) => Boolean(node.props.evidenceNavigationNonce));
  assert.equal(r.calls.length, 2); assert.equal(first.type, second.type); assert.equal(first.key, second.key);
  assert.equal(second.props.versionId, "v1"); assert.equal(second.props.evidenceNavigationNonce, 2);
  assert.equal(second.props.initialReaderState.scale, 1.25);
  assert.doesNotMatch(renderToStaticMarkup(after), /正在读取论文与已有文档版本/);
  r.harness.unmount();
});
await check("same-paper new version is controlled; missing exact version never silently substitutes", async () => {
  const r = readerHarness(); r.render(); await settle(); r.render();
  r.props.request = { paperId: "paper-a", versionId: "v2", nonce: 2 };
  assert.equal(elementWhere(r.render(), (node) => Boolean(node.props.prepareNativeTextOnOpen)).props.versionId, "v2");
  r.props.request = { paperId: "paper-a", versionId: "missing", nonce: 3 };
  const element = r.render(); assert.equal(elementWhere(element, (node) => Boolean(node.props.prepareNativeTextOnOpen)), undefined);
  assert.match(renderToStaticMarkup(element), /精确文档版本已不可用/); assert.equal(r.calls.length, 2); r.harness.unmount();
});
await check("metadata completions cannot resurrect an unmounted reader", async () => {
  const r = readerHarness(true); r.render(); await settle(); r.harness.unmount(); r.gate.resolve(); await settle();
  assert.match(renderToStaticMarkup(r.render()), /正在读取论文与已有文档版本/); r.harness.unmount();
});
await check("parent recording an internally selected version does not load it twice; real target changes still load", async () => {
  const node = find(shellSource, (item, tree) => ts.isCallExpression(item) && item.expression.getText(tree) === "useEffect"
    && item.arguments[0].getText(tree).includes("loadManifest(initialVersionId)"));
  const calls = [], service = {};
  const { api, context } = compile(`export const load = ${node.node.arguments[0].getText(node.tree)};`, {
    target, service, initialVersionId: "v2", manifestRef: { current: { documentVersionId: "v2" } },
    loadedManifestOwnerRef: { current: { target, service } }, loadManifest: (id) => calls.push(id),
  });
  api.load(); assert.deepEqual(calls, []);
  context.initialVersionId = "v1"; api.load(); assert.deepEqual(calls, ["v1"]);
  context.initialVersionId = "v2"; context.target = { ...target, databaseDir: "other-library" }; api.load();
  assert.deepEqual(calls, ["v1", "v2"]);
  context.target = target; context.service = {}; api.load(); assert.equal(calls.length, 3);
});

function canvasHarness(pageNumber = 2, delayed = false) {
  const harness = hooks(), paint = deferred(), layers = [], renders = [], observers = [];
  const canvas = { width: 1, height: 1 }, layer = { replaceChildren() {}, dataset: {}, style: {} }, frame = {};
  const session = { async renderPage(input) { renders.push(input); canvas.width = 750; canvas.height = 1000;
      if (delayed) await paint.promise; return { width: 750, height: 1000 }; },
    async renderTextLayer(input) { layers.push(input); return { width: 750, height: 1000 }; } };
  const api = compile(canvasSource, { ...harness.react, highlightFillStyle,
    isAbortError: (error) => error?.name === "AbortError", readerErrorMessage: (error) => error.message,
    IntersectionObserver: class { constructor(callback) { observers.push(callback); } observe() {} disconnect() {} },
    window: { requestAnimationFrame() {} },
  }).api;
  const props = { session, pageNumber, pageLabel: String(pageNumber), width: 600, height: 800, scale: 1.25,
    root: {}, highlights: [], onNearViewport() {}, onSelectionChange() {} };
  const render = (flush = true) => {
    const element = harness.render(api.PdfPageCanvas, props);
    walkElement(element, (node) => {
      if (node.props.ref) node.props.ref.current = node.type === "canvas" ? canvas : node.type === "article" ? frame : layer;
    });
    if (flush) harness.flush(); return element;
  };
  return { harness, props, render, session, paint, canvas, renders, layers, observers };
}
await check("changing highlights updates real overlay JSX without repainting PDF or text", async () => {
  const c = canvasHarness(); c.render(); await settle(); c.render();
  const width = c.canvas.width;
  c.props.highlights = [{ ...anchor.rects[0], colorToken: "yellow" }];
  const element = c.render(); await settle();
  assert.equal(c.renders.length, 1); assert.equal(c.layers.length, 1); assert.equal(c.canvas.width, width);
  assert.equal(c.renders[0].highlights, undefined);
  const markup = renderToStaticMarkup(element);
  assert.match(markup, /highlight-layer/); assert.match(markup, /left:12%;top:45%;width:35%;height:3%/);
  assert.match(markup, /rgba\(245, 194, 66, 0.28\)/); c.harness.unmount();
});
await check("paint readiness is PDF completion, not faster text-layer completion", async () => {
  const c = canvasHarness(8, true); c.props.requestedForNavigation = true; c.render(); await settle();
  assert.equal(c.render().props["data-reader-paint-state"], "loading"); assert.equal(c.layers.length, 1);
  c.paint.resolve(); await settle(); assert.equal(c.render().props["data-reader-paint-state"], "ready");
  assert.equal(c.renders.length, 1); c.harness.unmount();
});
await check("cold-page warming renders only its canvas; entering viewport does not render it twice", async () => {
  const c = canvasHarness(8); c.render(); await settle(); assert.equal(c.renders.length, 0);
  c.props.requestedForNavigation = true; c.render(); await settle(); assert.equal(c.renders.length, 1);
  c.observers[0]([{ isIntersecting: true }]); c.props.requestedForNavigation = false; c.render(); await settle();
  assert.equal(c.renders.length, 1); assert.equal(c.layers.length, 1);
  c.observers[0]([{ isIntersecting: false }]); c.render(); assert.equal(c.canvas.width, 1); c.harness.unmount();
});
await check("late aborted canvas paint cannot claim readiness or overwrite new scale", async () => {
  const c = canvasHarness(2, true); c.render(); c.props.scale = 1.5; c.render();
  assert.equal(c.renders[0].signal.aborted, true); c.harness.unmount(); c.paint.resolve(); await settle();
  assert.equal(c.render(false).props["data-reader-paint-state"], "loading"); c.harness.unmount();
});

function navigationFixture() {
  const observers = new Set(), timers = new Map(), frames = new Map(); let timerId = 0, frameId = 0;
  const events = [], loads = [], warmed = [], errors = [], busy = [], consumed = [];
  const page = { dataset: { readerPaintState: "ready" }, getBoundingClientRect: () => ({ top: 300, left: -50, width: 750, height: 1000 }) };
  const viewport = { scrollTop: 700, scrollLeft: 0, clientHeight: 600, clientWidth: 700,
    getBoundingClientRect: () => ({ top: 100, left: 0 }), querySelector: () => page,
    scrollTo(value) { events.push(["scroll", value]); this.scrollTop = value.top; this.scrollLeft = value.left ?? this.scrollLeft; } };
  const controlled = compile(navigationSource, {
    setTimeout: (fn) => { const id = ++timerId; timers.set(id, fn); return id; }, clearTimeout: (id) => timers.delete(id),
    MutationObserver: class { constructor(callback) { this.callback = callback; } observe(node) { this.page = node; observers.add(this); } disconnect() { observers.delete(this); } },
  }).api;
  const values = { ...controlled, active: true, readerActiveRef: { current: true }, activeVersionId: "v1", session: {}, manifest, target, pageCount: 10,
    presentation: "agent-tool", nativeTextPreparing: false, navigationAnchor: anchor, activeLocalEvidenceAnchor: undefined,
    evidenceNavigationOwner: "session-a:1", evidenceNavigationNonce: 1, initialEvidenceAnchor: anchor, initialEvidenceSummary: undefined,
    pendingRestoreRef: {}, handledEvidenceRequestRef: {}, restoredEvidenceAnchorIdRef: {},
    latestEvidenceRequestRef: { current: { anchor, owner: "session-a:1" } },
    mountedRef: { current: true }, versionEpochRef: { current: 1 }, readerPositionSequenceRef: { current: 0 },
    viewportRef: { current: viewport }, ensurePageText: async (number) => { loads.push(number); return { ...text, pageIndex: number - 1 }; },
    setEvidenceNavigationPage: (number) => warmed.push(number), setInitialEvidenceBusy: (value) => busy.push(value),
    setInitialEvidenceError: (value) => errors.push(value), setCurrentPage: (number) => events.push(["page", number]), setPageDraft() {},
    setFocusedEvidenceAnchor: (value) => events.push(["highlight", value.id]),
    setFocusedEvidencePresentation() {},
    flushSync(run) { events.push(["begin-commit"]); run(); events.push(["end-commit"]); },
    readerErrorMessage: (error) => error.message, initialAnchorHandledRef: { current: (nonce) => { consumed.push(nonce); events.push(["consume", nonce]); } },
    goToPage: (number) => events.push(["page", number]), window: {
      requestAnimationFrame: (fn) => { const id = ++frameId; frames.set(id, fn); return id; }, cancelAnimationFrame: (id) => frames.delete(id),
    },
  };
  const { api, context } = compile(`export const navigate = ${navigationEffect};`, values);
  const flushFrames = () => { for (const [id, fn] of frames) { frames.delete(id); fn(); } };
  const setPaint = (state) => { page.dataset.readerPaintState = state; for (const observer of [...observers]) observer.callback(); };
  const request = (value, nonce) => {
    context.navigationAnchor = value; context.initialEvidenceAnchor = value;
    context.evidenceNavigationOwner = `session-a:${nonce}`; context.evidenceNavigationNonce = nonce;
    context.latestEvidenceRequestRef.current = { anchor: value, owner: context.evidenceNavigationOwner };
    return api.navigate();
  };
  return { api, context, controlled, page, viewport, events, loads, warmed, errors, busy, consumed, observers, timers,
    flushFrames, setPaint, request, frames };
}
await check("verified painted quote commits page/highlight, then scrolls once, then consumes exact nonce", async () => {
  const n = navigationFixture(); n.api.navigate(); await settle(); assert.deepEqual(n.events, []); n.flushFrames();
  assert.deepEqual(n.events.map((event) => event[0]), ["begin-commit", "page", "highlight", "end-commit", "scroll", "consume"]);
  assert.equal(n.events.find((event) => event[0] === "scroll")[1].top, 1302);
  assert.deepEqual(n.consumed, [1]); assert.equal(n.timers.size, 0);
  n.api.navigate(); await settle(); n.flushFrames(); assert.deepEqual(n.consumed, [1]); assert.equal(n.loads.length, 1);
});
await check("cold reference keeps current page until paint is ready; no early blank-page jump", async () => {
  const n = navigationFixture(); n.setPaint("idle"); const dispose = n.api.navigate(); await settle();
  assert.deepEqual(n.warmed, [2]); assert.equal(n.viewport.scrollTop, 700); assert.deepEqual(n.events, []);
  assert.equal(n.observers.size, 1); n.setPaint("ready"); await settle(); n.flushFrames();
  assert.deepEqual(n.consumed, [1]); assert.equal(n.observers.size, 0); dispose();
});
await check("last click wins even before old effect cleanup; A to B to A is not mistaken for old A", async () => {
  const n = navigationFixture(), gate = deferred(); n.context.ensurePageText = () => gate.promise;
  const old = n.api.navigate(); await settle(); const b = { ...anchor, id: "b" };
  n.request(b, 2); n.request(anchor, 3); gate.resolve(text); await settle(); n.flushFrames();
  assert.deepEqual(n.consumed, [3]); assert.deepEqual(n.events.filter((event) => event[0] === "highlight"), [["highlight", "a1"]]); old();
});
await check("repeated click of the same anchor is a fresh request but unrelated rerenders do not reposition", async () => {
  const n = navigationFixture(); n.api.navigate(); await settle(); n.flushFrames();
  n.request(anchor, 2); await settle(); n.flushFrames(); assert.deepEqual(n.consumed, [1, 2]);
  n.api.navigate(); await settle(); n.flushFrames(); assert.equal(n.consumed.length, 2);
});
await check("wrong document/hash/page/quote leave current page and highlight intact and request unconsumed", async () => {
  for (const changes of [{ documentSha256: "wrong" }, { documentVersionId: "v2" }, { pageIndex: 50 }, { quoteSha256: "wrong" }]) {
    const n = navigationFixture(); n.request({ ...anchor, ...changes }, 2); await settle(); n.flushFrames();
    assert.equal(n.consumed.length, 0); assert.deepEqual(n.events, []); assert.equal(n.busy.at(-1), false);
    assert.equal(n.viewport.scrollTop, 700); assert.ok(n.errors.at(-1)); assert.equal(n.timers.size, 0);
  }
});
await check("missing or failed target page ends clearly and retry can position the same reference", async () => {
  for (const missing of [true, false]) {
    const n = navigationFixture(); if (missing) n.viewport.querySelector = () => null; else n.setPaint("failed");
    n.api.navigate(); await settle(); assert.equal(n.consumed.length, 0); assert.equal(n.busy.at(-1), false); assert.ok(n.errors.at(-1));
    n.viewport.querySelector = () => n.page; n.setPaint("ready"); n.api.navigate(); await settle(); n.flushFrames(); assert.deepEqual(n.consumed, [1]);
  }
});
await check("cancel/unmount/version/context change release readiness observer and discard late work", async () => {
  const n = navigationFixture(); n.setPaint("loading"); const dispose = n.api.navigate(); await settle();
  assert.equal(n.observers.size, 1); dispose(); await settle(); assert.equal(n.observers.size, 0); assert.equal(n.timers.size, 0);
  n.setPaint("ready"); await settle(); n.flushFrames(); assert.equal(n.consumed.length, 0);
  for (const mutate of [(r) => r.mountedRef.current = false, (r) => r.versionEpochRef.current++,
    (r) => r.latestEvidenceRequestRef.current = { anchor, owner: "different-session" }]) {
    const late = navigationFixture(), gate = deferred(); late.context.ensurePageText = () => gate.promise;
    const cleanup = late.api.navigate(); await settle(); mutate(late.context); gate.resolve(text); await settle(); late.flushFrames();
    assert.deepEqual(late.events, []); assert.equal(late.consumed.length, 0); cleanup();
  }
});
await check("never-painted page uses existing 60-second deadline and frees observer/timer, no new limit", async () => {
  const n = navigationFixture(); n.setPaint("loading"); n.api.navigate(); await settle();
  assert.equal(n.observers.size, 1); [...n.timers.values()][0](); await settle(); n.flushFrames();
  assert.equal(n.observers.size, 0); assert.equal(n.timers.size, 0); assert.match(n.errors.at(-1), /超时/);
  assert.equal(n.busy.at(-1), false); n.setPaint("ready"); await settle(); assert.equal(n.consumed.length, 0);
});
await check("actual bounded page-text cache is reused between citations, failure evicts only its entry", async () => {
  const node = find(shellSource, (item) => ts.isVariableDeclaration(item) && item.name.getText() === "ensurePageText");
  const callback = node.node.initializer.arguments[0].getText(node.tree);
  const cache = new Map(), loads = [];
  const { api, context } = compile(`export const load = ${callback};`, { activeVersionId: "v1", target, pageTextCacheRef: { current: cache },
    service: { async loadPageText(input) { loads.push(input); return { ...text, pageIndex: input.pageIndex }; } } });
  await api.load(2); await api.load(2); assert.equal(loads.length, 1);
  for (let n = 3; n < 12; n++) await api.load(n); assert.equal(cache.size, 8);
  context.service.loadPageText = async () => { throw new Error("fixture unavailable"); };
  await assert.rejects(api.load(20), /unavailable/); assert.equal(cache.has("v1\u000020"), false);
});

console.log(JSON.stringify({ status: "PASS", checks, productionCodeExecuted: true, nativeContinuity: "UNVERIFIED",
  performance: "UNVERIFIED", modelCalls: 0, networkCalls: 0, pdfGpuStarted: false }));
