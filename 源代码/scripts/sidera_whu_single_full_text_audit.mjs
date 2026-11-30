import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Production state helpers, actual UI callbacks, bundled PDF parser, and IPC
// wrappers. No real library, external website, native renderer or model call.
const require = createRequire(import.meta.url);
const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
const globals = { URL, navigator: { userAgent: "Windows fixture" }, structuredClone, crypto: webcrypto,
  AbortController, DOMException, setTimeout, clearTimeout };
function compile(source, mocks = {}, extra = {}) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText, { ...globals, ...extra, module, exports: module.exports, require: (name) => mocks[name] ?? require(name) });
  return module.exports;
}
const reading = compile(await read("src/lib/agentReadingActions.ts"));
const source = await read("src/lib/singlePaperAcquisition.ts");
const flow = compile(source, { "./agentReadingActions": reading });
const pdf = compile(await read("src/lib/documentPdfJsAdapter.ts"));
const componentSource = await read("src/components/InstitutionSinglePaperAcquisition.tsx");
const appSource = await read("src/App.tsx");
const origin = { workspaceKey: "isolated/project", workspaceEpoch: 3, conversationId: "session-a", conversationRevision: 7 };
const candidate = { id: "online-a", title: "Single reviewed article", authors: ["Alice A", "Bob B"], doi: "10.1234/paper-a", detailLocator: "opaque-reading-a" };
const search = { taskId: "search-a", epoch: 4, candidates: [candidate] };
const batch = { id: "batch-a", projectId: "project-a", candidates: [{ id: "review-a" }] };
const commit = { status: "committed", batchId: "batch-a", projectId: "project-a", items: [{ candidateId: "review-a", paperId: "paper-a", sourceRecordId: "source-a", action: "insert" }] };
const fresh = () => flow.createSinglePaperAcquisition(origin, "fixture-isolated", "project-a", search, candidate, 1);
const reviewed = () => flow.singlePaperReviewReady(fresh(), batch);
const committed = () => flow.singlePaperReviewCommitted(reviewed(), commit);
const download = { id: "download-a", fileName: "paper.pdf", status: "complete", createdAtMs: 10, sizeBytes: 230,
  sha256: "a".repeat(64), provenance: { institutionId: "whu", resultId: "source-a", source: "fixture" } };
const prepared = { validationId: "validation-fixture-a", contentUri: "sidera-document://localhost/version/validation-fixture-a", byteSize: 230, sha256: "a".repeat(64) };
const snapshot = { projectId: "project-a", paperId: "paper-a", versions: [{ id: "version-a", sha256: prepared.sha256 }] };
let checks = 0;
const plain = (value) => JSON.parse(JSON.stringify(value));
async function check(name, run) { await run(); checks++; console.log(`PASS ${name}`); }
const flush = async () => { for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve)); };

