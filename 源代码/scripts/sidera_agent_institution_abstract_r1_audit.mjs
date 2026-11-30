import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Real source-selection functions, shipped JSX handlers, IPC and extension.
// Controlled promises/clocks only: no provider, WHU, native browser or library.
const require = createRequire(import.meta.url);
const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");
function compile(source, mocks = {}, globals = {}) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText, { structuredClone, URL, AbortController, DOMException, setTimeout, clearTimeout,
    ...globals, module, exports: module.exports, require: (name) => mocks[name] ?? require(name) });
  return module.exports;
}
const online = compile(await read("src/lib/agentInstitution.ts"));
const workspace = compile(await read("src/lib/agentResearchWorkspace.ts"));
const focus = compile(await read("src/lib/sideraFocus.ts"));
const component = await read("src/components/AgentInstitutionResources.tsx");
const appSource = await read("src/App.tsx"), dualSource = await read("src/components/AgentDualBackgroundPage.tsx");
const scope = { databaseDir: "D:/fixture/isolated", projectId: "project", conversationId: "a" };
const candidate = { id: "c1", title: "Exact cited article", authors: ["Alice"], doi: "10.1234/exact",
  sourceDatabase: "Fixture", year: 2024, abstractText: "Actual source abstract.", detailLocator: "opaque-exact",
  connectorIds: ["whu-academic-discovery-v2"], producerVersions: ["whu-academic-discovery-v2-structured"] };
const snapshot = { taskId: "search-a", epoch: 7, status: "complete", message: "完成",
  candidates: [candidate], truth: { resultLimit: 40, pagesScanned: 2, coverage: 1, recordsAccepted: 1 } };
const evidence = { id: "abstract-hash", searchId: "search-old", generation: 3, query: "old query",
  capturedAtMs: 100, contentSha256: "hash", candidate: structuredClone(candidate), truth: { ...snapshot.truth } };
const plain = (v) => JSON.parse(JSON.stringify(v));
let checks = 0;
async function check(label, fn) { await fn(); checks++; console.log(`PASS ${label}`); }
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve)); };
function ast(name, source) { return ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); }
function find(file, predicate) {
  let result;
  const walk = (node) => { if (!result && predicate(node)) result = node; ts.forEachChild(node, walk); };
  walk(file); assert.ok(result, "production handler exists"); return result;
}
const appAst = ast("App.tsx", appSource), dualAst = ast("Agent.tsx", dualSource);
const jsxHandler = (file, name) => find(file, (n) => ts.isJsxAttribute(n) && n.name.text === name).initializer.expression.getText(file);
const declaration = (file, name) => find(file, (n) => ts.isVariableDeclaration(n) && n.name.getText(file) === name).initializer.getText(file);

