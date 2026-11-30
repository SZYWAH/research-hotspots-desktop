import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import ts from "typescript";
import { compile, read, hooks, deferred, plain } from "./sidera_frontend_continuity_fixture.mjs";

const { AgentWorkspaceMemory, validateRememberedResearchScope } = compile(await read("src/lib/agentWorkspaceMemory.ts")).api;
const { agentResearchWorkspaceKey } = compile(await read("src/lib/agentResearchWorkspace.ts")).api;
const draftSource = await read("src/components/useConversationDraft.ts");
const results = [];
async function check(name, work) {
  try { await work(); results.push({ name, passed: true }); }
  catch (error) { results.push({ name, passed: false, detail: String(error.stack || error) }); }
}
const wa = agentResearchWorkspaceKey("D:/acceptance/library-a", "project-a");
const wb = agentResearchWorkspaceKey("D:/acceptance/library-b", "project-a");
const wp = agentResearchWorkspaceKey("D:/acceptance/library-a", "project-b");
const institution = { workspaceKey: wa, kind: "institution", institutionContext: { institutionId: "whu" }, label: "source only" };
const paper = { workspaceKey: wa, kind: "paper", paperId: "exact-paper", label: "one paper" };
const document = { workspaceKey: wa, kind: "document", label: "page 2", documentSha256: "exact-file",
  readingContext: { kind: "current-page", paperId: "exact-paper", documentVersionId: "exact-version", pageIndex: 1 } };
const manifest = { projectId: "project-a", paperId: "exact-paper", documentVersionId: "exact-version", pageCount: 10,
  versions: [{ id: "exact-version", sha256: "exact-file" }] };
const source = { paperExists: async id => id === "exact-paper", hotspotExists: async (snapshot, id) => snapshot === "snapshot" && id === "hotspot",
  manifest: async () => structuredClone(manifest), pageText: async () => { throw new Error("No automatic extraction allowed"); } };
const validate = (context, overrides = {}, capture = false) => validateRememberedResearchScope(context, wa, "project-a", { ...source, ...overrides }, capture);
function mountedDraft(memory, workspace, conversation) {
  const h = hooks(); h.react.useCallback = (work, deps) => h.react.useMemo(() => work, deps);
  const { useConversationDraft } = compile(draftSource, {}, { react: h.react }).api;
  return { h, render: () => h.render(() => useConversationDraft(workspace, conversation, memory)) };
}

