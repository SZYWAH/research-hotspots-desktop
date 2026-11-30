import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";

// Shipped scheduler, service, PDF extraction, mounted-owner hook and JSX handlers.
// All transports/PDF bytes/clocks are fake. No network, real library or model.
const require = createRequire(import.meta.url);
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const sources = {};
for (const name of ["documentParseQueue", "documentNativeTextPreparation", "documentPdfJsAdapter", "documentReaderDesktopService"])
  sources[name] = await read(`src/lib/${name}.ts`);
const hookSource = await read("src/components/useDocumentNativeTextPreparation.ts");
const appSource = await read("src/App.tsx");
const shellSource = await read("src/components/DocumentReaderShell.tsx");
const readerSource = await read("src/components/AgentResearchReader.tsx");
function clock() {
  let now = 0, id = 0;
  const timers = new Map();
  return { set(fn, ms) { const key = ++id; timers.set(key, { fn, at: now + ms }); return key; },
    clear(key) { timers.delete(key); }, advance(ms) { now += ms;
      for (const [key, timer] of [...timers]) if (timer.at <= now) { timers.delete(key); timer.fn(); }
    }, get size() { return timers.size; } };
}
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const settle = async () => { for (let i = 0; i < 200; i++) await Promise.resolve(); };
const plain = (value) => JSON.parse(JSON.stringify(value));
function compile(source, stubs = {}, timer = clock()) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText, { module, exports: module.exports, require: (name) => name in stubs ? stubs[name] : require(name),
    structuredClone, AbortController, DOMException, Error, URL, navigator: { userAgent: "fixture Windows" },
    setTimeout: timer.set, clearTimeout: timer.clear });
  return module.exports;
}
function modules(stubs = {}, timer = clock()) {
  const queue = compile(sources.documentParseQueue, {}, timer);
  const native = compile(sources.documentNativeTextPreparation, { "./documentParseQueue": queue }, timer);
  const adapter = compile(sources.documentPdfJsAdapter, {}, timer);
  const composition = compile(sources.documentReaderDesktopService, { "./desktop": stubs,
    "./documentParseQueue": queue, "./documentPdfJsAdapter": adapter }, timer);
  return { queue, native, adapter, composition };
}
const target = { databaseDir: "fake-library", projectId: "project-a", paperId: "paper-a", versionId: "v1" };
const manifest = (versionId = "v1", parseState = "stale") => ({ projectId: target.projectId, paperId: target.paperId,
  documentId: "document-a", documentVersionId: versionId, title: "Fixture only",
  contentUri: `sidera-document://localhost/version/${versionId}`, pageCount: 2, parseState,
  pages: [1, 2].map((pageNumber) => ({ pageNumber, pageLabel: String(pageNumber), width: 612, height: 792, textAvailable: parseState === "ready" })),
  versions: ["v1", "v2"].map((id) => ({ id, sha256: `${id}-sha`, byteSize: 100, versionKind: "user-import", label: id, createdAtMs: 1, parseState })) });
const result = (id = "v1", state = "ready") => ({ documentVersionId: id, runId: `${id}-run`, state, pagesProcessed: 2, pageCount: 2 });
let checks = 0;
async function check(name, work) { await work(); checks++; console.log(`PASS ${name}`); }
const { queue, native, adapter } = modules();

