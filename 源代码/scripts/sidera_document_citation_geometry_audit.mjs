import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash, webcrypto } from "node:crypto";
import vm from "node:vm";
import ts from "typescript";

// Synthetic page text/spans only. Execute the shipped validator and reading
// action; no model, PDF parsing, GPU, database writes, or external requests.
const source = await readFile(new URL("../src/lib/documentEvidenceNavigation.ts", import.meta.url), "utf8");
const module = { exports: {} };
vm.runInContext(ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
} }).outputText, vm.createContext({ module, exports: module.exports, crypto: webcrypto,
  TextEncoder, structuredClone, AbortController, DOMException, setTimeout, clearTimeout }));
const navigation = module.exports;
const plain = (value) => JSON.parse(JSON.stringify(value));
const sha = (value) => createHash("sha256").update(value).digest("hex");
const geometryError = /引用位置坐标无效/;
let checks = 0;
async function check(label, run) { await run(); checks++; console.log(`PASS ${label}`); }

function pageText(sourceKind = "native") {
  return { documentVersionId: "version-fixture", documentSha256: "a".repeat(64), pageIndex: 1,
    pageLabel: "2", sourceKind, text: "", textSha256: "", textLengthUtf16: 0, spans: [] };
}
function add(page, text, rect) {
  const startOffsetUtf16 = page.text.length;
  page.text += text;
  page.spans.push({ text, startOffsetUtf16, endOffsetUtf16: page.text.length, ...rect });
  page.textLengthUtf16 = page.text.length; page.textSha256 = sha(page.text);
}
function anchorFromSpans(page, start = 0, end = page.text.length) {
  const quote = page.text.slice(start, end);
  return { id: `anchor-${start}-${end}`, documentVersionId: page.documentVersionId,
    documentSha256: page.documentSha256, pageIndex: page.pageIndex, pageLabel: page.pageLabel,
    sourceKind: page.sourceKind, startOffsetUtf16: start, endOffsetUtf16: end,
    quote, quoteSha256: sha(quote), prefix: page.text.slice(Math.max(0, start - 4), start), suffix: page.text.slice(end, end + 4),
    rects: page.spans.filter((span) => span.startOffsetUtf16 < end && span.endOffsetUtf16 > start).map((span) => {
      const length = span.endOffsetUtf16 - span.startOffsetUtf16;
      const selectedStart = Math.max(start, span.startOffsetUtf16), selectedEnd = Math.min(end, span.endOffsetUtf16);
      return { x: span.x + span.width * ((selectedStart - span.startOffsetUtf16) / length), y: span.y,
        width: span.width * ((selectedEnd - selectedStart) / length), height: span.height };
    }) };
}
function sevenPassages() {
  const page = pageText(), anchors = [], counts = [0, 0, 4, 24, 18, 76, 16];
  for (const [index, count] of counts.entries()) {
    const start = page.text.length, y = 0.1 + index * 0.1;
    add(page, `Passage ${index + 1} α🧠`, { x: 0.1, y, width: 0.25, height: 0.025 });
    for (let n = 0; n < count; n++) add(page, " ", { x: 0.35 + n * 0.001, y, width: 0.0005, height: 0 });
    add(page, " exact ending.\n", { x: 0.45, y, width: 0.25, height: 0.025 });
    anchors.push(anchorFromSpans(page, start, page.text.length));
  }
  return { page, anchors, counts };
}
const { page, anchors, counts } = sevenPassages();
for (const [index, anchor] of anchors.entries()) {
  await check(`legacy citation ${index + 1} removes only its ${counts[index]} empty spacing boxes`, async () => {
    const originalAnchor = structuredClone(anchor), originalPage = structuredClone(page);
    const result = await navigation.validateDocumentEvidenceText(anchor, page);
    assert.equal(result.rects.length, anchor.rects.length - counts[index]);
    assert.equal(result.id, anchor.id); assert.equal(result.quote, anchor.quote);
    assert.equal(result.quoteSha256, anchor.quoteSha256);
    assert.deepEqual(plain({ ...result, rects: anchor.rects }), originalAnchor);
    assert.deepEqual(anchor, originalAnchor); assert.deepEqual(page, originalPage);
    assert.ok(result.rects.every((rect) => rect.width > 0 && rect.height > 0));
    // Already-clean anchors are idempotent, including those from the new backend.
    assert.deepEqual(plain(await navigation.validateDocumentEvidenceText(result, page)), plain(result));
  });
}
await check("already-valid precise selection does not require canonical span geometry", async () => {
  const precise = { ...anchors[0], rects: [{ x: 0.2, y: 0.15, width: 0.2, height: 0.03 }] };
  assert.deepEqual(plain(await navigation.validateDocumentEvidenceText(precise, { ...page, spans: [] })), precise);
});
await check("native and OCR sources retain Unicode whitespace, UTF-16 offsets and cropped glyph boxes", async () => {
  for (const sourceKind of ["native", "ocr"]) {
    const p = pageText(sourceKind);
    add(p, "A🧠", { x: 0.1, y: 0.2, width: 0.1, height: 0.04 });
    add(p, " ", { x: 0.2, y: 0.2, width: 0.01, height: 0 });
    add(p, "\t", { x: 0.21, y: 0.2, width: 0, height: 0.04 });
    add(p, "\u00a0\n", { x: 0.21, y: 0.2, width: 0.01, height: 0 });
    add(p, "BC", { x: 0.23, y: 0.2, width: 0.1, height: 0.04 });
    const a = anchorFromSpans(p, 1, 8), result = await navigation.validateDocumentEvidenceText(a, p);
    assert.equal(result.quote, "🧠 \t\u00a0\nB"); assert.equal(result.rects.length, 2);
    assert.ok(Math.abs(result.rects[0].width - 0.1 * 2 / 3) < 1e-12);
    assert.ok(Math.abs(result.rects[1].width - 0.05) < 1e-12);
  }
});
await check("drawable whitespace is not removed and the first drawable quote position drives scrolling", async () => {
  const p = pageText();
  add(p, " ", { x: 0.1, y: 0.05, width: 0.01, height: 0 });
  add(p, "Text", { x: 0.2, y: 0.4, width: 0.2, height: 0.03 });
  add(p, " ", { x: 0.4, y: 0.4, width: 0.01, height: 0.03 });
  const result = await navigation.validateDocumentEvidenceText(anchorFromSpans(p), p);
  assert.equal(result.rects.length, 2); assert.equal(result.rects[0].y, 0.4);
  let scroll;
  navigation.scrollReaderViewportToEvidence({ scrollTop: 0, scrollLeft: 0, clientWidth: 1000, clientHeight: 600,
    getBoundingClientRect: () => ({ top: 0, left: 0 }), querySelector: () => ({
      getBoundingClientRect: () => ({ top: 100, left: 0, width: 600, height: 800 }),
    }), scrollTo: (value) => scroll = value }, result);
  assert.equal(scroll.top, 372); assert.equal(scroll.behavior, "auto");
});
await check("zero-area real glyphs fail instead of being discarded or assigned guessed height", async () => {
  const p = pageText(); add(p, "Real text", { x: 0.1, y: 0.2, width: 0.3, height: 0 });
  await assert.rejects(navigation.validateDocumentEvidenceText(anchorFromSpans(p), p), geometryError);
});
await check("zero-area spacing cannot hide negative, non-finite or out-of-page coordinates", async () => {
  for (const patch of [{ x: -0.1 }, { y: -0.1 }, { x: NaN }, { width: Infinity }, { width: -0.1 }, { x: 1.2 }]) {
    const p = pageText(); add(p, "X", { x: 0.1, y: 0.2, width: 0.1, height: 0.04 });
    add(p, " ", { x: 0.2, y: 0.2, width: 0.01, height: 0, ...patch });
    await assert.rejects(navigation.validateDocumentEvidenceText(anchorFromSpans(p), p), geometryError);
  }
});
await check("unrelated, reordered or invented zero rectangles cannot be repaired", async () => {
  const a = anchors[2];
  const changed = structuredClone(a); changed.rects[1].x += 0.01;
  const reordered = structuredClone(a); [reordered.rects[1], reordered.rects[2]] = [reordered.rects[2], reordered.rects[1]];
  const added = structuredClone(a); added.rects.push({ x: 0.1, y: 0.2, width: 0.01, height: 0 });
  for (const anchor of [changed, reordered, added]) {
    await assert.rejects(navigation.validateDocumentEvidenceText(anchor, page), geometryError);
  }
});
await check("missing, mismatched or malformed page spans do not authorize legacy-coordinate repair", async () => {
  for (const mutate of [(p) => p.spans = [], (p) => delete p.spans, (p) => p.spans[5].text = "not original",
    (p) => p.spans[5].startOffsetUtf16 -= 0.5, (p) => p.spans[5].endOffsetUtf16 = p.text.length + 1]) {
    const p = structuredClone(page); mutate(p);
    await assert.rejects(navigation.validateDocumentEvidenceText(anchors[2], p), geometryError);
  }
});
await check("document, source, page, original quote and hash checks still run before spacing repair", async () => {
  for (const patch of [{ documentVersionId: "other" }, { documentSha256: "b".repeat(64) }, { pageIndex: 2 },
    { sourceKind: "ocr" }, { quote: "not original" }, { quoteSha256: "0".repeat(64) }, { startOffsetUtf16: -1 }]) {
    await assert.rejects(navigation.validateDocumentEvidenceText({ ...anchors[2], ...patch }, page),
      /来源不匹配|原文已失效/);
  }
});
await check("all-whitespace and rectangle-free references cannot yield fictitious highlights", async () => {
  const p = pageText(); add(p, " \t", { x: 0.2, y: 0.2, width: 0.01, height: 0 });
  await assert.rejects(navigation.validateDocumentEvidenceText(anchorFromSpans(p), p), /原文已失效/);
  await assert.rejects(navigation.validateDocumentEvidenceText({ ...anchors[0], rects: [] }, page), geometryError);
});
await check("translation and explanation prepare the same complete quote, not a silently shortened draft", async () => {
  for (const action of ["translate-selection", "explain-selection"]) {
    const scope = { kind: "selected-anchor", paperId: "paper-fixture", documentVersionId: page.documentVersionId,
      pageIndex: page.pageIndex, anchor: anchors[2] };
    const prepared = await navigation.resolveDocumentReadingAction(action, scope, async () => page, () => true);
    assert.equal(prepared.anchor.quote, anchors[2].quote); assert.equal(prepared.anchor.quoteSha256, anchors[2].quoteSha256);
    assert.equal(prepared.anchor.rects.length, 2); assert.equal(scope.anchor.rects.length, 6);
    assert.equal(await navigation.resolveDocumentReadingAction(action, scope, async () => page, () => false), null);
  }
});