await check("one candidate freezes origin and exact identity without committing or downloading", () => {
  const intent = fresh(); candidate.authors.push("late author");
  assert.deepEqual(plain(intent.authors), ["Alice A", "Bob B"]); candidate.authors.pop();
  assert.equal(intent.phase, "preparing-review"); assert.equal(intent.paperId, undefined);
  assert.throws(() => flow.createSinglePaperAcquisition(origin, "fixture", "p", search, { ...candidate, detailLocator: null }, 2));
  assert.throws(() => flow.singlePaperReviewReady(intent, { ...batch, candidates: [{ id: "x" }, { id: "y" }] }));
});
await check("insert/merge use returned paper/source IDs, never title matching", () => {
  for (const action of ["insert", "merge"]) {
    const intent = flow.singlePaperReviewCommitted(reviewed(), { ...commit, items: [{ ...commit.items[0], action }] });
    assert.equal(intent.paperId, "paper-a"); assert.equal(intent.sourceRecordId, "source-a"); assert.equal(intent.phase, "download");
  }
  for (const wrong of [{ projectId: "other" }, { batchId: "other" }, { status: "rolled-back" }, { items: [{ ...commit.items[0], candidateId: "other" }] }])
    assert.throws(() => flow.singlePaperReviewCommitted(reviewed(), { ...commit, ...wrong }));
});
await check("skip/cancel cannot prepare a download and missing commit identity is not guessed", () => {
  const intent = flow.singlePaperReviewCommitted(reviewed(), { ...commit, items: [{ candidateId: "review-a", action: "skip" }] });
  assert.equal(intent.phase, "cancelled"); assert.deepEqual(plain(flow.matchingSinglePaperDownloads(intent, [download])), []);
  assert.equal(flow.singlePaperAcquisitionCurrent(intent, origin), false);
});
await check("library/project/session epochs invalidate intents including A -> B -> A", () => {
  for (const changed of [{ workspaceKey: "other" }, { workspaceEpoch: 5 }, { conversationId: "session-b" }, { conversationRevision: 9 }])
    assert.equal(flow.singlePaperAcquisitionCurrent(committed(), { ...origin, ...changed }), false);
});
await check("download selection requires exact source, not vendor/file/title/newest", () => {
  const rows = [download, { ...download, id: "newest-wrong", createdAtMs: 100, provenance: { ...download.provenance, resultId: "other" } },
    { ...download, id: "no-source", provenance: { ...download.provenance, resultId: null } },
    { ...download, id: "other-institution", provenance: { institutionId: "other", resultId: "source-a" } },
    { ...download, id: "from-reviewed-candidate", provenance: { ...download.provenance, resultId: "online-a" } }];
  assert.deepEqual(plain(flow.matchingSinglePaperDownloads(committed(), rows).map((row) => row.id)), ["download-a", "from-reviewed-candidate"]);
});
await check("an explicit different DOI is rejected; missing/multiple DOI does not prove identity", () => {
  assert.equal(flow.singlePaperPdfIdentityConflict(candidate.doi, "Article DOI: 10.1234/paper-b"), true);
  assert.equal(flow.singlePaperPdfIdentityConflict(candidate.doi, "doi: 10.1234/paper-a."), false);
  assert.equal(flow.singlePaperPdfIdentityConflict(candidate.doi, "10.1234/paper-a 10.1234/reference"), false);
  assert.equal(flow.singlePaperPdfIdentityConflict(null, "no DOI"), false);
});
await check("exact version selected by hash/owner; no latest-version fallback", () => {
  assert.equal(flow.singlePaperVersionId({ ...snapshot, versions: [{ id: "newest", sha256: "b".repeat(64) }, ...snapshot.versions] }, committed(), prepared.sha256), "version-a");
  assert.throws(() => flow.singlePaperVersionId({ ...snapshot, paperId: "other" }, committed(), prepared.sha256));
  assert.throws(() => flow.singlePaperVersionId(snapshot, committed(), "missing"));
});
await check("never-returning operations end at deadline and ignore late completion", async () => {
  let finish;
  const work = new Promise((resolve) => { finish = resolve; });
  await assert.rejects(flow.boundedAcquisitionOperation(work, undefined, 3), /TIMEOUT/);
  finish("late");
  const abort = new AbortController(); const pending = flow.boundedAcquisitionOperation(new Promise(() => {}), abort.signal, 1000);
  abort.abort(); await assert.rejects(pending, /取消/);
});