await check("source selection restores A -> B -> A in memory; workspace/restart resets", () => {
  const selection = new online.AgentInstitutionSourceSelection();
  assert.equal(selection.select("w", null, false), false);
  assert.equal(selection.select("w", "a", true), true);
  assert.equal(selection.select("w", "b", true), false);
  assert.equal(selection.select("w", "a", false), true);
  assert.equal(selection.select("w", null, true), false);
  assert.equal(selection.select("w", "a", false), true);
  assert.equal(selection.select("other", "a", true), false);
  assert.equal(new online.AgentInstitutionSourceSelection().select("w", "a", false), false);
  assert.ok(online.institutionOwnerMatches({ ...scope, databaseDir: "d:\\fixture\\isolated\\" }, scope));
  assert.ok(!online.institutionOwnerMatches({ ...scope, conversationId: "b" }, scope));
});
await check("three exclusive prompt scopes are frozen clones; no labels/URLs as authority", () => {
  for (const context of [
    { kind: "institution", institutionContext: { institutionId: "whu" }, workspaceKey: "w", label: "UI only" },
    { kind: "hotspot", hotspotId: "h", snapshotId: "v20", workspaceKey: "w", label: "UI only" },
    { kind: "document", readingContext: { kind: "current-page", paperId: "p", documentVersionId: "v", pageIndex: 1 }, workspaceKey: "w", label: "UI only" },
  ]) {
    const wire = workspace.agentResearchPromptContext(context);
    assert.equal(Object.keys(wire).length, 1); assert.ok(!JSON.stringify(wire).includes("UI only"));
    if (context.kind === "document") { context.readingContext.pageIndex = 8; assert.equal(wire.readingContext.pageIndex, 1); }
    if (context.kind === "institution") { context.institutionContext.institutionId = "other"; assert.equal(wire.institutionContext.institutionId, "whu"); }
  }
});
await check("actual composer source handler protects bound drafts and never sends", () => {
  for (const [draft, kind, confirm] of [["my unsent question", "document", true], ["", "document", false], ["question", "institution", false]]) {
    const calls = []; const api = compile(`exports.request = ${declaration(dualAst, "requestInstitutionSource")};`, {}, {
      draft, researchContext: { kind }, onlineSourceNeedsDraftConfirmation: online.onlineSourceNeedsDraftConfirmation,
      setPendingReadingDraft: (v) => calls.push(["reading", v]), setPendingInstitutionSource: (v) => calls.push(["confirm", v]),
      onChooseInstitutionSource: () => calls.push(["source"]), composerTextareaRef: { current: { focus: () => calls.push(["focus"]) } },
    });
    api.request(); assert.equal(calls.some(([c, v]) => c === "confirm" && v === true), confirm);
    assert.equal(calls.some(([c]) => c === "source"), !confirm); assert.ok(!calls.some(([c]) => c === "send"));
  }
});
await check("historical abstract remains one immutable old snapshot, never a fresh search", () => {
  const result = online.institutionEvidenceSnapshot(evidence); evidence.candidate.title = "late mutation";
  assert.equal(result.candidates[0].title, "Exact cited article"); evidence.candidate.title = "Exact cited article";
  assert.equal(result.startedAtMs, 100); assert.equal(result.finishedAtMs, 100);
  assert.equal(result.taskId, "search-old"); assert.equal(result.status, "partial");
  assert.match(result.message, /历史/); assert.equal(result.request.connectorIds[0], "whu-academic-discovery-v2");
});
await check("50 online references are preserved and never treated as galaxy paper IDs", () => {
  const refs = Array.from({ length: 50 }, (_, i) => ({ kind: "institution-abstract", entityId: `e${i}`, mentionOrder: i,
    role: "cited", citationIndex: i + 1, relationSummary: "abstract", institutionEvidence: evidence }));
  assert.equal(focus.normalizeSideraReferences(refs).length, 50);
  assert.equal(focus.isSideraMessageFocusReady({ status: "complete", entityRefs: refs }), false);
});

