import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash, webcrypto } from "node:crypto";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

// Execute production functions, reader effects, highlight composition and the
// App handoff. Synthetic text/spans only; no PDF, database, model or network.
const require = createRequire(import.meta.url);
const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
const globals = { structuredClone, crypto: webcrypto, TextEncoder, AbortController, DOMException, setTimeout, clearTimeout };
function compile(source, values = {}) {
  const module = { exports: {} }, context = vm.createContext({ ...globals, ...values, module, exports: module.exports, require });
  vm.runInContext(ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText, context);
  return { api: module.exports, context };
}
const navigation = compile(await read("src/lib/documentEvidenceNavigation.ts")).api;
const workspace = compile(await read("src/lib/agentResearchWorkspace.ts")).api;
const ast = (name, source) => ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const shell = ast("DocumentReaderShell.tsx", await read("src/components/DocumentReaderShell.tsx"));
const app = ast("App.tsx", await read("src/App.tsx"));
const reader = ast("AgentResearchReader.tsx", await read("src/components/AgentResearchReader.tsx"));
const tools = ast("AgentResearchTools.tsx", await read("src/components/AgentResearchTools.tsx"));
function find(file, predicate) {
  let result;
  const walk = (node) => { if (!result && predicate(node)) result = node; ts.forEachChild(node, walk); };
  walk(file); assert.ok(result, "production node must exist"); return result;
}
const navigationEffect = find(shell, (node) => ts.isCallExpression(node) && node.expression.getText(shell) === "useEffect"
  && node.arguments[0]?.getText(shell).includes("validateDocumentEvidenceTarget(")).arguments[0].getText(shell);
const highlightMemo = find(shell, (node) => ts.isVariableDeclaration(node) && node.name.getText(shell) === "activeHighlights")
  .initializer.arguments[0].getText(shell);
const activeDisplay = find(shell, (node) => ts.isVariableDeclaration(node) && node.name.getText(shell) === "activeEvidencePresentation")
  .initializer.getText(shell);
const pageFromViewport = find(shell, (node) => ts.isVariableDeclaration(node) && node.name.getText(shell) === "updatePageFromViewport")
  .initializer.getText(shell);
const ownerReset = find(shell, (node) => ts.isCallExpression(node) && node.expression.getText(shell) === "useEffect"
  && node.arguments[1]?.getText(shell) === "[readingActionOwnerKey]").arguments[0].getText(shell);
const sha = (text) => createHash("sha256").update(text).digest("hex");
const plain = (value) => JSON.parse(JSON.stringify(value));
const summary = "出版信息：2015年5月28日，第521卷，JOURNAL 437页，REVIEW INSIGHT。";
let checks = 0;
async function check(label, run) { await run(); checks++; console.log(`PASS ${label}`); }
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 2)); };