// Tiny hook host executes shipped JSX/event handlers with controlled IPC promises.
function ui(options = {}) {
  const states = [], refs = [], effects = []; let cursor = 0;
  let props, tree;
  const calls = { prepare: [], attach: [], cancel: [], open: [], read: [], source: 0 };
  const hooks = {
    useState(value) { const index = cursor++; if (!(index in states)) states[index] = typeof value === "function" ? value() : value;
      return [states[index], (next) => { states[index] = typeof next === "function" ? next(states[index]) : next; }]; },
    useRef(value) { const index = cursor++; refs[index] ??= { current: value }; return refs[index]; },
    useEffect(callback) { const index = cursor++; effects[index] ??= callback; },
  };
  const desktop = {
    prepareInstitutionDownload: async (input) => { calls.prepare.push(input); return options.prepare ? options.prepare(input) : { ...prepared, validationId: input.validationId }; },
    attachInstitutionDownloadToPaper: async (input) => { calls.attach.push(input); return options.attach ? options.attach(input) : snapshot; },
    cancelInstitutionDownloadPreparation: async (id) => { calls.cancel.push(id); },
  };
  const institution = {
    listSideraInstitutionDownloads: async () => options.rows ?? [download],
    listenSideraInstitutionDownloads: async () => () => {},
    openSideraInstitutionDownload: async (id) => { calls.open.push(id); },
  };
  const api = compile(componentSource, { react: hooks, "../lib/desktop": desktop,
    "../lib/sideraInstitution": institution, "../lib/singlePaperAcquisition": flow });
  props = { intent: options.intent ?? committed(), origin, validatePdf: async () => options.pdf ?? ({ pageCount: 2, firstPageText: candidate.doi }),
    onChange: (intent) => { props.intent = intent; }, onOpenSource: async () => { calls.source++; },
    onRead: (...args) => { calls.read.push(args); } };
  const render = () => { cursor = 0; tree = api.InstitutionSinglePaperAcquisition(props); return tree; };
  const walk = (node, predicate) => {
    if (!node || typeof node !== "object") return undefined;
    if (predicate(node)) return node;
    const children = Array.isArray(node.props?.children) ? node.props.children.flat(Infinity) : [node.props?.children];
    for (const child of children) { const found = walk(child, predicate); if (found) return found; }
  };
  const content = (node) => typeof node === "string" || typeof node === "number" ? String(node)
    : (Array.isArray(node) ? node : [node?.props?.children]).flat(Infinity).map((child) => child === node ? "" : content(child)).join("");
  const button = (label) => walk(render(), (node) => node.type === "button" && content(node).includes(label));
  const select = (label) => walk(render(), (node) => node.type === "select" && node.props["aria-label"] === label);
  const click = async (label) => { const node = button(label); assert.ok(node, label); assert.ok(!node.props.disabled, `${label} enabled`); node.props.onClick(); await flush(); render(); };
  render();
  const cleanups = effects.filter(Boolean).map((effect) => effect()).filter((cleanup) => typeof cleanup === "function");
  return { props, calls, render, button, select, click,
    confirm: () => { const node = walk(render(), (node) => node.type === "input" && node.props.type === "checkbox"); assert.ok(!node.props.disabled); node.props.onChange({ target: { checked: true } }); render(); },
    unmount: () => cleanups.forEach((cleanup) => cleanup()) };
}

