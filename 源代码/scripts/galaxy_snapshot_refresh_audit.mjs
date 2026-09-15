import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

// Exercise the actual App loader with deferred IPC responses, without WebGL.
const source = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("App.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let loader;
let refreshEffect;
const invalidations = [];
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === "ensureGalaxySession") loader = node;
  if (ts.isCallExpression(node) && node.expression.getText(ast) === "useEffect"
      && node.arguments[0]?.getText(ast).includes("void onEnsureApp17()")) refreshEffect = node;
  if (ts.isIfStatement(node)
      && node.expression.getText(ast) === "currentSession?.payload?.snapshotId !== snapshot.snapshotId") {
    invalidations.push(node.thenStatement.getText(ast));
  }
  ts.forEachChild(node, visit);
}
visit(ast);
assert.ok(loader && refreshEffect);
assert.equal(invalidations.length, 1);
const transpile = (text) => ts.transpileModule(text, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
const dependencies = refreshEffect.arguments[1].elements.map((node) => node.getText(ast));
assert.deepEqual(dependencies, ["active", "app17SessionKey", "v20Snapshot?.snapshotId"]);
let ensures = 0;
const effect = (active) => new Function("active", "onEnsureApp17",
  `return (${transpile(refreshEffect.arguments[0].getText(ast)).trim().replace(/;$/, "")})();`
)(active, () => { ensures++; });
effect(false);
assert.equal(ensures, 0);
effect(true);
assert.equal(ensures, 1);

const galaxySessionsRef = { current: new Map() };
const galaxyRequestsRef = { current: new Map() };
const galaxyRequestTokensRef = { current: new Map() };
const pending = [];
const settings = { databaseDir: "fixture-A" };
const project = { id: "project-default" };
const keyOf = (db, id) => `${db}/${id}`;
const key = keyOf(settings.databaseDir, project.id);
const names = ["galaxySessionsRef", "galaxyRequestsRef", "galaxyRequestTokensRef",
  "galaxySessionCacheKey", "galaxyVisualReview", "EMPTY_GALAXY_SESSION",
  "updateGalaxySession", "getV20GalaxyPayload"];
const ensure = new Function(...names, `${transpile(loader.getText(ast))}; return ensureGalaxySession;`)(
  galaxySessionsRef, galaxyRequestsRef, galaxyRequestTokensRef, keyOf, false,
  { payload: null, loading: false, error: "", notice: "", phase: "idle" },
  (scope, state) => galaxySessionsRef.current.set(scope, state),
  () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
);
const invalidate = new Function("galaxySessionsRef", "galaxyRequestsRef", "galaxyRequestTokensRef",
  "sessionKey", "refreshGalaxySessions", invalidations[0]);
const clear = () => invalidate(galaxySessionsRef, galaxyRequestsRef, galaxyRequestTokensRef, key, () => {});

// A pre-commit response must neither replace nor release a newer read.
const oldRead = ensure(settings, project);
clear();
const newRead = ensure(settings, project);
const currentPending = galaxyRequestsRef.current.get(key);
pending[0].resolve({ ready: false, message: "old missing snapshot" });
await oldRead;
assert.equal(galaxySessionsRef.current.get(key).loading, true);
assert.equal(galaxyRequestsRef.current.get(key), currentPending);
pending[1].resolve({ ready: true, snapshotId: "committed-1", hotspots: [{}] });
await newRead;
assert.equal(galaxySessionsRef.current.get(key).payload.snapshotId, "committed-1");
assert.equal(galaxyRequestsRef.current.size, 0);
await ensure(settings, project);
assert.equal(pending.length, 2, "returning to a current ready snapshot reuses its payload");

// Rebuilding in the same scope clears the payload and fetches the new snapshot.
clear();
const rebuildRead = ensure(settings, project);
const duplicateRead = ensure(settings, project);
assert.equal(pending.length, 3, "concurrent requests deduplicate");
pending[2].resolve({ ready: true, snapshotId: "committed-2", hotspots: [{}] });
await Promise.all([rebuildRead, duplicateRead]);
assert.equal(galaxySessionsRef.current.get(key).payload.snapshotId, "committed-2");

// A late failed read cannot turn a successful newer snapshot into an error.
clear();
const failedOldRead = ensure(settings, project);
clear();
const finalRead = ensure(settings, project);
pending[4].resolve({ ready: true, snapshotId: "committed-3", hotspots: [{}] });
await finalRead;
pending[3].reject(new Error("late failure"));
await failedOldRead;
assert.equal(galaxySessionsRef.current.get(key).payload.snapshotId, "committed-3");
assert.equal(galaxySessionsRef.current.get(key).error, "");

console.log(JSON.stringify({ status: "PASS", checks: [
  "hidden-view-no-fetch", "return-and-snapshot-change-dependencies",
  "old-response-fenced", "old-finally-preserves-new-request", "ready-cache-reuse",
  "same-scope-rebuild", "deduplicated-requests", "late-failure-fenced",
] }, null, 2));