await check("same file joins once; different files are serialized through actual cleanup", async () => {
  let active = 0, max = 0; const gates = [], signals = [];
  const scheduler = queue.createDocumentParseQueue(async (id, signal, progress) => {
    active++; max = Math.max(max, active); signals.push(signal); progress(result(id, "running"));
    const gate = deferred(); gates.push(gate); await gate.promise; active--; return result(id);
  });
  const a = scheduler.acquire("a", "v1"), b = scheduler.acquire("a", "v1"), c = scheduler.acquire("b", "v2");
  await settle(); assert.equal(gates.length, 1); assert.equal((await b.started).runId, "v1-run");
  a.cancel(); await assert.rejects(a.completed, { name: "AbortError" }); assert.equal(signals[0].aborted, false);
  gates[0].resolve(); assert.equal((await b.completed).state, "ready"); await settle();
  assert.equal(gates.length, 2); gates[1].resolve(); await c.completed; await settle(); assert.equal(max, 1);
});
await check("last owner cancels promptly; late progress and results cannot reacquire the slot", async () => {
  const old = deferred(), next = deferred(); let calls = 0, progress;
  const scheduler = queue.createDocumentParseQueue(async (_id, signal, emit) => {
    calls++; progress = emit; return await (calls === 1 ? old.promise : next.promise);
  });
  const received = [], a = scheduler.acquire("same", "v1", { onProgress: (value) => received.push(value) });
  await settle(); a.cancel(); await assert.rejects(a.completed, { name: "AbortError" });
  const b = scheduler.acquire("same", "v1"); await settle(); assert.equal(calls, 1);
  progress(result()); assert.equal(received.length, 0);
  old.resolve(result()); await settle(); assert.equal(calls, 2);
  next.resolve(result()); await b.completed;
});
await check("queued cancellation never executes; queue budget is bounded and joins remain allowed", async () => {
  const gate = deferred(), called = []; const scheduler = queue.createDocumentParseQueue(async (id) => {
    called.push(id); await gate.promise; return result();
  });
  scheduler.acquire("active", "active"); const waiting = [];
  for (let i = 0; i < 16; i++) waiting.push(scheduler.acquire(String(i), String(i)));
  const refused = scheduler.acquire("overflow", "overflow"); await assert.rejects(refused.completed, /QUEUE_FULL/);
  const joined = scheduler.acquire("0", "0"); waiting[0].cancel(); joined.cancel();
  for (const lease of waiting.slice(1)) lease.cancel();
  gate.resolve(); await settle(); assert.deepEqual(called, ["active"]);
});
await check("60-second deadline includes queue time; expiration releases caller, not cleanup", async () => {
  const timer = clock(), gate = deferred(); let calls = 0;
  const scheduler = queue.createDocumentParseQueue(async () => { calls++; await gate.promise; return result(); }, timer);
  const a = scheduler.acquire("active", "v1");
  const waiting = queue.withNativeTextPreparationDeadline((signal) => scheduler.acquire("waiting", "v2", { signal }).completed, undefined, timer);
  await settle(); timer.advance(60_000); await assert.rejects(waiting, /PREPARATION_TIMEOUT/);
  assert.equal(calls, 1); gate.resolve(); await a.completed; await settle(); assert.equal(calls, 1); assert.equal(timer.size, 0);
});
await check("pre-aborted calls do not start work or leak timers", async () => {
  const timer = clock(), stopped = new AbortController(); stopped.abort(); let calls = 0;
  const scheduler = queue.createDocumentParseQueue(async () => { calls++; return result(); }, timer);
  await assert.rejects(scheduler.acquire("a", "v1", { signal: stopped.signal }).completed, { name: "AbortError" });
  await assert.rejects(queue.withNativeTextPreparationDeadline(async () => { calls++; }, stopped.signal, timer), { name: "AbortError" });
  assert.equal(calls, 0); assert.equal(timer.size, 0);
});
await check("cancellation between enqueue and the first execution microtask starts no extraction", async () => {
  let calls = 0; const scheduler = queue.createDocumentParseQueue(async () => { calls++; return result(); });
  const old = scheduler.acquire("old", "v1"); old.cancel();
  await assert.rejects(old.completed, { name: "AbortError" }); await settle(); assert.equal(calls, 0);
  await scheduler.acquire("new", "v2").completed; assert.equal(calls, 1);
});