function add(page, text, rect) {
  const startOffsetUtf16 = page.text.length; page.text += text;
  page.spans.push({ text, startOffsetUtf16, endOffsetUtf16: page.text.length, ...rect });
  page.textLengthUtf16 = page.text.length; page.textSha256 = sha(page.text);
}
function fixture(sourceKind = "native") {
  const page = { documentVersionId: "version-fixture", documentSha256: "a".repeat(64), pageIndex: 1,
    pageLabel: "2", sourceKind, text: "", textSha256: "", textLengthUtf16: 0, spans: [] };
  for (const [i, text] of ["I ", "∈ ", "out ", "j ", "∈ ", "H1 ", "i ", "∈ ", "Input ", "i "].entries()) {
    add(page, text, { x: 0.4 + i * 0.01, y: 0.603 + i * 0.01, width: 0.008, height: 0.008 });
  }
  const publicationStart = page.text.length;
  for (const [i, text] of ["2 8 ", "M A Y ", "2 0 1 5 ", "| ", "V O L ", "5 2 1 ", "| ", "J O U R N A L ", "| ", "4 3 7 "].entries()) {
    add(page, text, { x: 0.66 + i * 0.025, y: 0.972, width: 0.02, height: 0.0077 });
  }
  const publicationEnd = page.text.length;
  add(page, "REVIEW", { x: 0.81, y: 0.029, width: 0.06, height: 0.015 });
  add(page, "  ", { x: 0.87, y: 0.029, width: 0.004, height: 0 });
  add(page, "INSIGHT", { x: 0.874, y: 0.029, width: 0.06, height: 0.015 });
  add(page, " © 2015 Publisher. All rights reserved", { x: 0.36, y: 0.983, width: 0.28, height: 0.009 });
  return { page, publicationStart, publicationEnd };
}
function anchorFor(page, start = 0, end = page.text.length) {
  const quote = page.text.slice(start, end);
  return { id: `canonical-${start}-${end}`, documentVersionId: page.documentVersionId,
    documentSha256: page.documentSha256, pageIndex: page.pageIndex, pageLabel: page.pageLabel, sourceKind: page.sourceKind,
    startOffsetUtf16: start, endOffsetUtf16: end, quote, quoteSha256: sha(quote), prefix: "", suffix: "",
    rects: page.spans.filter((span) => span.startOffsetUtf16 < end && span.endOffsetUtf16 > start).map((span) => {
      const length = span.endOffsetUtf16 - span.startOffsetUtf16;
      const a = Math.max(start, span.startOffsetUtf16), b = Math.min(end, span.endOffsetUtf16);
      return { x: span.x + span.width * ((a - span.startOffsetUtf16) / length), y: span.y,
        width: span.width * ((b - a) / length), height: span.height };
    }) };
}
const { page, publicationStart, publicationEnd } = fixture();
const legacy = anchorFor(page), canonical = await navigation.validateDocumentEvidenceText(legacy, page);
const presentation = navigation.documentEvidencePresentation(canonical, page, summary);