// Also run the actual reader effect: its returned repaired anchor must be the
// one highlighted/scrolled, and failure must not consume a pending request.
const shellSource = await readFile(new URL("../src/components/DocumentReaderShell.tsx", import.meta.url), "utf8");
const tree = ts.createSourceFile("DocumentReaderShell.tsx", shellSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let effect;
function findEffect(node) {
  if (!effect && ts.isCallExpression(node) && node.expression.getText(tree) === "useEffect"
    && node.arguments[0]?.getText(tree).includes("validateDocumentEvidenceTarget(")) effect = node.arguments[0].getText(tree);
  ts.forEachChild(node, findEffect);
}
findEffect(tree); assert.ok(effect, "production reader navigation effect exists");
function readerNavigation() {
  const frames = new Map(), highlighted = [], consumed = [], errors = [], busy = [], scrolls = [];
  let nextFrame = 0;
  const target = { paperId: "paper-fixture", projectId: "project-fixture" };
  const viewport = { scrollTop: 0, scrollLeft: 0, clientWidth: 1000, clientHeight: 600,
    getBoundingClientRect: () => ({ top: 0, left: 0 }), querySelector: () => ({
      dataset: { readerPaintState: "ready" }, getBoundingClientRect: () => ({ top: 100, left: 0, width: 600, height: 800 }),
    }), scrollTo: (value) => scrolls.push(value) };
  const module = { exports: {} }, values = { ...navigation, module, exports: module.exports,
    structuredClone, AbortController, DOMException, setTimeout, clearTimeout,
    active: true, readerActiveRef: { current: true }, activeVersionId: page.documentVersionId, session: {}, target, presentation: "agent-tool", nativeTextPreparing: false,
    manifest: { ...target, documentVersionId: page.documentVersionId,
      versions: [{ id: page.documentVersionId, sha256: page.documentSha256 }] }, pageCount: 10,
    navigationAnchor: anchors[0], initialEvidenceAnchor: anchors[0], activeLocalEvidenceAnchor: undefined,
    evidenceNavigationOwner: "session:1", evidenceNavigationNonce: 1, initialEvidenceSummary: undefined,
    pendingRestoreRef: {}, handledEvidenceRequestRef: {}, restoredEvidenceAnchorIdRef: {},
    latestEvidenceRequestRef: { current: { anchor: anchors[0], owner: "session:1" } },
    mountedRef: { current: true }, versionEpochRef: { current: 1 }, readerPositionSequenceRef: { current: 0 },
    viewportRef: { current: viewport }, ensurePageText: async () => page,
    setEvidenceNavigationPage() {}, setInitialEvidenceBusy: (value) => busy.push(value),
    setInitialEvidenceError: (value) => errors.push(value), setCurrentPage() {}, setPageDraft() {},
    setFocusedEvidenceAnchor: (value) => highlighted.push(value), flushSync: (run) => run(),
    setFocusedEvidencePresentation() {},
    readerErrorMessage: (error) => error.message, initialAnchorHandledRef: { current: (nonce) => consumed.push(nonce) },
    goToPage() {}, window: {
      requestAnimationFrame: (run) => { const id = ++nextFrame; frames.set(id, run); return id; },
      cancelAnimationFrame: (id) => frames.delete(id),
    } };
  const context = vm.createContext(values);
  vm.runInContext(ts.transpileModule(`export const navigate = ${effect};`, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } }).outputText, context);
  const request = (anchor, nonce) => {
    context.navigationAnchor = anchor; context.initialEvidenceAnchor = anchor;
    context.evidenceNavigationOwner = `session:${nonce}`; context.evidenceNavigationNonce = nonce;
    context.latestEvidenceRequestRef.current = { anchor, owner: context.evidenceNavigationOwner };
    return module.exports.navigate();
  };
  const flush = () => { for (const [id, run] of frames) { frames.delete(id); run(); } };
  return { context, request, flush, highlighted, consumed, errors, busy, scrolls };
}
const settle = async () => { for (let n = 0; n < 8; n++) await new Promise((resolve) => setTimeout(resolve, 2)); };
await check("actual reader highlights all seven repaired quotes and consumes only after positioning", async () => {
  const n = readerNavigation();
  for (const [index, a] of anchors.entries()) {
    const cleanup = n.request(a, index + 1); await settle();
    assert.equal(n.consumed.length, index); n.flush();
    assert.equal(n.highlighted.at(-1).rects.length, 2); assert.equal(n.highlighted.at(-1).quote, a.quote);
    assert.equal(n.consumed.at(-1), index + 1); assert.equal(n.scrolls.length, index + 1); cleanup();
  }
  assert.equal(n.errors.filter(Boolean).length, 0); assert.equal(n.busy.at(-1), false);
});
await check("actual reader rejects unrelated zero geometry, keeps the old page, and allows same-target retry", async () => {
  const n = readerNavigation(), a = structuredClone(anchors[2]); a.rects[1].x += 0.01;
  const cleanup = n.request(a, 1); await settle(); n.flush();
  assert.equal(n.consumed.length, 0); assert.equal(n.highlighted.length, 0); assert.equal(n.scrolls.length, 0);
  assert.match(n.errors.at(-1), geometryError); assert.equal(n.busy.at(-1), false); cleanup();
  const retry = n.request(anchors[2], 2); await settle(); n.flush();
  assert.deepEqual(n.consumed, [2]); assert.equal(n.highlighted.at(-1).rects.length, 2); retry();
});
await check("spacing repair cannot let late A or B overwrite the last A or a new conversation", async () => {
  const n = readerNavigation(); let resolve;
  n.context.ensurePageText = () => new Promise((done) => resolve = done);
  const old = n.request(anchors[2], 1); await settle();
  const releaseOld = resolve;
  n.context.ensurePageText = async () => page;
  const b = n.request(anchors[3], 2), last = n.request(anchors[2], 3);
  releaseOld(page); await settle(); n.flush();
  assert.deepEqual(n.consumed, [3]); assert.equal(n.highlighted.at(-1).id, anchors[2].id);
  old(); b(); last();
  const late = readerNavigation(); let release;
  late.context.ensurePageText = () => new Promise((done) => release = done);
  const dispose = late.request(anchors[2], 1); await settle();
  late.context.latestEvidenceRequestRef.current = { anchor: anchors[2], owner: "other-session:1" };
  release(page); await settle(); late.flush(); assert.equal(late.consumed.length, 0); dispose();
});
console.log(JSON.stringify({ status: "PASS", checks, productionCodeExecuted: true, syntheticPageSpans: true,
  nativeCitationHighlights: "UNVERIFIED", answerQuality: "UNVERIFIED", performance: "UNVERIFIED",
  modelCalls: 0, networkCalls: 0, userPdfParsed: false, databaseWrites: false }));
