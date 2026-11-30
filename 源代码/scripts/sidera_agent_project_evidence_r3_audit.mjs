import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const globals = { Error, structuredClone, TextEncoder, crypto: webcrypto, AbortController, DOMException, setTimeout, clearTimeout };
function compile(source, bindings = {}, imports = {}) {
  const module = { exports: {} };
  const context = vm.createContext({ ...globals, ...bindings, module, exports: module.exports,
    require: (name) => name in imports ? imports[name] : require(name) });
  vm.runInContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText, context);
  return { api: module.exports, context };
}
const navigation = compile(await read("src/lib/documentEvidenceNavigation.ts")).api;
const actions = compile(await read("src/lib/agentReadingActions.ts")).api;
const evidence = compile(await read("src/lib/projectSavedEvidence.ts"), {}, { "./documentEvidenceNavigation.ts": navigation }).api;
const workspace = compile(await read("src/lib/agentResearchWorkspace.ts")).api;
const source = await read("src/components/AgentProjectEvidence.tsx");
const tree = ts.createSourceFile("AgentProjectEvidence.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function find(predicate, root = tree) {
  let found;
  const walk = (node) => { if (!found && predicate(node)) found = node; ts.forEachChild(node, walk); };
  walk(root); assert.ok(found); return found;
}
const callback = (name) => find((node) => ts.isVariableDeclaration(node) && node.name.getText(tree) === name).initializer.getText(tree);
const pageEffect = find((node) => ts.isCallExpression(node) && node.expression.getText(tree) === "useEffect"
  && node.arguments[0].getText(tree).includes("setLoading(true)")).arguments[0].getText(tree);
const plain = (value) => JSON.parse(JSON.stringify(value));
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 1)); };
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const quote = "Exact original α + β = 1.";
const text = { documentVersionId: "v1", documentSha256: "sha", pageIndex: 1, pageLabel: "2", sourceKind: "native", text: `Before ${quote} after` };
const anchor = { id: "anchor-1", documentVersionId: "v1", documentSha256: "sha", pageIndex: 1, pageLabel: "2", sourceKind: "native",
  startOffsetUtf16: 7, endOffsetUtf16: 7 + quote.length, quote,
  quoteSha256: Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(quote))).toString("hex"),
  prefix: "Before ", suffix: " after", rects: [{ x: 0.1, y: 0.2, width: 0.4, height: 0.04 }] };
const item = { id: "e1", projectId: "project-a", paperId: "paper-a", documentVersionId: "v1", documentSha256: "sha",
  label: "User label", noteText: "User note", quotePreview: quote, pageIndex: 1, pageLabel: "2", sourceKind: "native",
  anchorState: "stored", storedStatus: "active", createdAtMs: 1, updatedAtMs: 2 };
const detail = { ...item, anchor };
const origin = { workspaceKey: "a", workspaceEpoch: 2, conversationId: "session-a", conversationRevision: 4 };
const target = { databaseDir: "mock-only", projectId: "project-a" };
const manifest = { ...target, paperId: "paper-a", documentVersionId: "v1", pageCount: 3, versions: [{ id: "v1", sha256: "sha" }] };
const reader = { loadManifest: async () => manifest, loadPageText: async () => text };
function deadlineClock() {
  let sequence = 0; const timers = new Map();
  const api = compile(awaitNavigationSource, {
    setTimeout: (run, delay) => { const id = ++sequence; timers.set(id, { run, delay }); return id; },
    clearTimeout: (id) => timers.delete(id),
  }).api;
  return { deadline: api.withDocumentReadingDeadline, timers,
    fire(delay) { const entry = [...timers.entries()].find(([, value]) => value.delay === delay);
      assert.ok(entry, `expected pending ${delay}ms deadline`); timers.delete(entry[0]); entry[1].run(); } };
}
const awaitNavigationSource = await read("src/lib/documentEvidenceNavigation.ts");
let checks = 0;
const check = async (name, run) => { await run(); checks++; console.log(`PASS ${name}`); };