function ui(options = {}) {
  const cells = [], pending = new Map(); let cursor = 0, tree;
  const calls = { load: [], navigation: [], acquire: [], source: 0, conversation: 0, off: 0, styles: 0 };
  let live;
  const hooks = {
    useState(initial) { const i = cursor++; cells[i] ??= { value: typeof initial === "function" ? initial() : initial };
      return [cells[i].value, (v) => { cells[i].value = typeof v === "function" ? v(cells[i].value) : v; }]; },
    useRef(initial) { const i = cursor++; cells[i] ??= { value: { current: initial } }; return cells[i].value; },
    useEffect(callback, deps) { const i = cursor++; const previous = cells[i];
      if (!previous || !deps || deps.some((v, index) => !Object.is(v, previous.deps[index]))) {
        previous?.cleanup?.(); cells[i] = { deps }; pending.set(i, callback);
      }
    },
  };
  const api = compile(component, { react: hooks, "../lib/agentInstitution": online,
    get "./agentProjectEvidence.css"() { calls.styles++; return {}; },
    "@tauri-apps/api/core": { invoke: async (command, input) => { calls.load.push({ command, input }); return options.load ? options.load(command, input) : { displayedSnapshot: snapshot }; } },
    "@tauri-apps/api/event": { listen: async (name, handler) => { live = handler; return () => { calls.off++; }; } },
    "../lib/sideraInstitution": { openSideraResearchResult: async (input) => { calls.navigation.push(input); return options.open?.(input); } },
  });
  let props = { scope, active: true, evidence: null, onClearEvidence: () => { props.evidence = null; },
    onUseSource: () => { calls.source++; }, onShowConversation: () => { calls.conversation++; },
    onAcquire: (...values) => calls.acquire.push(values), ...options.props };
  const render = () => { cursor = 0; tree = api.AgentInstitutionResources(props);
    for (const [i, callback] of pending) { pending.delete(i); cells[i].cleanup = callback(); } return tree; };
  const walk = (node, predicate) => {
    if (!node || typeof node !== "object") return;
    if (predicate(node)) return node;
    for (const child of [node.props?.children].flat(Infinity)) { const found = walk(child, predicate); if (found) return found; }
  };
  const content = (node) => typeof node === "string" || typeof node === "number" ? String(node)
    : (Array.isArray(node) ? node : [node?.props?.children]).flat(Infinity).map((c) => c === node ? "" : content(c)).join("");
  const button = (label) => walk(render(), (n) => n.type === "button" && content(n).includes(label));
  return { calls, render, update: (v) => { props = { ...props, ...v }; render(); }, event: (payload) => live?.({ payload }),
    text: () => renderToStaticMarkup(render()), button,
    click: async (label) => { const b = button(label); assert.ok(b && !b.props.disabled, label); b.props.onClick(); await flush(); render(); },
    dispose: () => { for (const cell of cells) cell?.cleanup?.(); } };
}
await check("resource panel has no second input and browsing never selects scope or starts download", async () => {
  const page = ui(); page.render(); await flush();
  assert.ok(!page.text().includes("<input") && !page.text().includes("<textarea"));
  await page.click("查看摘要"); assert.match(page.text(), /Actual source abstract/);
  assert.equal(page.calls.source, 0); assert.equal(page.calls.acquire.length, 0);
  await page.click("核对原始记录");
  assert.deepEqual(plain(page.calls.navigation[0]), { candidateId: "c1", searchId: "search-a", owner: scope, target: "record" });
  await page.click("获取单篇全文"); assert.equal(page.calls.acquire.length, 1);
  assert.equal(page.calls.acquire[0][0].taskId, "search-a"); assert.equal(page.calls.source, 0);
  await page.click("用于下一轮问题"); assert.equal(page.calls.source, 1); page.dispose();
});
await check("owned event filtering, delayed initial snapshot, reopen and A -> B -> A isolation", async () => {
  const pending = []; const page = ui({ load: (_c, input) => new Promise((resolve) => pending.push({ input, resolve })) });
  page.render(); await flush();
  page.event({ owner: { ...scope, conversationId: "other" }, displayedSnapshot: { ...snapshot, message: "FOREIGN" } });
  assert.ok(!page.text().includes("FOREIGN"));
  page.event({ owner: scope, displayedSnapshot: { ...snapshot, message: "CURRENT" } });
  pending[0].resolve({ displayedSnapshot: { ...snapshot, message: "STALE INITIAL" } }); await flush();
  assert.match(page.text(), /CURRENT/); assert.ok(!page.text().includes("STALE INITIAL"));
  page.update({ scope: { ...scope, conversationId: "b" } }); await flush();
  page.update({ scope }); await flush();
  pending[1].resolve({ displayedSnapshot: { ...snapshot, message: "LATE B" } });
  pending[2].resolve({ displayedSnapshot: { ...snapshot, message: "RESTORED A" } }); await flush();
  assert.match(page.text(), /RESTORED A/); assert.ok(!page.text().includes("LATE B"));
  page.update({ active: false }); page.update({ active: true }); await flush();
  assert.equal(page.calls.load.length, 4); page.dispose();
});
await check("online-only mount loads its own compact styles and separates scrollable cards/buttons", async () => {
  const page = ui(); page.render(); await flush();
  assert.equal(page.calls.styles, 1);
  const html = page.text();
  assert.match(html, /class="agent-project-evidence__list"/);
  assert.equal((html.match(/class="agent-project-evidence__actions"/g) || []).length, 2);
  assert.match(html, /<h2>武大在线资源/); assert.match(html, /<h3>Exact cited article/);
  assert.match(await read("src/components/agentProjectEvidence.css"), /button\s*\{[^}]*border:/);
  assert.equal(page.button("查看摘要").props["aria-expanded"], false);
  await page.click("查看摘要"); assert.equal(page.button("查看摘要").props["aria-expanded"], true);
  page.dispose();
});
await check("same-task authentication progress, partial pagination reason and failures retain candidates", async () => {
  const page = ui(); page.render(); await flush();
  page.event({ owner: scope, activeAttempt: { ...snapshot, status: "awaiting-user-auth", message: "等待官方认证" } });
  assert.match(page.text(), /无需重新发送/);
  page.event({ owner: scope, displayedSnapshot: { ...snapshot, status: "partial", code: "PARTIAL",
    sourceReports: [{ sourceId: "whu", status: "partial", code: "PARTIAL", message: "官方分页未向前推进，保留已取得摘要" }] } });
  assert.match(page.text(), /官方分页未向前推进/); assert.match(page.text(), /Exact cited article/);
  page.event({ owner: scope, displayedSnapshot: snapshot, lastFailure: { status: "failed", message: "认证后的父页面未就绪" } });
  assert.match(page.text(), /认证后的父页面未就绪/); assert.match(page.text(), /此前结果保留/);
  assert.match(page.text(), /Exact cited article/); assert.equal(page.calls.navigation.length, 0);
  assert.equal(page.calls.acquire.length, 0); assert.equal(page.calls.source, 0);
  page.dispose();
});
await check("authentication cancellation and parent failures are distinct from model and account errors", async () => {
  const pi = compile(await read("src/lib/sideraPi.ts"), {
    "@tauri-apps/api/core": { isTauri: () => true, invoke: () => { throw new Error("No native operations in error fixture"); } },
    "@tauri-apps/api/event": { listen: () => { throw new Error("No event subscriptions in error fixture"); } },
  });
  const codes = ["SIDERA_RESEARCH_SEARCH_AUTH_CANCELLED", "SIDERA_INSTITUTION_AUTH_HANDOFF_TARGET_UNAVAILABLE",
    "SIDERA_INSTITUTION_AUTH_PARENT_MISSING", "SIDERA_INSTITUTION_AUTH_PARENT_NAVIGATE_FAILED",
    "SIDERA_INSTITUTION_AUTH_PARENT_LOAD_TIMEOUT", "SIDERA_INSTITUTION_AUTH_PARENT_VERIFY_TIMEOUT",
    "SIDERA_INSTITUTION_AUTH_PARENT_FAILED", "SIDERA_INSTITUTION_AUTH_PARENT_REPLACED"];
  const messages = codes.map((code) => pi.describeSideraPiError(new Error(code)));
  assert.equal(new Set(messages).size, codes.length);
  assert.match(messages[0], /取消/); assert.match(messages[4], /加载超时/); assert.match(messages[5], /核对超时/);
  for (const message of messages) { assert.ok(!message.includes("检测 Agent") && !message.includes("请手动完成官方登录")); }
  assert.equal(pi.isSideraPiTurnErrorCurrent({ sessionId: "a", messageId: "old", revision: 2 },
    { sessionId: "a", messageId: "new", revision: 3 }), false);
  assert.equal(pi.isSideraPiTurnErrorCurrent({ sessionId: "a", messageId: "new", revision: 3 },
    { sessionId: "a", messageId: "new", revision: 3 }), true);
});
await check("historical record links use saved evidence ID not current query; late navigation cannot backfill", async () => {
  let reject; const page = ui({ props: { evidence }, open: () => new Promise((_r, fail) => { reject = fail; }) });
  page.render(); await flush();
  const click = page.click("核对原始记录"); await flush();
  assert.equal(page.calls.navigation[0].searchId, "search-old"); assert.equal(page.calls.navigation[0].evidenceId, evidence.id);
  page.update({ scope: { ...scope, conversationId: "b" }, evidence: null }); await flush();
  page.update({ scope }); await flush(); reject(new Error("LATE NAVIGATION")); await click;
  assert.ok(!page.text().includes("LATE NAVIGATION")); page.dispose();
});
await check("actual full-text handoff freezes exact owner/candidate and does not submit or download", () => {
  let handoff; const calls = [];
  const origin = { workspaceKey: "w", workspaceEpoch: 2, conversationId: "a", conversationRevision: 3 };
  const api = compile(`exports.acquire = ${jsxHandler(appAst, "onAcquireInstitutionPaper")};`, {}, {
    piConversationLoading: false, piActiveConversation: { id: "a" }, agentReadingOrigin: origin, getAgentReadingOrigin: () => origin,
    readingOriginsEqual: (a, b) => JSON.stringify(a) === JSON.stringify(b), agentDatabaseDir: scope.databaseDir,
    activeProject: { id: "project" }, institutionHandoffNonce: { current: 0 },
    setInstitutionAcquisitionHandoff: (v) => { handoff = v; }, setLiteratureWorkspaceTab: (v) => calls.push(v), setActiveView: (v) => calls.push(v),
  });
  api.acquire(snapshot, candidate, evidence.id); candidate.title = "changed after click";
  assert.equal(handoff.candidate.title, "Exact cited article"); candidate.title = "Exact cited article";
  assert.deepEqual(plain(handoff.owner), scope); assert.equal(handoff.evidenceId, evidence.id);
  assert.deepEqual(calls, ["ingest", "search"]); assert.ok(!("paperId" in handoff.candidate));
});
await check("real IPC preserves owner/evidence/search ID; workbench listener rejects Agent traffic", async () => {
  const navigation = compile(await read("src/lib/sideraRecordNavigation.ts")); const calls = []; let deliver;
  const api = compile(await read("src/lib/sideraInstitution.ts"), {
    "./sideraRecordNavigation": navigation,
    "@tauri-apps/api/core": { isTauri: () => true, invoke: async (...v) => { calls.push(v); return { ok: true }; } },
    "@tauri-apps/api/event": { listen: async (_name, cb) => { deliver = cb; return () => {}; } },
  });
  await api.openSideraResearchResult({ candidateId: "c1", searchId: "search-old", owner: scope, evidenceId: "abstract-hash", target: "record" });
  assert.equal(calls[0][0], "sidera_research_result_open"); assert.deepEqual(plain(calls[0][1].input.owner), scope);
  const events = []; await api.listenSideraResearchSearch((v) => events.push(v));
  deliver({ payload: { owner: scope, displayedSnapshot: snapshot } }); deliver({ payload: { displayedSnapshot: snapshot } });
  assert.equal(events.length, 1);
});
await check("shipped online bridge has no extra 65s timer, cancellation frees pending listener", async () => {
  const tools = [], timers = new Map(); let timerId = 0;
  const api = compile(await read("src-tauri/resources/sidera_pi_paper_tools.ts"), {}, {
    process: { env: { SIDERA_PI_TOOL_NONCE: "fixture" } },
    setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; }, clearTimeout: (id) => timers.delete(id),
  });
  api.default({ registerTool: (v) => tools.push(v) });
  const signal = new AbortController(); const search = tools.find((v) => v.name === "sidera_search_institution_papers");
  const pending = search.execute("call", { query: "fixture" }, signal.signal, null, { ui: { editor: () => new Promise(() => {}) } });
  assert.equal(timers.size, 0); signal.abort(); await assert.rejects(pending, /ABORTED/);
  const localSignal = new AbortController(); const local = tools.find((v) => v.name === "sidera_search_local_papers");
  const localPending = local.execute("call", { query: "fixture" }, localSignal.signal, null, { ui: { editor: () => new Promise(() => {}) } });
  assert.equal([...timers.values()][0].ms, 65_000); localSignal.abort(); await assert.rejects(localPending, /ABORTED/); assert.equal(timers.size, 0);
  assert.equal(search.parameters.properties.resultLimit.enum.join(","), "40,100");
});

console.log(`PASS Agent WHU abstract R1: ${checks} behavioral checks; native/model/performance UNVERIFIED`);