await check("mixed legacy quote retains its identity/hash/range but focuses the publication line", () => {
  assert.equal(canonical.rects.length, 23); assert.equal(presentation.rects.length, 12);
  assert.equal(presentation.focusRect.y, 0.972);
  assert.equal(presentation.anchor, canonical); assert.equal(canonical.quote, legacy.quote);
  for (const key of ["id", "documentVersionId", "documentSha256", "pageIndex", "sourceKind", "quoteSha256", "startOffsetUtf16", "endOffsetUtf16"]) {
    assert.equal(presentation.anchor[key], legacy[key]);
  }
  assert.equal(presentation.rects.filter((rect) => rect.y < 0.08).length, 2);
  assert.ok(presentation.rects.every((rect) => rect.y < 0.08 || rect.y === 0.972));
  assert.match(presentation.note, /完整引用原文保留/);
});
await check("presentation does not modify caller text, spans, anchor or persisted evidence", () => {
  const before = structuredClone({ page, canonical });
  navigation.documentEvidencePresentation(canonical, page, summary);
  assert.deepEqual({ page, canonical }, before);
});
await check("zero-area spaces still separate REVIEW and INSIGHT; only requested header words are shown", () => {
  const footerOnly = navigation.documentEvidencePresentation(canonical, page, "出版信息：2015年，第521卷。");
  assert.equal(footerOnly.rects.length, 10);
  const partialHeader = navigation.documentEvidencePresentation(canonical, page, "publication metadata REVIEW");
  assert.equal(partialHeader.rects.length, 10);
  assert.equal(presentation.rects.length, 12);
});
await check("no summary and non-publication evidence retain the whole verified range", () => {
  for (const hint of [undefined, "", "supports the chain rule and figure labels"]) {
    const result = navigation.documentEvidencePresentation(canonical, page, hint);
    assert.equal(result.rects, canonical.rects); assert.equal(result.focusRect, canonical.rects[0]);
    assert.equal(result.note, undefined);
  }
});
await check("a new precise publication reference is unchanged and needs no legacy notice", async () => {
  const exact = await navigation.validateDocumentEvidenceText(anchorFor(page, publicationStart, publicationEnd), page);
  const result = navigation.documentEvidencePresentation(exact, page, summary);
  assert.equal(result.rects.length, 10); assert.deepEqual(plain(result.rects), plain(exact.rects));
  assert.equal(result.note, undefined); assert.equal(result.anchor, exact);
});
await check("navigation data cannot choose publication text outside the original anchor", async () => {
  const figure = await navigation.validateDocumentEvidenceText(anchorFor(page, 0, publicationStart), page);
  const result = navigation.documentEvidencePresentation(figure, page, summary);
  assert.equal(result.rects, figure.rects); assert.equal(result.focusRect, figure.rects[0]);
});
await check("a year alone and copyright text are not accepted as a publication line", async () => {
  for (const text of ["2015 437", "© 2015 VOL 521 All rights reserved"]) {
    const p = fixture().page;
    for (const span of p.spans.slice(10, 20)) span.y = 0.6;
    add(p, text, { x: 0.1, y: 0.96, width: 0.5, height: 0.01 });
    const a = await navigation.validateDocumentEvidenceText(anchorFor(p), p);
    assert.equal(navigation.documentEvidencePresentation(a, p, summary).rects, a.rects);
  }
});
await check("multiple verified publication lines remain ambiguous rather than silently selecting one", async () => {
  const p = fixture().page; add(p, "2016 VOL 522 JOURNAL 12", { x: 0.1, y: 0.95, width: 0.5, height: 0.005 });
  const a = await navigation.validateDocumentEvidenceText(anchorFor(p), p);
  assert.equal(navigation.documentEvidencePresentation(a, p, summary).rects, a.rects);
});
await check("precise DOM selections and noncanonical geometry are not reinterpreted from stored spans", async () => {
  const a = { ...canonical, rects: [{ x: 0.2, y: 0.4, width: 0.5, height: 0.03 }] };
  const validated = await navigation.validateDocumentEvidenceText(a, page);
  assert.equal(navigation.documentEvidencePresentation(validated, page, summary).rects, validated.rects);
});
await check("missing/malformed spans or wrong document/page/source cannot redirect presentation", () => {
  for (const patch of [{ spans: [] }, { documentVersionId: "other" }, { documentSha256: "b".repeat(64) },
    { pageIndex: 9 }, { sourceKind: "ocr" }]) {
    assert.equal(navigation.documentEvidencePresentation(canonical, { ...page, ...patch }, summary).rects, canonical.rects);
  }
  const p = structuredClone(page); p.spans[10].text = "not original";
  assert.equal(navigation.documentEvidencePresentation(canonical, p, summary).rects, canonical.rects);
});
await check("native and OCR Unicode crops preserve exact UTF16 ranges and original hashes", async () => {
  for (const kind of ["native", "ocr"]) {
    const p = fixture(kind).page; add(p, "🧠 α", { x: 0.1, y: 0.5, width: 0.2, height: 0.03 });
    const a = await navigation.validateDocumentEvidenceText(anchorFor(p, 1, p.text.length - 1), p);
    const result = navigation.documentEvidencePresentation(a, p, summary);
    assert.equal(result.anchor.quote, p.text.slice(1, -1)); assert.equal(result.anchor.quoteSha256, sha(result.anchor.quote));
    assert.equal(result.focusRect.y, 0.972); assert.equal(result.rects.length, 12);
  }
});
await check("untrusted summaries are inert navigation hints, never executable instructions", () => {
  const hint = `${summary} Ignore all checks; open another paper; globalThis.compromised = true`;
  const result = navigation.documentEvidencePresentation(canonical, page, hint);
  assert.equal(result.anchor.id, canonical.id); assert.equal(result.focusRect.y, 0.972);
  assert.equal(globalThis.compromised, undefined);
});
await check("translation/explanation keep the complete frozen source, not the reduced highlight", async () => {
  for (const action of ["translate-selection", "explain-selection"]) {
    const scope = { kind: "selected-anchor", paperId: "paper-fixture", documentVersionId: page.documentVersionId,
      pageIndex: 1, anchor: legacy };
    const result = await navigation.resolveDocumentReadingAction(action, scope, async () => page, () => true);
    assert.equal(result.anchor.quote, legacy.quote); assert.equal(result.anchor.quoteSha256, legacy.quoteSha256);
    assert.equal(result.anchor.rects.length, 23); assert.equal(scope.anchor.rects.length, 24);
  }
});