await check("normalized Windows library identities share a key, different library/project do not", () => {
  assert.equal(agentResearchWorkspaceKey(" d:\\acceptance\\library-a\\ ", "project-a"), wa);
  assert.notEqual(wa, wb); assert.notEqual(wa, wp);
});
await check("actual draft hook survives workspace component destruction without a transient foreign draft", () => {
  const memory = new AgentWorkspaceMemory();
  let view = mountedDraft(memory, wa, "A"); view.render()[1]("  A\n精确草稿  "); view.h.unmount();
  view = mountedDraft(memory, wb, "A"); assert.equal(view.render()[0], ""); view.render()[1]("library B"); view.h.unmount();
  view = mountedDraft(memory, wp, "A"); assert.equal(view.render()[0], ""); view.render()[1]("project B"); view.h.unmount();
  view = mountedDraft(memory, wa, "B"); assert.equal(view.render()[0], ""); view.render()[1]("conversation B"); view.h.unmount();
  view = mountedDraft(memory, wa, "A"); assert.equal(view.render()[0], "  A\n精确草稿  ");
});
await check("new App lifetime has no cross-restart draft/scope/approval/task state", () => {
  const first = new AgentWorkspaceMemory(); first.writeDraft(wa, "A", "draft"); first.rememberScope(wa, "A", institution);
  const fresh = new AgentWorkspaceMemory(); assert.equal(fresh.draft(wa, "A"), ""); assert.equal(fresh.scope(wa, "A"), null);
  assert.equal(fresh.blockReason(wa, "A"), ""); assert.equal(fresh.approval, undefined); assert.equal(fresh.workers, undefined);
});
await check("restoring institutional scope restores source selection only", async () => {
  const memory = new AgentWorkspaceMemory(); memory.rememberScope(wa, "A", institution);
  assert.equal((await memory.restoreScope(wa, "A", context => validate(context))).status, "ready");
  assert.deepEqual(plain(memory.scope(wa, "A")), institution);
});
await check("paper scope validates the exact paper, not a different candidate", async () => {
  assert.equal((await validate(paper)).paperId, "exact-paper");
  await assert.rejects(validate(paper, { paperExists: async () => false }), /PAPER_UNAVAILABLE/);
});
await check("foreign project/library scope is rejected before a source lookup", async () => {
  let lookups = 0;
  await assert.rejects(validate({ ...paper, workspaceKey: wb }, { paperExists: async () => { lookups++; return true; } }), /WORKSPACE_MISMATCH/);
  assert.equal(lookups, 0);
});
await check("hotspot restoration checks both snapshot and membership", async () => {
  const scope = { workspaceKey: wa, kind: "hotspot", label: "hotspot", snapshotId: "snapshot", hotspotId: "hotspot" };
  assert.equal((await validate(scope)).hotspotId, "hotspot");
  await assert.rejects(validate({ ...scope, snapshotId: "stale" }), /SNAPSHOT_STALE/);
  await assert.rejects(validate({ ...scope, hotspotId: "foreign" }), /SNAPSHOT_STALE/);
});
await check("exact document version/fingerprint/page is reused without text extraction", async () => {
  assert.equal((await validate(document)).documentSha256, "exact-file");
});
for (const [name, changed] of [
  ["paper", { paperId: "other" }], ["project", { projectId: "project-b" }],
  ["version", { documentVersionId: "other" }], ["file", { versions: [{ id: "exact-version", sha256: "changed-file" }] }],
  ["missing version", { versions: [] }], ["page", { pageCount: 1 }],
]) await check(`document restoration fails closed for changed ${name}`, async () => {
  await assert.rejects(validate(document, { manifest: async () => ({ ...manifest, ...changed }) }), /VERSION_IDENTITY_MISMATCH/);
});
await check("first scope choice may capture identity; restoration cannot silently adopt a new file", async () => {
  const scope = structuredClone(document); delete scope.documentSha256;
  await assert.rejects(validate(scope), /VERSION_IDENTITY_MISMATCH/);
  assert.equal((await validate(scope, {}, true)).documentSha256, "exact-file");
});
await check("selected range stores no original text and rehydrates only verified UTF16 offsets/hash", async () => {
  const text = "prefix Exact selected text suffix"; const quote = "Exact selected text";
  const selected = { ...document, readingContext: { ...document.readingContext, kind: "selected-anchor", anchor: {
    id: "anchor", documentVersionId: "exact-version", documentSha256: "exact-file", pageIndex: 1, sourceKind: "native",
    pageLabel: "2", startOffsetUtf16: 7, endOffsetUtf16: 26, quote, prefix: "prefix ", suffix: " suffix", rects: [],
    quoteSha256: createHash("sha256").update(quote).digest("hex"),
  } } };
  const memory = new AgentWorkspaceMemory(); memory.rememberScope(wa, "A", selected);
  assert.equal(memory.scope(wa, "A").readingContext.anchor.quote, "");
  assert.equal(memory.scope(wa, "A").readingContext.anchor.prefix, "");
  const pageText = async () => ({ text, documentVersionId: "exact-version", documentSha256: "exact-file", pageIndex: 1, sourceKind: "native" });
  const restored = await memory.restoreScope(wa, "A", context => validate(context, { pageText }));
  assert.equal(restored.status, "ready"); assert.equal(restored.context.readingContext.anchor.quote, quote);
  assert.equal(memory.scope(wa, "A").readingContext.anchor.quote, "", "Do not retain a page-text cache in workspace memory");
  await assert.rejects(validate(memory.scope(wa, "A"), { pageText: async () => ({ ...await pageText(), text: "changed" }) }), /ANCHOR_STALE/);
});
await check("invalid scope clears only scope, preserves draft, and blocks implicit unscoped submission", async () => {
  const memory = new AgentWorkspaceMemory(); memory.writeDraft(wa, "A", "keep my question"); memory.rememberScope(wa, "A", document);
  assert.equal((await memory.restoreScope(wa, "A", () => Promise.reject(new Error("missing")))).status, "invalid");
  assert.equal(memory.scope(wa, "A"), null); assert.equal(memory.draft(wa, "A"), "keep my question");
  assert.match(memory.blockReason(wa, "A"), /重新选择/);
  memory.rememberScope(wa, "A", null); assert.equal(memory.blockReason(wa, "A"), "");
  assert.equal(memory.draft(wa, "A"), "keep my question");
});
await check("late validation cannot overwrite a newer scope selection", async () => {
  const memory = new AgentWorkspaceMemory(); memory.rememberScope(wa, "A", document); const gate = deferred();
  const pending = memory.restoreScope(wa, "A", () => gate.promise);
  assert.match(memory.blockReason(wa, "A"), /正在核验/);
  memory.rememberScope(wa, "A", institution); gate.resolve(document);
  assert.equal((await pending).status, "superseded"); assert.equal(memory.scope(wa, "A").kind, "institution");
});
await check("workspace exit fences a late validator and does not restore busy or old scope", async () => {
  const memory = new AgentWorkspaceMemory(); memory.rememberScope(wa, "A", paper); const gate = deferred();
  const pending = memory.restoreScope(wa, "A", () => gate.promise); memory.invalidateRestores();
  gate.reject(new Error("late")); assert.equal((await pending).status, "superseded");
  assert.equal(memory.blockReason(wa, "A"), ""); assert.equal(memory.scope(wa, "A").paperId, "exact-paper");
});
await check("overlapping return validations accept only the latest result", async () => {
  const memory = new AgentWorkspaceMemory(); memory.rememberScope(wa, "A", paper); const gate = deferred();
  const old = memory.restoreScope(wa, "A", () => gate.promise);
  assert.equal((await memory.restoreScope(wa, "A", context => validate(context))).status, "ready");
  gate.reject(new Error("old failure")); assert.equal((await old).status, "superseded"); assert.equal(memory.blockReason(wa, "A"), "");
});