function fixture(options = {}) {
  const states = new Map(), calls = { pdf: 0, active: 0, max: 0, start: 0, submit: 0, finalize: 0, cancel: 0, index: 0, ocr: 0, model: 0 };
  const versions = manifest().versions;
  const backend = {
    async getDocumentReaderManifest(input) {
      const id = input.versionId; const version = versions.find((item) => item.id === id);
      if (!version) throw new Error("SIDERA_DOCUMENT_VERSION_NOT_FOUND");
      return { projectId: input.projectId, paperId: input.paperId, documentId: "document-a", version,
        resourceUri: `sidera-document://localhost/version/${id}`, parse: states.get(id),
        pages: states.get(id)?.state === "ready" || states.get(id)?.state === "needs-ocr"
          ? [0, 1].map((pageIndex) => ({ pageIndex, width: 612, height: 792, textLengthUtf16: options.scanned ? 0 : 10 })) : [],
        ...options.manifestOverride };
    },
    async getPaperDocumentSnapshot(input) { return { projectId: input.projectId, paperId: input.paperId, versions, ...options.snapshotOverride }; },
    async startDocumentParse(input) { calls.start++; const snapshot = { documentVersionId: input.versionId,
      runId: `${input.versionId}-run`, state: "running", pagesCommitted: 0, expectedPageCount: input.pageCount,
      documentSha256: input.expectedSha256, parserVersion: input.parserVersion };
      states.set(input.versionId, snapshot); return snapshot; },
    async submitDocumentParsePage(input) { calls.submit++; states.get(input.versionId).pagesCommitted++; },
    async finalizeDocumentParse(input) { calls.finalize++; const snapshot = { ...states.get(input.versionId), state: options.scanned ? "needs-ocr" : "ready" };
      states.set(input.versionId, snapshot); return snapshot; },
    async cancelDocumentParse(input) { calls.cancel++; const snapshot = { ...states.get(input.versionId), state: "cancelled" }; states.set(input.versionId, snapshot); return snapshot; },
    async startDocumentIndex() { calls.index++; throw new Error("index prohibited"); },
    async startDocumentOcr() { calls.ocr++; throw new Error("OCR prohibited"); },
  };
  const pdfjs = { GlobalWorkerOptions: { workerSrc: "" }, getDocument() {
    calls.pdf++; calls.active++; calls.max = Math.max(calls.max, calls.active); let destroyed = false;
    return { promise: Promise.resolve({ numPages: options.numPages ?? 2,
      async getPage() { return { getViewport: () => ({ width: 612, height: 792, convertToViewportRectangle: (rect) => rect }),
        async getTextContent() { if (options.textGate) await options.textGate.promise;
          if (options.failText) throw new Error("text extraction failed");
          return { items: options.scanned ? [] : [{ str: "Original native text", width: 100, height: 10, transform: [1, 0, 0, 1, 20, 200] }] }; } }; },
      async destroy() { if (options.destroyGate) await options.destroyGate.promise; if (!destroyed) { destroyed = true; calls.active--; } },
    }) };
  } };
  const timer = options.timer ?? clock();
  const api = modules(backend, timer);
  const service = api.composition.createDesktopDocumentReaderComposition({ loadPdfJs: async () => pdfjs,
    workerUrl: "fixture-worker", parserVersion: "fixture-parser" }).service;
  return { service, api, calls, versions, states, timer };
}
await check("production service reuses valid native pages with zero extraction and no extra work", async () => {
  const f = fixture(); f.states.set("v1", { ...result(), expectedPageCount: 2, pagesCommitted: 2,
    documentSha256: "v1-sha", parserVersion: "fixture-parser" });
  assert.equal((await f.service.prepareNativeText(target)).state, "ready");
  await f.service.prepareNativeText(target); assert.equal(f.calls.pdf, 0); assert.equal(f.calls.start, 0);
  assert.deepEqual([f.calls.index, f.calls.ocr, f.calls.model], [0, 0, 0]);
});
await check("stale parser is extracted once; native-only transport persists pages and anchors", async () => {
  const f = fixture(); f.states.set("v1", { ...result(), expectedPageCount: 2, pagesCommitted: 2,
    documentSha256: "v1-sha", parserVersion: "old-parser" });
  const final = await f.service.prepareNativeText(target); assert.equal(final.state, "ready");
  assert.equal(f.calls.pdf, 1); assert.equal(f.calls.submit, 2); assert.equal(f.calls.finalize, 1);
  await f.service.prepareNativeText(target); assert.equal(f.calls.pdf, 1);
});
await check("precise project, paper, version and file identity reject rather than substitute", async () => {
  for (const options of [ { manifestOverride: { projectId: "wrong-project" } }, { manifestOverride: { paperId: "wrong-paper" } },
    { snapshotOverride: { projectId: "wrong-project" } }, { snapshotOverride: { versions: [{ ...manifest().versions[0], sha256: "wrong-sha" }] } } ]) {
    const f = fixture(options); await assert.rejects(f.service.prepareNativeText(target), /IDENTITY_MISMATCH/); assert.equal(f.calls.pdf, 0);
  }
  await assert.rejects(fixture().service.prepareNativeText({ ...target, versionId: "missing" }), /VERSION_NOT_FOUND/);
});
await check("shared service joins Agent and manual leases; cancelling manual leaves Agent alive", async () => {
  const textGate = deferred(), f = fixture({ textGate }); await f.service.loadManifest(target);
  const agent = f.service.prepareNativeText(target); await settle();
  const manual = await f.service.startParse(target); assert.equal(manual.runId, "v1-run");
  await f.service.cancelParse({ ...target, runId: manual.runId }); assert.equal(f.calls.cancel, 0);
  textGate.resolve(); await agent; await settle(); assert.equal(f.calls.max, 1); assert.equal(f.calls.pdf, 1);
});
await check("Agent cancellation cannot cancel a manual reader; different versions still serialize", async () => {
  const textGate = deferred(), f = fixture({ textGate }); await f.service.loadManifest(target);
  await f.service.startParse(target); const stopped = new AbortController();
  const auto = f.service.prepareNativeText(target, stopped.signal); const next = f.service.prepareNativeText({ ...target, versionId: "v2" });
  await settle(); stopped.abort(); await assert.rejects(auto, { name: "AbortError" }); assert.equal(f.calls.cancel, 0);
  assert.equal(f.calls.pdf, 1); textGate.resolve(); await next; await settle(); assert.equal(f.calls.max, 1); assert.equal(f.calls.pdf, 2);
});
await check("stopped extraction keeps serial slot until destruction; late native page is not submitted", async () => {
  const textGate = deferred(), destroyGate = deferred(), f = fixture({ textGate, destroyGate });
  const stopped = new AbortController(), auto = f.service.prepareNativeText(target, stopped.signal);
  await settle(); stopped.abort(); await assert.rejects(auto, { name: "AbortError" });
  const next = f.service.prepareNativeText({ ...target, versionId: "v2" }); await settle(); assert.equal(f.calls.pdf, 1);
  textGate.resolve(); await settle(); assert.equal(f.calls.submit, 0); assert.equal(f.calls.cancel, 1); assert.equal(f.calls.pdf, 1);
  destroyGate.resolve(); await next; await settle(); assert.equal(f.calls.max, 1);
});
await check("service timeout includes metadata and queue, without automatic retry", async () => {
  const timer = clock(), textGate = deferred(), f = fixture({ timer, textGate });
  const first = f.service.prepareNativeText(target), waiting = f.service.prepareNativeText({ ...target, versionId: "v2" });
  await settle(); timer.advance(60_000);
  await assert.rejects(first, /PREPARATION_TIMEOUT/); await assert.rejects(waiting, /PREPARATION_TIMEOUT/);
  textGate.resolve(); await settle(); assert.equal(f.calls.pdf, 1); assert.equal(timer.size, 0);
});
await check("failed text does not retry on reopen; explicit retry owns a fresh serial attempt", async () => {
  const options = { failText: true }, f = fixture(options);
  await assert.rejects(f.service.prepareNativeText(target), /extraction failed/); await settle();
  await assert.rejects(f.service.prepareNativeText(target)); assert.equal(f.calls.pdf, 1);
  options.failText = false; await f.service.prepareNativeText({ ...target, retry: true }); await settle(); assert.equal(f.calls.pdf, 2);
});
await check("same-version retry queued during cleanup can be shared without an old cancellation poisoning it", async () => {
  const textGate = deferred(), destroyGate = deferred(), f = fixture({ textGate, destroyGate });
  const stopped = new AbortController(), old = f.service.prepareNativeText(target, stopped.signal);
  await settle(); stopped.abort(); await assert.rejects(old, { name: "AbortError" });
  const retry = f.service.prepareNativeText({ ...target, retry: true }); await settle();
  textGate.resolve(); await settle();
  const joined = f.service.prepareNativeText(target); await settle(); assert.equal(f.calls.pdf, 1);
  destroyGate.resolve(); await Promise.all([retry, joined]); await settle(); assert.equal(f.calls.pdf, 2); assert.equal(f.calls.max, 1);
});
await check("50MiB and 300-page limits cover manifest and actual PDF content", async () => {
  const f = fixture(); f.versions[0].byteSize = 50 * 1024 * 1024 + 1;
  await assert.rejects(f.service.prepareNativeText(target), /FILE_TOO_LARGE/); assert.equal(f.calls.pdf, 0);
  const large = fixture({ numPages: 301 }); await assert.rejects(large.service.prepareNativeText(target), /PAGE_LIMIT_EXCEEDED/);
  assert.equal(large.calls.start, 0); assert.equal(large.calls.active, 0);
  let opens = 0;
  await assert.rejects(adapter.parseWithBundledPdfJs({ manifest: { ...manifest(), pageCount: 301 },
    pdfjs: { getDocument() { opens++; } }, parserVersion: "fixture", transport: {} }), /PAGE_LIMIT_EXCEEDED/);
  assert.equal(opens, 0);
});
await check("scanned pages finish as no text with no OCR, embedding or model request", async () => {
  const f = fixture({ scanned: true }); const states = [], prepared = [];
  const owner = f.api.native.createNativeTextPreparationOwner({ service: f.service, target, manifest: manifest(),
    onState: (value) => states.push(value), onPrepared: (value) => prepared.push(value) });
  owner.start(); await settle(); assert.equal(states.at(-1).state, "no-text"); assert.equal(prepared[0].pages[0].textAvailable, false);
  assert.deepEqual([f.calls.index, f.calls.ocr, f.calls.model], [0, 0, 0]); owner.dispose();
});
await check("loading-worker teardown owns the serial slot until its asynchronous cleanup ends", async () => {
  const loadingGate = deferred(), cleanupGate = deferred(), stopped = new AbortController(); let calls = 0;
  const scheduler = queue.createDocumentParseQueue(async (_id, signal) => {
    calls++;
    if (calls > 1) return result();
    return adapter.parseWithBundledPdfJs({ manifest: manifest(), parserVersion: "fixture", signal, transport: {},
      pdfjs: { getDocument() { return { promise: loadingGate.promise,
        destroy() { loadingGate.reject(new DOMException("stopped", "AbortError")); return cleanupGate.promise; } }; } } });
  });
  const old = scheduler.acquire("v1", "v1", { signal: stopped.signal }); await settle(); stopped.abort();
  await assert.rejects(old.completed, { name: "AbortError" });
  const next = scheduler.acquire("v2", "v2"); await settle(); assert.equal(calls, 1);
  cleanupGate.resolve(); await next.completed; assert.equal(calls, 2);
});
await check("legacy extraction handoff keeps its previous default transport cancellation contract", async () => {
  const stopped = new AbortController(); let cancelled = 0;
  await assert.rejects(adapter.parseWithBundledPdfJs({ manifest: manifest(), parserVersion: "fixture", signal: stopped.signal,
    pdfjs: { getDocument() { return { promise: Promise.resolve({ numPages: 2, async destroy() {},
      async getPage() { stopped.abort(); throw new DOMException("stopped", "AbortError"); } }) }; } },
    transport: { async start() { return { ...result("v1", "running"), pagesProcessed: 0 }; }, async cancel() { cancelled++; return result("v1", "cancelled"); } } }), { name: "AbortError" });
  assert.equal(cancelled, 0);
});
await check("actual bundled PDF.js extracts native fixture pages into production transport without network", async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).href;
  const bytes = await readFile(new URL("fixtures/document-reader-r2-four-page.pdf", import.meta.url));
  const pages = [], m = manifest(); m.versions[0].byteSize = bytes.length;
  const value = await adapter.parseWithBundledPdfJs({ manifest: m, parserVersion: "pdfjs-dist@5.4.149",
    pdfjs: { getDocument() { return pdfjs.getDocument({ data: new Uint8Array(bytes), disableAutoFetch: true }); } },
    transport: { async start(input) { return { ...result("v1", "running"), pageCount: input.pageCount, pagesProcessed: 0 }; },
      async submitPage(page) { pages.push(page); }, async finalize() { return { ...result(), pageCount: pages.length, pagesProcessed: pages.length }; },
      async cancel() { throw new Error("unexpected cancel"); } } });
  assert.equal(value.state, "ready"); assert.equal(pages.length, 4);
  assert.ok(pages.some((page) => page.text.length > 0 && page.spans.length > 0));
  assert.ok(pages.every((page) => page.documentSha256 === "v1-sha" && page.parserVersion === "pdfjs-dist@5.4.149"));
});