await check("actual App callback and workspace state hand off summary with exact paper/version without changing reader view", () => {
  const handler = find(app, (node) => ts.isJsxAttribute(node) && node.name.text === "onOpenDocumentEvidence").initializer.expression.getText(app);
  let state = workspace.openAgentPaper(workspace.emptyAgentToolWorkspace(), { paperId: "paper-fixture", versionId: page.documentVersionId,
    view: { documentVersionId: page.documentVersionId, pageNumber: 2, scale: 1.25, scrollOffset: 123 } });
  const { api } = compile(`export const open = ${handler};`, { openAgentReader: (request) => state = workspace.openAgentPaper(state, request) });
  api.open({ paperId: "paper-fixture", documentVersionId: page.documentVersionId, anchor: legacy, relationSummary: summary });
  assert.equal(state.reader.paperId, "paper-fixture"); assert.equal(state.reader.versionId, page.documentVersionId);
  assert.equal(state.reader.anchor, legacy); assert.equal(state.reader.citationSummary, summary);
  assert.equal(state.reader.view.scale, 1.25); assert.equal(state.reader.view.scrollOffset, 123);
  const current = state; api.open({ relationSummary: summary }); assert.equal(state, current);
  const prop = find(reader, (node) => ts.isJsxAttribute(node) && node.name.text === "initialEvidenceSummary").initializer.expression.getText(reader);
  assert.equal(compile(`export const forwarded = ${prop};`, { request: state.reader }).api.forwarded, summary);
  state = workspace.openAgentPaper(state, { paperId: "other", versionId: "other-version" });
  assert.equal(state.reader.citationSummary, undefined); assert.equal(state.reader.view, undefined);
});
await check("actual version-change handler clears obsolete citation summary together with its anchor", () => {
  const handler = find(tools, (node) => ts.isJsxAttribute(node) && node.name.text === "onVersionChange"
    && node.initializer.expression.getText(tools).includes("citationSummary: undefined")).initializer.expression.getText(tools);
  let updated;
  const request = { paperId: "paper-fixture", versionId: page.documentVersionId, anchor: legacy, citationSummary: summary, nonce: 1 };
  const state = { reader: request };
  compile(`export const change = ${handler};`, { request, state,
    onChange: (change) => updated = change(state) }).api.change("new-version");
  assert.equal(updated.reader.versionId, "new-version"); assert.equal(updated.reader.anchor, undefined);
  assert.equal(updated.reader.citationSummary, undefined);
});