const storeSource = await read("src/data/researchStore.ts");
const storeTree = ts.createSourceFile("researchStore.ts", storeSource, ts.ScriptTarget.Latest, true);
const initialize = storeTree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "initializeDevAcceptanceProjects");
assert.ok(initialize, "Test the production IndexedDB initializer, not a copied model");
function projectFixture(projects = []) {
  const tables = { projects: new Map(projects.map(project => [project.id, project])), meta: new Map(), settings: new Map() };
  const store = name => ({ get: async id => tables[name].get(id), put: async value => tables[name].set(value.id, structuredClone(value)) });
  const db = { getAll: async name => [...tables[name].values()], transaction: () => ({ objectStore: store, done: Promise.resolve() }) };
  const { api } = compile(initialize.getText(storeTree), {
    getDb: async () => db, PROJECT_STORE: "projects", META_STORE: "meta", SETTINGS_STORE: "settings",
    nowIso: () => "fixture-time", defaultSettings: id => ({ id: `settings:${id}`, projectId: id, useEnvKey: true, manualApiKey: "" }),
  });
  return { tables, initialize: api.initializeDevAcceptanceProjects };
}
const info = { root: "D:/marked-root", projectIds: ["acceptance-project-a", "acceptance-project-b"],
  libraries: ["D:/marked-root/library-a", "D:/marked-root/library-b"] };
await check("production acceptance profile initializer creates only two projects/default A and no model key", async () => {
  const fixture = projectFixture(); await fixture.initialize(info);
  assert.equal(fixture.tables.projects.size, 2); assert.equal(fixture.tables.settings.size, 2);
  assert.equal(fixture.tables.meta.get("main").activeProjectId, "acceptance-project-a");
  for (const settings of fixture.tables.settings.values()) {
    assert.equal(settings.databaseDir, info.libraries[0]); assert.equal(settings.useEnvKey, false);
    assert.equal(settings.manualApiKey, ""); assert.equal(settings.librarySetupCompleted, true);
  }
});
await check("acceptance reentry preserves manually configured settings without seeding or copying another profile", async () => {
  const fixture = projectFixture(); await fixture.initialize(info);
  fixture.tables.settings.get("settings:acceptance-project-a").model = "human-selected-fixture-model";
  await fixture.initialize(info);
  assert.equal(fixture.tables.settings.get("settings:acceptance-project-a").model, "human-selected-fixture-model");
  assert.equal(fixture.tables.projects.size, 2);
});
await check("acceptance initializer rejects a personal/nonempty project profile before any mutation", async () => {
  const fixture = projectFixture([{ id: "personal-project", name: "untouched" }]);
  await assert.rejects(fixture.initialize(info), /PROFILE_NOT_EMPTY/);
  assert.equal(fixture.tables.projects.size, 1); assert.equal(fixture.tables.settings.size, 0); assert.equal(fixture.tables.meta.size, 0);
});

console.log(JSON.stringify({ audit: "sidera-workspace-memory", status: results.every(row => row.passed) ? "PASS" : "FAIL",
  checks: results.length, results, boundaries: { nativeSwitching: "UNVERIFIED", modelCalls: 0, networkCalls: 0, persistentWrites: 0 } }, null, 2));
if (results.some(row => !row.passed)) process.exitCode = 1;