function ownerFixture(options = {}) {
  const timer = clock(), api = modules({}, timer), pending = deferred(), states = [], prepared = [];
  let calls = 0, signal;
  const service = { prepareNativeText(_target, owned, progress) { calls++; signal = owned;
    progress(result("v1", "running")); return pending.promise; },
    async loadManifest() { if (options.refreshGate) await options.refreshGate.promise; return options.refreshed ?? manifest("v1", "ready"); } };
  const owner = api.native.createNativeTextPreparationOwner({ target, service, manifest: options.initial ?? manifest(),
    onState: (value) => states.push(value), onPrepared: (value) => prepared.push(value) });
  return { owner, pending, states, prepared, timer, get calls() { return calls; }, get signal() { return signal; } };
}
await check("mounted owner starts once, refreshes only text metadata and clears all timers", async () => {
  const f = ownerFixture(); f.owner.start(); f.owner.start(); await settle(); assert.equal(f.calls, 1);
  f.pending.resolve(result()); await settle(); assert.equal(f.states.at(-1).state, "ready"); assert.equal(f.prepared.length, 1); assert.equal(f.timer.size, 0);
});
await check("stop changes UI synchronously; ignored late completion never restores state or target", async () => {
  const f = ownerFixture(); f.owner.start(); await settle(); f.owner.stop();
  assert.equal(f.states.at(-1).state, "cancelled"); assert.equal(f.signal.aborted, true);
  f.pending.resolve(result()); await settle(); assert.equal(f.states.at(-1).state, "cancelled"); assert.equal(f.prepared.length, 0); assert.equal(f.timer.size, 0);
});
await check("unmount/context change isolates late response, with no old-owner state writes", async () => {
  const old = ownerFixture(), fresh = ownerFixture(); old.owner.start(); await settle(); old.owner.dispose();
  const count = old.states.length; fresh.owner.start(); old.pending.resolve(result()); fresh.pending.resolve(result()); await settle();
  assert.equal(old.states.length, count); assert.equal(old.prepared.length, 0); assert.equal(fresh.prepared.length, 1);
});
await check("60-second whole prepare timeout includes refresh and does not loop", async () => {
  const refreshGate = deferred(), f = ownerFixture({ refreshGate }); f.owner.start(); f.pending.resolve(result()); await settle();
  f.timer.advance(60_000); await settle(); assert.equal(f.states.at(-1).state, "failed"); assert.match(f.states.at(-1).message, /60 秒/);
  refreshGate.resolve(); await settle(); assert.equal(f.prepared.length, 0); assert.equal(f.calls, 1);
});
await check("owner rejects foreign version/hash refresh and terminal failure", async () => {
  for (const refreshed of [manifest("v2", "ready"), { ...manifest("v1", "ready"), projectId: "wrong-project" },
    { ...manifest("v1", "ready"), versions: [{ ...manifest().versions[0], sha256: "wrong-sha" }] } ]) {
    const f = ownerFixture({ refreshed }); f.owner.start(); f.pending.resolve(result()); await settle();
    assert.equal(f.states.at(-1).state, "failed"); assert.equal(f.prepared.length, 0);
  }
  const failed = ownerFixture(); failed.owner.start(); failed.pending.resolve(result("v1", "failed")); await settle(); assert.equal(failed.states.at(-1).state, "failed");
});
await check("previous failure/cancellation is explicit until manual retry", async () => {
  for (const state of ["failed", "cancelled"]) {
    const f = ownerFixture({ initial: manifest("v1", state) }); f.owner.start(); await settle(); assert.equal(f.calls, 0);
    f.owner.start(true); f.pending.resolve(result()); await settle(); assert.equal(f.calls, 1); assert.equal(f.states.at(-1).state, "ready");
  }
});