await check("production panel is idle by default; no automatic download/association/question", async () => {
  const panel = ui(); await flush(); panel.render();
  assert.equal(panel.select("选择本篇下载").props.value, ""); assert.equal(panel.calls.prepare.length, 0); assert.equal(panel.calls.attach.length, 0);
  assert.ok(panel.button("确认关联").props.disabled); panel.unmount();
});
await check("production handlers require manual file selection, structure/open verification and confirmation", async () => {
  const panel = ui(); await flush(); panel.select("选择本篇下载").props.onChange({ target: { value: "download-a" } });
  await panel.click("打开暂存文件核对");
  assert.equal(panel.calls.prepare[0].sourceRecordId, "source-a"); assert.equal(panel.calls.open[0], "download-a");
  assert.ok(panel.button("确认关联").props.disabled); panel.confirm(); await panel.click("确认关联");
  assert.equal(panel.calls.attach[0].paperId, "paper-a"); assert.equal(panel.props.intent.phase, "attached");
  assert.equal(panel.calls.read.length, 0); await panel.click("在阅读工具打开");
  assert.deepEqual(panel.calls.read[0], ["paper-a", "version-a", candidate.title]); panel.unmount();
});
await check("multiple matching files still require explicit selection; changing file clears confirmation", async () => {
  const panel = ui({ rows: [download, { ...download, id: "download-b", fileName: "second.pdf" }] }); await flush();
  assert.equal(panel.select("选择本篇下载").props.value, "");
  panel.select("选择本篇下载").props.onChange({ target: { value: "download-a" } }); await panel.click("打开暂存文件核对"); panel.confirm();
  panel.select("选择本篇下载").props.onChange({ target: { value: "download-b" } });
  assert.ok(panel.button("确认关联").props.disabled); assert.ok(panel.calls.cancel.length > 0); panel.unmount();
});
await check("wrong-PDF DOI blocks system opening/association and preserves confirmed metadata", async () => {
  const panel = ui({ pdf: { pageCount: 1, firstPageText: "DOI 10.1234/wrong" } }); await flush();
  panel.select("选择本篇下载").props.onChange({ target: { value: "download-a" } }); await panel.click("打开暂存文件核对");
  assert.equal(panel.props.intent.phase, "failed"); assert.equal(panel.props.intent.paperId, "paper-a");
  assert.equal(panel.calls.open.length, 0); assert.equal(panel.calls.attach.length, 0); assert.equal(panel.calls.cancel.length, 1); panel.unmount();
});
await check("cancel during preparation immediately settles UI and late file stays staged", async () => {
  let finish;
  const panel = ui({ prepare: () => new Promise((resolve) => { finish = resolve; }) }); await flush();
  panel.select("选择本篇下载").props.onChange({ target: { value: "download-a" } });
  panel.button("打开暂存文件核对").props.onClick(); await flush(); await panel.click("取消本次准备");
  assert.equal(panel.props.intent.phase, "cancelled"); finish(prepared); await flush();
  assert.equal(panel.calls.open.length, 0); assert.equal(panel.calls.attach.length, 0); panel.unmount();
});
await check("context changes fence late preparation, association and exact reader handoff", async () => {
  let finish;
  const panel = ui({ attach: () => new Promise((resolve) => { finish = resolve; }) }); await flush();
  panel.select("选择本篇下载").props.onChange({ target: { value: "download-a" } }); await panel.click("打开暂存文件核对"); panel.confirm();
  panel.button("确认关联").props.onClick(); await flush();
  panel.props.origin = { ...origin, conversationRevision: 9 }; panel.render(); finish(snapshot); await flush();
  assert.notEqual(panel.props.intent.phase, "attached"); assert.equal(panel.calls.read.length, 0); panel.unmount();
});
await check("double confirm starts one accepted request, errors end explicitly without metadata rollback", async () => {
  let finish;
  const panel = ui({ attach: () => new Promise((resolve, reject) => { finish = reject; }) }); await flush();
  panel.select("选择本篇下载").props.onChange({ target: { value: "download-a" } }); await panel.click("打开暂存文件核对"); panel.confirm();
  const button = panel.button("确认关联"); button.props.onClick(); button.props.onClick(); await flush();
  assert.equal(panel.calls.attach.length, 1); finish(new Error("fixture file changed")); await flush();
  assert.equal(panel.props.intent.phase, "failed"); assert.equal(panel.props.intent.sourceRecordId, "source-a"); panel.unmount();
});
await check("incomplete downloads cannot be verified, empty-text PDF does not trigger OCR", async () => {
  const incomplete = ui({ rows: [{ ...download, status: "downloading" }] }); await flush();
  incomplete.select("选择本篇下载").props.onChange({ target: { value: "download-a" } });
  assert.ok(incomplete.button("打开暂存文件核对").props.disabled); incomplete.unmount();
  const scan = ui({ pdf: { pageCount: 1, firstPageText: "" } }); await flush();
  scan.select("选择本篇下载").props.onChange({ target: { value: "download-a" } }); await scan.click("打开暂存文件核对");
  assert.equal(scan.calls.attach.length, 0); assert.equal(scan.props.intent.phase, "verification"); scan.unmount();
});