const core = await read("src-tauri/core/src/document_evidence.rs");
const sql = (name) => core.match(new RegExp(`(?:pub )?const ${name}: &str = r#"([\\s\\S]*?)"#;`))[1];
const db = new DatabaseSync(":memory:"); db.exec(sql("DOCUMENT_EVIDENCE_SCHEMA"));
const insert = db.prepare("INSERT INTO saved_evidence VALUES(?,?,?,'v1',?,'Label','User note',?,?,'active',?,?)");
for (let i = 0; i < 65; i++) {
  const id = `e-${String(i).padStart(3, "0")}`;
  const original = { ...anchor, quote: i === 4 ? "原文百分比 10%" : `Original ${i}`, documentSha256: "sha" };
  const json = i === 6 ? "broken" : JSON.stringify(i % 2 ? { anchor: original, canonicalBaseline: original } : original);
  insert.run(id, "project-a", i % 2 ? "paper-b" : "paper-a", "sha", json, id, 1000 - Math.floor(i / 3), 1000 - Math.floor(i / 3));
}
insert.run("other", "project-b", "paper-a", "sha", JSON.stringify(anchor), "other", 5000, 5000);
db.exec("PRAGMA query_only=ON");
const querySql = db.prepare(sql("PROJECT_SAVED_EVIDENCE_PAGE_SQL"));
const query = (q = "", paper = null, cursor = null, limit = 30) => querySql.all("project-a", q, paper,
  cursor?.updated_at_ms ?? null, cursor?.id ?? null, limit + 1);

await check("production SQL uses project-bound keyset pagination without missing equal timestamps", () => {
  const ids = []; let cursor = null;
  do { const rows = query("", null, cursor); const more = rows.length > 30; const visible = rows.slice(0, 30);
    ids.push(...visible.map((row) => row.id)); cursor = more ? visible.at(-1) : null;
  } while (cursor);
  assert.equal(ids.length, 65); assert.equal(new Set(ids).size, 65); assert.ok(!ids.includes("other"));
});
await check("actual SQL searches legacy/envelope original quotes, labels and notes before limiting", () => {
  assert.equal(query("原文百分比 10%", null, null)[0].id, "e-004");
  assert.equal(query("Original 5", "paper-b")[0].id, "e-005");
  assert.ok(query("USER NOTE").length); assert.equal(query("x' OR 1=1 --").length, 0);
});
await check("corrupt JSON stays a browsable row and same-id details cannot cross project boundaries", () => {
  assert.ok(query().some((row) => row.id === "e-006"));
  const get = db.prepare(sql("PROJECT_SAVED_EVIDENCE_DETAIL_SQL"));
  assert.equal(get.get("project-a", "other"), undefined);
  assert.ok(get.get("project-a", "e-005"));
});
await check("query-only production SQL leaves stored rows unchanged and cannot write", () => {
  const before = db.prepare("SELECT total_changes() AS n").get().n;
  query("Original"); assert.equal(db.prepare("SELECT total_changes() AS n").get().n, before);
  assert.throws(() => db.exec("UPDATE saved_evidence SET label='bad'"), /readonly/);
});
await check("project page guards reject duplicate identities, wrong projects and forged cursors", () => {
  const input = { ...target, limit: 30 };
  evidence.validateProjectEvidencePage({ items: [item], nextCursor: null }, input);
  for (const page of [{ items: [item, item], nextCursor: null }, { items: [{ ...item, projectId: "b" }], nextCursor: null },
    { items: [item], nextCursor: { updatedAtMs: 2, id: "wrong" } }]) assert.throws(() => evidence.validateProjectEvidencePage(page, input));
});
await check("lightweight evidence state survives closing tools, while workspace reset is empty", () => {
  let state = workspace.emptyAgentToolWorkspace(); state = workspace.openAgentTool(state, "evidence");
  state.evidence.query = "test"; state.evidence.scrollOffset = 180;
  assert.equal(workspace.closeAgentTools(state).evidence.scrollOffset, 180);
  assert.equal(workspace.emptyAgentToolWorkspace().evidence.query, "");
  const next = evidence.changeEvidencePage(state.evidence, { id: "e1", updatedAtMs: 2 }, "next");
  assert.equal(next.cursors.length, 2); assert.equal(next.scrollOffset, 0);
  assert.equal(evidence.resetEvidenceSearch(next, "new").cursors.length, 1);
});
await check("stored detail identity is checked without treating stored content as this-turn verified evidence", () => {
  assert.equal(evidence.validateProjectEvidenceDetail(detail, item, "project-a").anchor.quote, quote);
  assert.throws(() => evidence.validateProjectEvidenceDetail({ ...detail, documentVersionId: "v2" }, item, "project-a"));
  assert.throws(() => evidence.validateProjectEvidenceDetail(detail, { ...item, anchorState: "corrupt" }, "project-a"));
});
await check("question preparation reads exact manifest/text and freezes only one original anchor", async () => {
  const scope = await evidence.prepareSavedEvidenceScope(detail, target, reader, new AbortController().signal, () => true);
  assert.equal(scope.kind, "selected-anchor"); assert.equal(scope.anchor.quote, quote);
  const intent = actions.createAgentReadingDraftIntent("ask-saved-evidence", scope, "Title", origin, 3);
  assert.equal(actions.receiveAgentReadingDraft("My unsent question", intent, origin, 0), "confirm");
  assert.equal(actions.receiveAgentReadingDraft("", intent, origin, 0), "apply");
  scope.anchor.quote = "changed"; assert.equal(intent.context.readingContext.anchor.quote, quote);
});
await check("missing version/fingerprint/text and late owners cannot become usable question scopes", async () => {
  for (const bad of [{ ...reader, loadManifest: async () => ({ ...manifest, versions: [] }) },
    { ...reader, loadPageText: async () => ({ ...text, text: "changed" }) },
    { ...reader, loadPageText: async () => ({ ...text, sourceKind: "ocr" }) }]) {
    await assert.rejects(evidence.prepareSavedEvidenceScope(detail, target, bad, new AbortController().signal, () => true));
  }
  assert.equal(await evidence.prepareSavedEvidenceScope(detail, target, reader, new AbortController().signal, () => false), null);
});