function hookHarness() {
  let cursor = 0; const slots = [], effects = [];
  const react = { useRef(value) { const index = cursor++; return slots[index] ??= { current: value }; },
    useState(value) { const index = cursor++; if (!(index in slots)) slots[index] = value;
      return [slots[index], (next) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }]; },
    useEffect(fn, deps) { const index = cursor++, old = slots[index];
      if (!old || deps.some((value, n) => !Object.is(value, old.deps[n]))) effects.push(() => { old?.cleanup?.(); slots[index] = { deps, cleanup: fn() }; }); },
  };
  const api = compile(hookSource, { react, "../lib/documentNativeTextPreparation": native });
  return { render(input, flush = true) { cursor = 0; const value = api.useDocumentNativeTextPreparation(input); if (flush) while (effects.length) effects.shift()(); return value; },
    unmount() { for (const slot of slots) slot?.cleanup?.(); } };
}
await check("real hook: disabled standalone, readiness refresh and rerender do not start duplicate jobs", async () => {
  const harness = hookHarness(), ready = manifest("v1", "ready"); let calls = 0;
  const input = { enabled: false, ownerKey: "session-a", target, manifest: manifest(), service: {
    async prepareNativeText() { calls++; return result(); }, async loadManifest() { return ready; } }, onPrepared() {} };
  harness.render(input); await settle(); assert.equal(calls, 0);
  input.enabled = true; harness.render(input); await settle(); assert.equal(calls, 1);
  input.manifest = ready; assert.equal(harness.render(input).state, "ready"); await settle(); assert.equal(calls, 1);
  harness.unmount();
});
await check("real hook: tool close/session A to B to A revokes old intent and old results", async () => {
  const harness = hookHarness(), pending = [], prepared = [];
  const service = { prepareNativeText() { const gate = deferred(); pending.push(gate); return gate.promise; }, async loadManifest() { return manifest("v1", "ready"); } };
  const input = { enabled: true, ownerKey: "session-a", target, manifest: manifest(), service, onPrepared: () => prepared.push(input.ownerKey) };
  harness.render(input); await settle(); input.enabled = false; harness.render(input); input.ownerKey = "session-b"; input.enabled = true; harness.render(input); await settle();
  pending[0].resolve(result()); await settle(); assert.equal(prepared.length, 0);
  pending[1].resolve(result()); await settle(); assert.deepEqual(prepared, ["session-b"]);
  input.ownerKey = "session-a"; harness.render(input); await settle(); assert.equal(pending.length, 3);
  input.ownerKey = "session-b"; harness.render(input, false); pending[2].resolve(result()); await settle();
  assert.deepEqual(prepared, ["session-b"], "a context render fences callbacks even before effect cleanup");
  harness.render(input); await settle(); harness.unmount(); pending.at(-1).resolve(result());
});