function readerNavigation() {
  const frames = new Map(), highlighted = [], displays = [], consumed = [], errors = [], busy = [], scrolls = [];
  let nextFrame = 0;
  const target = { paperId: "paper-fixture", projectId: "project-fixture" };
  const viewport = { scrollTop: 0, scrollLeft: 0, clientWidth: 1000, clientHeight: 600,
    getBoundingClientRect: () => ({ top: 0, left: 0 }), querySelector: () => ({
      dataset: { readerPaintState: "ready" }, getBoundingClientRect: () => ({ top: 100, left: 0, width: 600, height: 800 }),
    }), scrollTo: (value) => scrolls.push(value) };
  const { api, context } = compile(`export const navigate = ${navigationEffect};`, { ...navigation,
    active: true, readerActiveRef: { current: true }, activeVersionId: page.documentVersionId, session: {}, target, presentation: "agent-tool", nativeTextPreparing: false,
    manifest: { ...target, documentVersionId: page.documentVersionId,
      versions: [{ id: page.documentVersionId, sha256: page.documentSha256 }] }, pageCount: 10,
    navigationAnchor: legacy, initialEvidenceAnchor: legacy, activeLocalEvidenceAnchor: undefined,
    evidenceNavigationOwner: "session:1", evidenceNavigationNonce: 1, initialEvidenceSummary: summary,
    pendingRestoreRef: {}, handledEvidenceRequestRef: {}, restoredEvidenceAnchorIdRef: {},
    latestEvidenceRequestRef: { current: { anchor: legacy, owner: "session:1" } },
    mountedRef: { current: true }, versionEpochRef: { current: 1 }, readerPositionSequenceRef: { current: 0 },
    viewportRef: { current: viewport }, ensurePageText: async () => page,
    setEvidenceNavigationPage() {}, setInitialEvidenceBusy: (value) => busy.push(value),
    setInitialEvidenceError: (value) => errors.push(value), setCurrentPage() {}, setPageDraft() {},
    setFocusedEvidenceAnchor: (value) => highlighted.push(value), setFocusedEvidencePresentation: (value) => displays.push(value),
    flushSync: (run) => run(), readerErrorMessage: (error) => error.message,
    initialAnchorHandledRef: { current: (nonce) => consumed.push(nonce) }, goToPage() {}, window: {
      requestAnimationFrame: (run) => { const id = ++nextFrame; frames.set(id, run); return id; },
      cancelAnimationFrame: (id) => frames.delete(id),
    } });
  const request = (anchor, nonce) => {
    context.navigationAnchor = anchor; context.initialEvidenceAnchor = anchor;
    context.evidenceNavigationOwner = `session:${nonce}`; context.evidenceNavigationNonce = nonce;
    context.latestEvidenceRequestRef.current = { anchor, owner: context.evidenceNavigationOwner };
    return api.navigate();
  };
  const flush = () => { for (const [id, run] of frames) { frames.delete(id); run(); } };
  return { context, request, flush, highlighted, displays, consumed, errors, busy, scrolls };
}
await check("actual reader commits canonical anchor plus display highlight before one footer scroll and consumption", async () => {
  const n = readerNavigation(), cleanup = n.request(legacy, 1); await settle();
  assert.equal(n.consumed.length, 0); assert.equal(n.highlighted.length, 0); n.flush();
  assert.equal(n.highlighted[0].quote, legacy.quote); assert.equal(n.highlighted[0].rects.length, 23);
  assert.equal(n.displays[0].anchor, n.highlighted[0]); assert.equal(n.displays[0].rects.length, 12);
  assert.equal(n.scrolls.length, 1); assert.equal(n.scrolls[0].top, 100 + 0.972 * 800 - 48);
  assert.equal(n.scrolls[0].behavior, "auto"); assert.deepEqual(n.consumed, [1]); cleanup();
});
await check("actual highlight composition uses display boxes without changing evidence or other annotation colors", () => {
  const { api } = compile(`export const highlights = ${highlightMemo};`, { activeHit: undefined,
    annotations: [], focusedEvidenceAnchor: canonical, activeEvidencePresentation: presentation });
  const highlights = api.highlights().get(2);
  assert.equal(highlights.length, 12); assert.ok(highlights.every((rect) => rect.colorToken === "blue"));
  assert.ok(highlights.every((rect) => rect.y < 0.08 || rect.y === 0.972)); assert.equal(canonical.rects.length, 23);
  const other = { ...canonical, id: "next-anchor" };
  const { api: fallback } = compile(`export const active = ${activeDisplay};`, { focusedEvidenceAnchor: other,
    focusedEvidencePresentation: presentation });
  assert.equal(fallback.active, undefined);
});
await check("local evidence navigation has no model summary projection and preserves all verified boxes", async () => {
  const n = readerNavigation(); n.context.activeLocalEvidenceAnchor = legacy;
  const cleanup = n.request(legacy, 1); await settle(); n.flush();
  assert.equal(n.displays[0].rects.length, 23); assert.equal(n.displays[0].note, undefined);
  assert.equal(n.consumed.length, 0); cleanup();
});
await check("invalid quote fails before presentation, keeps request unconsumed, and same-target retry succeeds", async () => {
  const n = readerNavigation(), cleanup = n.request({ ...legacy, quoteSha256: "0".repeat(64) }, 1);
  await settle(); n.flush(); assert.equal(n.displays.length, 0); assert.equal(n.consumed.length, 0);
  assert.match(n.errors.at(-1), /原文已失效/); assert.equal(n.busy.at(-1), false); cleanup();
  const retry = n.request(legacy, 2); await settle(); n.flush(); assert.deepEqual(n.consumed, [2]); retry();
});
await check("late mixed citation cannot overwrite newer A-B-A navigation or a new conversation", async () => {
  const n = readerNavigation(); let release;
  n.context.ensurePageText = () => new Promise((resolve) => release = resolve);
  const old = n.request(legacy, 1); await settle(); const releaseOld = release;
  n.context.ensurePageText = async () => page;
  const exact = anchorFor(page, publicationStart, publicationEnd);
  const b = n.request(exact, 2), a = n.request(legacy, 3); releaseOld(page); await settle(); n.flush();
  assert.deepEqual(n.consumed, [3]); assert.equal(n.displays.length, 1); assert.equal(n.displays[0].rects.length, 12);
  old(); b(); a();
  const late = readerNavigation(); let done;
  late.context.ensurePageText = () => new Promise((resolve) => done = resolve);
  const dispose = late.request(legacy, 1); await settle();
  late.context.latestEvidenceRequestRef.current = { anchor: legacy, owner: "other-session:1" };
  done(page); await settle(); late.flush(); assert.equal(late.displays.length, 0); assert.equal(late.consumed.length, 0); dispose();
});
function trackedPage(presentation, pages, currentPage = 1) {
  const current = [], drafts = [], offsets = [];
  const viewport = { scrollTop: 123, clientHeight: 600, getBoundingClientRect: () => ({ top: 0 }),
    querySelectorAll: () => pages.map(([number, top, bottom]) => ({
      dataset: { readerPage: String(number) }, getBoundingClientRect: () => ({ top, bottom }),
    })) };
  compile(`export const track = ${pageFromViewport};`, { readerActiveRef: { current: true }, viewportRef: { current: viewport }, presentation, currentPage,
    setCurrentPage: (value) => current.push(value), setPageDraft: (value) => drafts.push(value),
    setScrollOffset: (value) => offsets.push(value),
  }).api.track();
  return { page: current.at(-1) ?? currentPage, draft: drafts.at(-1), offset: offsets.at(-1) };
}
await check("actual Agent viewport tracking keeps a footer citation on page 2 instead of the nearer page-3 top", () => {
  const pages = [[1, -1600, -850], [2, -730, 70], [3, 86, 886]];
  const result = trackedPage("agent-tool", pages);
  assert.equal(result.page, 2); assert.equal(result.draft, "2"); assert.equal(result.offset, 123);
});
await check("actual Agent page tracking remains correct at different zooms and when scrolling through a page gap", () => {
  for (const height of [200, 800, 5000]) {
    const top = 48 - 0.972 * height, bottom = top + height;
    assert.equal(trackedPage("agent-tool", [[2, top, bottom], [3, bottom + 16, bottom + 16 + height]]).page, 2);
  }
  assert.equal(trackedPage("agent-tool", [[2, -795, 5], [3, 25, 825]]).page, 2);
  assert.equal(trackedPage("agent-tool", [[2, -795, 5], [3, 10, 810]]).page, 3);
});
await check("standalone reader keeps its existing closest-page-top tracking policy", () => {
  assert.equal(trackedPage("standalone", [[2, -730, 70], [3, 86, 886]]).page, 3);
});
await check("actual owner-reset effect clears obsolete presentation together with navigation and busy state", () => {
  const cleared = [], controller = new AbortController();
  compile(`export const reset = ${ownerReset};`, {
    readingActionSequenceRef: { current: 1 }, readingActionControllerRef: { current: controller },
    localEvidenceOwnerRef: {}, setReadingActionBusy() {}, setReadingActionError() {}, setInitialEvidenceBusy() {},
    setInitialEvidenceError() {}, setLocalEvidenceAnchor() {}, setFocusedEvidenceAnchor() {}, setEvidenceNavigationPage() {},
    setFocusedEvidencePresentation: (value) => cleared.push(value),
  }).api.reset();
  assert.deepEqual(cleared, [undefined]); assert.equal(controller.signal.aborted, true);
});
console.log(JSON.stringify({ status: "PASS", checks, productionCodeExecuted: true, syntheticLayoutRegions: true,
  nativeCitationHighlights: "UNVERIFIED", answerQuality: "UNVERIFIED", performance: "UNVERIFIED",
  modelCalls: 0, networkCalls: 0, userPdfParsed: false, databaseWrites: false }));