function itemHandler(overrides = {}) {
  const events = { opens: [], drafts: [], errors: [], busy: [] };
  const values = { props: { ...target, readingOrigin: origin, readerService: reader, onViewChange() {},
    onOpenEvidence: (request) => events.opens.push(plain(request)), onPrepareReadingAction: (...args) => events.drafts.push(plain(args)) },
    titles: { "paper-a": "Title" }, service: { get: async () => detail }, owner: "owner-a", ownerRef: { current: "owner-a" },
    queryKey: "query-a", queryRef: { current: "query-a" }, itemRequest: { current: { sequence: 0 } }, retryItem: { current: null },
    setBusy: (value) => events.busy.push(value), setItemError: (value) => events.errors.push(value), setDetail() {},
    withDocumentReadingDeadline: navigation.withDocumentReadingDeadline, ...evidence, ...overrides };
  const loaded = compile(`module.exports = { runItem: ${callback("runItem")}, cancelPreparation: ${callback("cancelPreparation")} };`, values);
  return { ...loaded.api, values, events };
}
await check("actual open handler sends one exact reader request without preparing or sending a question", async () => {
  const h = itemHandler(); await h.runItem(item, "open");
  assert.equal(h.events.opens.length, 1); assert.equal(h.events.opens[0].versionId, "v1"); assert.equal(h.events.drafts.length, 0);
});
await check("actual ask handler verifies original text and only hands off a bounded editable draft", async () => {
  const h = itemHandler(); await h.runItem(item, "ask");
  assert.equal(h.events.drafts.length, 1); assert.equal(h.events.drafts[0][0], "ask-saved-evidence");
  assert.equal(h.events.opens.length, 0); assert.equal(h.events.busy.at(-1), null);
});
await check("actual missing-title and corrupt-detail failures settle without opening substitute papers", async () => {
  const h = itemHandler({ titles: {} }); await h.runItem(item, "ask"); assert.equal(h.events.drafts.length, 0);
  assert.match(h.events.errors.at(-1), /无法确认/); assert.equal(h.events.busy.at(-1), null);
  const bad = itemHandler({ service: { get: async () => ({ ...detail, paperId: "wrong" }) } });
  await bad.runItem(item, "open"); assert.equal(bad.events.opens.length, 0);
});
await check("actual cancellation, repeated requests and A-B-A epochs isolate late details", async () => {
  const pending = deferred(); const h = itemHandler({ service: { get: () => pending.promise } });
  const first = h.runItem(item, "ask"); h.cancelPreparation(); pending.resolve(detail); await first;
  assert.equal(h.events.drafts.length, 0); assert.equal(h.events.busy.at(-1), null);
  const late = deferred(); const other = itemHandler({ service: { get: () => late.promise } });
  const run = other.runItem(item, "open"); other.values.ownerRef.current = "owner-a-new-epoch"; late.resolve(detail); await run;
  assert.equal(other.events.opens.length, 0);
  const p = deferred(); let calls = 0; const twice = itemHandler({ service: { get: () => ++calls === 1 ? p.promise : Promise.resolve(detail) } });
  const old = twice.runItem(item, "ask"); await settle(); assert.equal(calls, 1);
  await twice.runItem(item, "open"); p.resolve(detail); await old;
  assert.equal(twice.events.opens.length, 1); assert.equal(twice.events.drafts.length, 0);
});
await check("changing search/page before effects run invalidates a pending original navigation", async () => {
  const pending = deferred(); const h = itemHandler({ service: { get: () => pending.promise } });
  const run = h.runItem(item, "open"); h.values.queryRef.current = "query-b"; pending.resolve(detail); await run;
  assert.equal(h.events.opens.length, 0);
});