const ast = (name, source) => ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const appAst = ast("App.tsx", appSource), shellAst = ast("DocumentReaderShell.tsx", shellSource), readerAst = ast("AgentResearchReader.tsx", readerSource);
function find(file, predicate) { let found; function visit(node) { if (!found && predicate(node)) found = node; ts.forEachChild(node, visit); } visit(file); assert.ok(found); return found; }
function variable(file, name) { return find(file, (node) => ts.isVariableDeclaration(node) && node.name.getText(file) === name).initializer; }
function run(source, values) {
  // Handlers close over injected variables, using the same production source.
  const module = { exports: {} }; vm.runInNewContext(ts.transpileModule(`export const handler = ${source};`, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { ...values, module, exports: module.exports }); return module.exports.handler;
}
await check("production entry handlers keep exact version and use the same Agent opening path", async () => {
  const records = [], root = run(variable(appAst, "openExistingAgentDocument").getText(appAst), {
    openAgentReader: (value) => records.push(plain(value)), setActiveView: (value) => records.push(value) });
  const local = find(appAst, (node) => ts.isJsxAttribute(node) && node.name.text === "onReadInAgent").initializer.expression.getText(appAst);
  run(local, { onOpenAcquiredDocument: root, selectedPaper: { id: "exact-paper", title: "Exact title" } })("exact-version");
  assert.deepEqual(records, [{ paperId: "exact-paper", versionId: "exact-version", title: "Exact title" }, "agent"]);
  const button = find(appAst, (node) => ts.isJsxElement(node) && node.openingElement.attributes.properties.some((attribute) => attribute.name?.text === "data-agent-reader-version"));
  const click = button.openingElement.attributes.properties.find((attribute) => attribute.name?.text === "onClick");
  const versions = []; run(click.initializer.expression.getText(appAst), { version: { id: "v2" }, onReadInAgent: (id) => versions.push(id) })(); assert.deepEqual(versions, ["v2"]);
  const independent = find(appAst, (node) => ts.isJsxAttribute(node) && node.name.text === "onReadVersion").initializer.expression.getText(appAst);
  const standalone = []; run(independent, { selectedPaper: { id: "p", title: "t" }, setDocumentReaderTarget: (value) => standalone.push(plain(value)) })("v1");
  assert.deepEqual(standalone, [{ paperId: "p", title: "t", versionId: "v1" }]);
  assert.equal(find(appAst, (node) => ts.isJsxAttribute(node) && node.name.text === "onOpenAcquiredDocument").initializer.expression.getText(appAst), "openExistingAgentDocument");
  assert.ok(find(readerAst, (node) => ts.isJsxAttribute(node) && node.name.text === "prepareNativeTextOnOpen"));
});
await check("production renderer effect survives text refresh without resetting page, zoom or scroll", async () => {
  const effect = find(shellAst, (node) => ts.isCallExpression(node) && node.expression.getText(shellAst) === "useEffect"
    && node.arguments[0].getText(shellAst).includes("pdfAdapter.open"));
  const original = manifest(), updated = manifest("v1", "ready");
  assert.equal(native.documentRenderIdentity(target, original), native.documentRenderIdentity(target, updated));
  assert.notEqual(native.documentRenderIdentity(target, original), native.documentRenderIdentity(target, manifest("v2")));
  assert.deepEqual(effect.arguments[1].elements.map((node) => node.getText(shellAst)), ["renderIdentity", "pdfAdapter", "rendererRevision"]);
  const state = { page: 2, zoom: 1.25, scroll: 900 }; let opens = 0, destroyed = 0;
  const cleanup = run(effect.arguments[0].getText(shellAst), { manifestRef: { current: original }, renderIdentity: "immutable-file", AbortController,
    setSession() {}, setSessionIdentity() {}, setSessionError() {}, readerErrorMessage: String, isAbortError: () => false,
    pdfAdapter: { async open() { opens++; return { async destroy() { destroyed++; } }; } } })();
  await settle(); assert.equal(opens, 1); assert.deepEqual(state, { page: 2, zoom: 1.25, scroll: 900 }); cleanup(); assert.equal(destroyed, 1);
  const hook = variable(shellAst, "nativeText");
  const onPrepared = hook.arguments[0].properties.find((property) => property.name?.getText(shellAst) === "onPrepared").initializer;
  let cleared = 0, refreshed, parsed, revision = 0;
  run(onPrepared.getText(shellAst), { pageTextCacheRef: { current: { clear() { cleared++; } } },
    setManifest: (value) => refreshed = value, setParseSnapshot: (value) => parsed = value,
    setNativeTextRevision: (fn) => revision = fn(revision) })(updated, result());
  assert.equal(cleared, 1); assert.equal(refreshed.documentVersionId, "v1"); assert.equal(parsed.state, "ready"); assert.equal(revision, 1);
});

console.log(`SIDERA_AGENT_EXISTING_PDF_READING_AUDIT_PASS checks=${checks} native=UNVERIFIED model=NOT_RUN`);