await check("real bundled PDF.js accepts a valid PDF and rejects HTML/damaged PDF", async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources << >> >>", "<< /Length 0 >>\nstream\n\nendstream"];
  let body = "%PDF-1.4\n", offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(body)); body += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(body); body += `xref\n0 5\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const parse = (bytes) => pdf.validateStagedPdfWithBundledPdfJs({ getDocument: () => pdfjs.getDocument({ data: new Uint8Array(Buffer.from(bytes)), stopAtErrors: true }) }, prepared.contentUri, Buffer.byteLength(bytes));
  assert.equal((await parse(body)).pageCount, 1);
  for (const invalid of ["<html>institution login</html>", "%PDF-1.4\nthis file is damaged"]) await assert.rejects(parse(invalid));
});
await check("PDF limit/timeout/cancel tear down the existing worker without canvas or text store", async () => {
  let destroys = 0, started = 0;
  const stalled = { getDocument: () => { started++; return { promise: new Promise(() => {}), destroy: () => { destroys++; } }; } };
  await assert.rejects(pdf.validateStagedPdfWithBundledPdfJs(stalled, prepared.contentUri, 51 * 1024 * 1024), /SIZE_LIMIT/); assert.equal(started, 0);
  await assert.rejects(pdf.validateStagedPdfWithBundledPdfJs(stalled, prepared.contentUri, 100, undefined, 3), /TIMEOUT/); assert.equal(destroys, 1);
  const abort = new AbortController(); const pending = pdf.validateStagedPdfWithBundledPdfJs(stalled, prepared.contentUri, 100, abort.signal);
  abort.abort(); await assert.rejects(pending, /取消/); assert.equal(destroys, 2);
});

await check("actual IPC wrappers pass optional strict IDs and keep legacy input unchanged", async () => {
  const desktopSource = await read("src/lib/desktop.ts");
  const ast = ts.createSourceFile("desktop.ts", desktopSource, ts.ScriptTarget.Latest, true);
  const names = ["attachInstitutionDownloadToPaper", "prepareInstitutionDownload", "cancelInstitutionDownloadPreparation", "checkSingleFullTextLibrary",
    "createImportReviewBatchFromSearch", "executeImportReviewCommit"];
  const funcs = ast.statements.filter((node) => ts.isFunctionDeclaration(node) && names.includes(node.name?.text)).map((node) => node.getText(ast)).join("\n");
  const requests = [];
  const ipc = compile(funcs, {}, { isDesktopRuntime: () => true, invoke: async (command, args) => { requests.push({ command, args }); return snapshot; } });
  const old = { paperId: "paper-a", projectId: "project-a", downloadId: "download-a" };
  await ipc.attachInstitutionDownloadToPaper(old); assert.deepEqual(plain(requests[0].args.input), old);
  await ipc.attachInstitutionDownloadToPaper({ ...old, sourceRecordId: "source-a", validationId: "ticket-a" });
  assert.equal(requests[1].args.input.sourceRecordId, "source-a"); assert.equal(requests[1].args.input.validationId, "ticket-a");
  await ipc.createImportReviewBatchFromSearch({ requireIsolatedLibrary: true, candidateIds: ["online-a"] });
  assert.equal(requests[2].args.input.requireIsolatedLibrary, true);
});

// Execute the actual workbench entry/commit callbacks, not source markers. The
// simulated backend deliberately differs from the settings directory, so a
// forgotten frozen-library handoff cannot pass unnoticed.
function workbench(options = {}) {
  const ast = ts.createSourceFile("App.tsx", appSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = ["beginSinglePaperAcquisition", "createReviewBatchFromInstitutionSearch", "executeActiveImportCommit", "rollbackImportCommit"];
  const declarations = [];
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && names.includes(node.name?.text)) declarations.push(node.getText(ast));
    ts.forEachChild(node, visit);
  };
  visit(ast); assert.equal(declarations.length, names.length);
  const calls = { check: [], review: [], commit: [], rollback: [], opened: [], notices: [], refreshed: [], reconcile: 0 };
  const state = { current: options.intent ?? null };
  const originRef = { current: { ...origin } };
  const env = {
    ...flow, singleAcquisitionRef: state, acquisitionOriginRef: originRef,
    acquisitionNonce: { current: 0 }, libraryStatus: { databaseDir: "fixture-isolated" },
    settings: { databaseDir: "incorrect-settings-directory" }, activeProject: { id: "project-a" }, importReviewBusy: "",
    activeImportReviewBatch: batch, importCommitClientIdRef: { current: null }, importRollbackClientIdsRef: { current: new Map() },
    importCommitPreview: { batchId: "batch-a", previewId: "preview-a", previewHash: "preview-hash", batchVersion: 1,
      expectedRevision: 1, counts: { unresolvedCount: 0, changedCount: 1 }, items: [{ blockingCodes: [] }] },
    setSingleAcquisition: (intent) => { state.current = intent; },
    updateSingleAcquisition: (intent) => { if (state.current?.nonce === intent.nonce && flow.singlePaperAcquisitionCurrent(state.current, originRef.current)) state.current = intent; },
    setActiveImportReviewBatch: (value) => { calls.opened.push(value); },
    setImportReviewBatches: () => {}, setWorkspaceTab: () => {}, setImportReviewBusy: () => {},
    setImportCommitResult: () => {}, setImportCommitPreview: () => {}, setImportRollbackResult: () => {}, setImportCommitStatus: () => {},
    onNotice: (...args) => { calls.notices.push(args); },
    checkSingleFullTextLibrary: async (directory) => { calls.check.push(directory); if (options.rejectLibrary) throw new Error("ISOLATED_LIBRARY_REQUIRED"); },
    createImportReviewBatchFromSearch: async (input) => { calls.review.push(input); return options.review ? options.review(input) : batch; },
    confirmDesktopAction: async () => options.confirm !== false,
    executeImportReviewCommit: async (input) => { calls.commit.push(input); return options.commit ? options.commit(input) : { ...commit, counts: { changedCount: 1, insertCount: 1, mergeCount: 0 }, beforeRevision: 1, afterRevision: 2 }; },
    refreshAfterImportMutation: async (id) => { calls.refreshed.push(id); return []; },
    getImportReviewCommitStatus: async () => { calls.reconcile++; return null; },
    rollbackImportReviewCommit: async (input) => { calls.rollback.push(input); return { status: options.rollbackStatus ?? "blocked", rollbackConflicts: options.rollbackStatus === "rolled-back" ? [] : ["fixture conflict"] }; },
    refreshImportReviewCommitState: async () => {},
  };
  const api = compile(`${declarations.join("\n")}\nmodule.exports = { ${names.join(", ")} };`, {}, env);
  return { api, calls, state, originRef, candidate: { ...candidate, sourceIds: ["whu"], producerVersions: ["fixture-adapter"] },
    search: { ...search, sourceReports: [{ sourceId: "whu", connectorVersion: "fixture-adapter" }] } };
}
await check("production entry requires isolated-library check and opens exactly one review without auto commit", async () => {
  const host = workbench(); host.search.candidates = [host.candidate];
  await host.api.beginSinglePaperAcquisition(host.search, host.candidate);
  assert.deepEqual(host.calls.check, ["fixture-isolated"]); assert.equal(host.calls.review.length, 1);
  assert.deepEqual(plain(host.calls.review[0].candidateIds), ["online-a"]);
  assert.equal(host.calls.review[0].databaseDir, "fixture-isolated"); assert.equal(host.calls.review[0].requireIsolatedLibrary, true);
  assert.equal(host.state.current.phase, "review"); assert.equal(host.calls.commit.length, 0);
});
await check("production non-isolated library failure keeps candidate and starts no review/write/download", async () => {
  const host = workbench({ rejectLibrary: true }); host.search.candidates = [host.candidate];
  await host.api.beginSinglePaperAcquisition(host.search, host.candidate);
  assert.equal(host.calls.review.length, 0); assert.equal(host.calls.commit.length, 0); assert.equal(host.state.current.phase, "failed");
});
await check("production missing or ambiguous candidate producer settles preparation instead of staying busy", async () => {
  for (const variant of ["missing", "ambiguous"]) {
    const intent = fresh(); const host = workbench({ intent });
    host.search.candidates = variant === "missing" ? [] : [{ ...host.candidate, producerVersions: ["a", "b"] }];
    // The intent was valid when frozen; test a stale/ambiguous snapshot at the
    // production review boundary rather than the earlier identity rejection.
    await host.api.createReviewBatchFromInstitutionSearch(host.search, [host.candidate.id], intent);
    assert.equal(host.state.current.phase, "failed"); assert.equal(host.calls.review.length, 0); assert.equal(host.calls.commit.length, 0);
  }
});
await check("production review preparation ignores a late response after session change", async () => {
  let finish; const host = workbench({ review: () => new Promise((resolve) => { finish = resolve; }) }); host.search.candidates = [host.candidate];
  const pending = host.api.beginSinglePaperAcquisition(host.search, host.candidate); await flush();
  host.originRef.current = { ...origin, conversationRevision: 10 }; finish(batch); await pending;
  assert.equal(host.calls.opened.length, 0); assert.equal(host.calls.commit.length, 0); assert.notEqual(host.state.current.phase, "review");
});
await check("production commit requires explicit confirmation and freezes library/IDs", async () => {
  const decline = workbench({ intent: reviewed(), confirm: false }); await decline.api.executeActiveImportCommit();
  assert.equal(decline.calls.commit.length, 0);
  const host = workbench({ intent: reviewed() }); await host.api.executeActiveImportCommit();
  assert.equal(host.calls.commit.length, 1); assert.equal(host.calls.commit[0].databaseDir, "fixture-isolated");
  assert.equal(host.calls.commit[0].requireIsolatedLibrary, true); assert.equal(host.state.current.paperId, "paper-a");
  assert.equal(host.state.current.sourceRecordId, "source-a"); assert.equal(host.state.current.phase, "download");
});
await check("production commit failure settles without retry, inferred identities or automatic rollback", async () => {
  const host = workbench({ intent: reviewed(), commit: async () => { throw new Error("fixture lost response"); } });
  await host.api.executeActiveImportCommit(); assert.equal(host.state.current.phase, "failed");
  assert.equal(host.state.current.paperId, undefined); assert.equal(host.calls.commit.length, 1); assert.equal(host.calls.reconcile, 0);
});
await check("production late commit cannot open a reader or refresh a different session", async () => {
  let finish; const host = workbench({ intent: reviewed(), commit: () => new Promise((resolve) => { finish = resolve; }) });
  const pending = host.api.executeActiveImportCommit(); await flush(); host.originRef.current = { ...origin, conversationId: "session-b" };
  finish(commit); await pending; assert.equal(host.calls.refreshed.length, 0); assert.notEqual(host.state.current.phase, "download");
});
await check("production blocked rollback does not falsely cancel acquisition or claim metadata was removed", async () => {
  const entry = { commitId: "commit-a", afterRevision: 2, batchStatus: "committed", batchId: "batch-a" };
  const blocked = workbench({ intent: reviewed() }); await blocked.api.rollbackImportCommit(entry);
  assert.equal(blocked.state.current.phase, "review"); assert.equal(blocked.calls.rollback.length, 1);
  const completed = workbench({ intent: reviewed(), rollbackStatus: "rolled-back" }); await completed.api.rollbackImportCommit(entry);
  assert.equal(completed.state.current.phase, "cancelled");
});

await check("reading handoff continues to use protected main-input drafts", () => {
  const scope = { kind: "current-page", paperId: "paper-a", documentVersionId: "version-a", pageIndex: 0 };
  const intent = reading.createAgentReadingDraftIntent("summarize-page", scope, candidate.title, origin, 1);
  assert.equal(reading.receiveAgentReadingDraft("unsent question", intent, origin, 0), "confirm");
  assert.equal(reading.receiveAgentReadingDraft("", intent, origin, 0), "apply");
  assert.equal(reading.receiveAgentReadingDraft("", intent, { ...origin, conversationRevision: 9 }, 0), "ignore");
});
await check("production JSX renders bounded single-paper controls without a second chat input", () => {
  const api = compile(componentSource, { "../lib/desktop": {}, "../lib/sideraInstitution": {}, "../lib/singlePaperAcquisition": flow });
  const html = renderToStaticMarkup(React.createElement(api.InstitutionSinglePaperAcquisition, { intent: reviewed(), origin, validatePdf: () => {}, onChange: () => {}, onOpenSource: () => {}, onRead: () => {} }));
  assert.match(html, /待审查/); assert.ok(!html.includes("textarea")); assert.ok(!html.includes("确认关联此 PDF"));
});
console.log(`PASS ${checks} single-paper production checks. Rust/native/model/performance remain separate gates.`);