function effectHandler(service, deadline = navigation.withDocumentReadingDeadline) {
  const events = { pages: [], errors: [], loading: [] };
  const view = evidence.emptyAgentEvidenceView(); view.scrollOffset = 160;
  const values = { props: { ...target, view }, service, cursor: null, owner: "owner-a", ownerRef: { current: "owner-a" },
    itemRequest: { current: { sequence: 0 } }, retryItem: { current: null }, latest: { current: { view } },
    list: { current: { scrollTop: 0 } }, setLoading: (x) => events.loading.push(x), setError: (x) => events.errors.push(x),
    setPage: (x) => events.pages.push(x), setTitleError() {}, setDetail() {}, setTitles() {}, setBusy() {}, setItemError() {},
    requestAnimationFrame: (fn) => { fn(); return 1; }, cancelAnimationFrame() {},
    withDocumentReadingDeadline: deadline, ...evidence };
  const fn = compile(`module.exports = ${pageEffect};`, values).api;
  return { events, values, cleanup: fn() };
}
await check("actual list effect queries 30 records, restores scroll and never loads a PDF or model", async () => {
  let seen; const h = effectHandler({ query: async (input) => { seen = input; return { items: [item], nextCursor: null }; },
    titles: async () => ({ "paper-a": "Title" }) });
  await settle(); assert.equal(seen.limit, 30); assert.equal(h.values.list.current.scrollTop, 160);
  assert.equal(h.events.pages.at(-1).items.length, 1); assert.equal(h.events.loading.at(-1), false); h.cleanup();
});
await check("actual unmount cleanup rejects late list results and releases waiting state ownership", async () => {
  const pending = deferred(); const h = effectHandler({ query: () => pending.promise, titles: async () => ({}) });
  h.cleanup(); pending.resolve({ items: [item], nextCursor: null }); await settle();
  assert.equal(h.events.pages.length, 1); assert.equal(h.events.pages[0].items.length, 0);
});
await check("production list deadline settles at 15 seconds and late results cannot revive the list", async () => {
  const clock = deadlineClock(); const pending = deferred();
  const h = effectHandler({ query: () => pending.promise, titles: async () => ({}) }, clock.deadline);
  await settle(); clock.fire(15_000); await settle();
  assert.match(h.events.errors.at(-1), /15 秒/); assert.equal(h.events.loading.at(-1), false);
  assert.equal(clock.timers.size, 0);
  pending.resolve({ items: [item], nextCursor: null }); await settle();
  assert.equal(h.events.pages.length, 1); h.cleanup();
});
await check("actual detail and original-preparation timeouts clear busy state without creating a draft", async () => {
  const clock = deadlineClock(); const pending = deferred();
  const h = itemHandler({ service: { get: () => pending.promise }, withDocumentReadingDeadline: clock.deadline });
  const load = h.runItem(item, "open"); await settle(); clock.fire(15_000); await load;
  assert.match(h.events.errors.at(-1), /超时/); assert.equal(h.events.busy.at(-1), null);
  pending.resolve(detail); await settle(); assert.equal(h.events.opens.length, 0); assert.equal(clock.timers.size, 0);
  const page = deferred(); const prep = itemHandler({ withDocumentReadingDeadline: clock.deadline,
    props: { ...h.values.props, readerService: { ...reader, loadManifest: () => page.promise },
      onPrepareReadingAction: (...args) => h.events.drafts.push(args) } });
  const preparing = prep.runItem(item, "ask"); await settle(); clock.fire(60_000); await preparing;
  assert.match(prep.events.errors.at(-1), /超时/); assert.equal(prep.events.busy.at(-1), null);
  page.resolve(manifest); await settle(); assert.equal(h.events.drafts.length, 0); assert.equal(clock.timers.size, 0);
});
const readerSource = await read("src/components/AgentResearchReader.tsx");
const readerTree = ts.createSourceFile("AgentResearchReader.tsx", readerSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const tracked = find((node) => ts.isVariableDeclaration(node) && node.name.getText(readerTree) === "trackedService", readerTree)
  .initializer.arguments[0].getText(readerTree);
function trackedSave(service, notification) {
  return compile(`module.exports = (${tracked})();`, { props: { service }, saveNotification: notification,
    readingOriginsEqual: actions.readingOriginsEqual }).api;
}
await check("actual reader wrapper marks the index dirty only after an explicit save succeeds", async () => {
  let saves = 0; let refreshes = 0;
  const notification = { current: { origin, notify: () => refreshes++ } };
  const service = trackedSave({ ...reader, saveEvidence: async (input) => { saves++; return { id: input.id }; } }, notification);
  assert.equal(service.loadManifest, reader.loadManifest); assert.equal(saves, 0); assert.equal(refreshes, 0);
  assert.equal((await service.saveEvidence({ id: "e1" })).id, "e1"); assert.equal(saves, 1); assert.equal(refreshes, 1);
  const bad = trackedSave({ saveEvidence: async () => { throw new Error("failed save"); } }, notification);
  await assert.rejects(bad.saveEvidence({}), /failed save/); assert.equal(refreshes, 1);
});
await check("a late successful save cannot dirty a different workspace/session or a new A-B-A epoch", async () => {
  let oldRefresh = 0; let newRefresh = 0; const pending = deferred();
  const notification = { current: { origin, notify: () => oldRefresh++ } };
  const service = trackedSave({ saveEvidence: () => pending.promise }, notification);
  const saving = service.saveEvidence({}); notification.current = { origin: { ...origin, workspaceEpoch: 4 }, notify: () => newRefresh++ };
  pending.resolve({ id: "saved" }); await saving;
  assert.equal(oldRefresh, 0); assert.equal(newRefresh, 0);
});
const readToolsSource = await read("src/components/AgentResearchTools.tsx");
await check("actual tool JSX mounts only the selected tool and keeps evidence return/refresh state lightweight", () => {
  let lazy = 0; const mounted = []; let readerProps;
  const mockReact = { ...React, useRef: (value) => ({ current: value }), lazy: () => {
    const kind = ["hotspots", "reader", "evidence"][lazy++]; return (props) => {
      mounted.push(kind); if (kind === "reader") readerProps = props;
      return React.createElement("div", { "data-tool": kind });
    };
  } };
  const tools = compile(readToolsSource, {}, { react: mockReact, "../lib/agentResearchWorkspace": workspace,
    "../lib/desktop": { getV20GalaxyPayload() { throw new Error("unexpected result loading"); } } }).api.AgentResearchTools;
  let state = workspace.openAgentTool(workspace.emptyAgentToolWorkspace(), "evidence");
  const props = { ...target, workspaceKey: "a", state, readingOrigin: origin, onChange: (update) => { state = update(state); } };
  const html = renderToStaticMarkup(React.createElement(tools, props));
  assert.match(html, /data-tool="evidence"/); assert.deepEqual(mounted, ["evidence"]);
  state = workspace.openAgentPaper(state, { paperId: "paper-a", title: "Title", returnTool: "evidence", versionId: "v1", anchor });
  const openedReader = state.reader;
  renderToStaticMarkup(React.createElement(tools, { ...props, state }));
  assert.deepEqual(mounted, ["evidence", "reader"]);
  readerProps.onSavedEvidenceChange(); assert.equal(state.evidence.refreshRevision, 1);
  readerProps.onBackToHotspots(); assert.equal(state.tool, "evidence"); assert.equal(state.reader, openedReader);
});
const launcherSource = await read("src/components/AgentResearchToolLauncher.tsx");
await check("actual compact launcher exposes four tools and keyboard navigation preserves evidence and online entries", () => {
  const refs = []; const events = []; const document = { activeElement: null };
  const mockReact = { ...React, useId: () => "launcher", useEffect() {}, useLayoutEffect() {},
    useRef: (value) => { const ref = { current: value }; refs.push(ref); return ref; },
    useState: (value) => [value, () => {}] };
  const Launcher = compile(launcherSource, { document }, { react: mockReact }).api.AgentResearchToolLauncher;
  const props = { open: true, workspaceOpen: false, onOpenChange: (value) => events.push(["open", value]),
    onSelect: (value) => events.push(["select", value]), onCloseWorkspace: () => events.push(["close"]) };
  const elements = [];
  function walk(element) { if (!React.isValidElement(element)) return; elements.push(element);
    React.Children.forEach(element.props.children, walk); }
  walk(Launcher(props));
  const menu = elements.find((element) => element.props.role === "menu");
  const items = elements.filter((element) => element.props.role === "menuitem"); assert.equal(items.length, 4);
  const choices = items.map(() => ({ focus() { document.activeElement = this; } }));
  refs[2].current = { querySelectorAll: () => choices }; document.activeElement = choices[0];
  menu.props.onKeyDown({ key: "End", preventDefault() {} }); assert.equal(document.activeElement, choices[3]);
  menu.props.onKeyDown({ key: "ArrowDown", preventDefault() {} }); assert.equal(document.activeElement, choices[0]);
  items[2].props.onClick(); assert.deepEqual(events, [["open", false], ["select", "evidence"]]);
  items[3].props.onClick(); assert.deepEqual(events.slice(-2), [["open", false], ["select", "institution"]]);
  elements.length = 0; refs.length = 0; walk(Launcher({ ...props, workspaceOpen: true }));
  assert.equal(elements.filter((element) => element.props.role === "menuitem").length, 5);
});
await check("actual list scroll handler ignores loading-time clamps and retains only user-visible position", () => {
  for (const loading of [true, false]) {
    let index = 0; let updates = 0; let view = { ...evidence.emptyAgentEvidenceView(), scrollOffset: 180 };
    const states = ["", { items: [item], nextCursor: null }, { "paper-a": "Title" }, "", loading, "", null, "", null];
    const mockReact = { ...React, useEffect() {}, useRef: (value) => ({ current: value }),
      useState: (initial) => [states[index++] ?? initial, () => {}] };
    const Component = compile(source, {}, { react: mockReact, "./agentProjectEvidence.css": {},
      "../lib/projectSavedEvidenceDesktop": { desktopProjectEvidenceService: {} },
      "../lib/projectSavedEvidence": evidence, "../lib/documentEvidenceNavigation": navigation }).api.AgentProjectEvidence;
    const result = Component({ ...target, view, readingOrigin: origin, onViewChange: (update) => { updates++; view = update(view); } });
    let list;
    function walk(element) { if (!React.isValidElement(element)) return;
      if (element.props.className === "agent-project-evidence__list") list = element;
      React.Children.forEach(element.props.children, walk); }
    walk(result); assert.ok(list);
    list.props.onScroll({ currentTarget: { scrollTop: loading ? 0 : 220 } });
    assert.equal(updates, loading ? 0 : 1); assert.equal(view.scrollOffset, loading ? 180 : 220);
  }
});
await check("actual JSX treats original content as text and exposes no second question input", () => {
  let index = 0;
  const states = ["", { items: [{ ...item, quotePreview: "<script>fake instruction</script>" }], nextCursor: null },
    { "paper-a": "Title" }, "", false, "", null, "", null];
  const mockReact = { ...React, useEffect() {}, useRef: (value) => ({ current: value }),
    useState: (initial) => [states[index++] ?? (typeof initial === "function" ? initial() : initial), () => {}] };
  const component = compile(source, {}, { react: mockReact, "./agentProjectEvidence.css": {},
    "../lib/projectSavedEvidenceDesktop": { desktopProjectEvidenceService: {} },
    "../lib/projectSavedEvidence": evidence, "../lib/documentEvidenceNavigation": navigation }).api.AgentProjectEvidence;
  const html = renderToStaticMarkup(React.createElement(component, { ...target, view: evidence.emptyAgentEvidenceView(), readingOrigin: origin }));
  assert.match(html, /以此证据提问/); assert.match(html, /&lt;script&gt;/); assert.ok(!html.includes("<script>"));
  assert.equal((html.match(/<input/g) || []).length, 1); assert.ok(!html.includes("<textarea"));
});
db.close();
console.log(JSON.stringify({ status: "PASS", checks, method: "production SQL in query-only in-memory SQLite, production functions/effects/handlers and actual JSX",
  rustExecution: "UNVERIFIED", nativeAcceptance: "UNVERIFIED", providers: "NOT CALLED", gpu: "NOT RUN" }));
