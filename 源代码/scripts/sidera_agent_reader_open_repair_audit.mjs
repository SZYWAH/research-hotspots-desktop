import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const source = read("src/components/AgentDualBackgroundPage.tsx");
const ast = ts.createSourceFile("AgentDualBackgroundPage.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let refInitializer, effect, maskExpression, mountCallback;
const visit = (node) => {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "previousShellPresentationRef") {
    refInitializer = node.initializer.arguments[0].getText(ast);
  }
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "mountBackground") {
    mountCallback = node.initializer.arguments[0].getText(ast);
  }
  if (ts.isCallExpression(node) && node.expression.getText(ast) === "useEffect"
      && node.arguments[0]?.body?.getText(ast).includes("previousShellPresentationRef.current")) {
    effect = node.arguments[0].getText(ast);
  }
  if (ts.isJsxAttribute(node) && node.name.getText(ast) === "className"
      && node.initializer?.expression?.getText(ast).includes("agent-dual-page__switch-mask")) {
    maskExpression = node.initializer.expression.getText(ast);
  }
  ts.forEachChild(node, visit);
};
visit(ast);
assert.ok(refInitializer && effect && maskExpression && mountCallback, "test must execute actual effects, renderer lifecycle and mask binding");
const javascript = (code) => ts.transpileModule(code, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
const effectCode = javascript(`(${effect})();`);

function createHarness(presentation = "suspended", tools = false, initialMask = true) {
  const calls = [], state = { mask: initialMask, switching: true, mountedMode: "theory", mountedStyle: null };
  const context = {
    backgroundPresentation: presentation, backgroundSuspended: tools,
    shellPresentation: tools ? "agent" : presentation, forceStaticBackground: false,
    mountedMode: state.mountedMode, mountedImmersiveStyle: state.mountedStyle,
    preferredMode: "theory", immersiveStyleRef: { current: "random-field" },
    switchTokenRef: { current: 12 }, revealTimerRef: { current: 47 },
    setMoreOpen: (value) => calls.push(["more", value]),
    setSwitching: (value) => { state.switching = value; calls.push(["switching", value]); },
    setMaskVisible: (value) => { state.mask = value; calls.push(["mask", value]); },
    setMountedMode: (value) => { state.mountedMode = value; context.mountedMode = value; calls.push(["mode", value]); },
    setMountedImmersiveStyle: (value) => { state.mountedStyle = value; context.mountedImmersiveStyle = value; calls.push(["style", value]); },
    mountBackground: (...args) => { calls.push(["mount", ...args]); return Promise.resolve(); },
    window: { clearTimeout: (value) => calls.push(["clear-timer", value]) },
  };
  context.previousShellPresentationRef = { current: runInNewContext(`(${refInitializer})`, context) };
  return {
    state, calls, context,
    update(presentation, tools, shell = tools ? "agent" : presentation) {
      Object.assign(context, { backgroundPresentation: presentation, backgroundSuspended: tools, shellPresentation: shell });
      runInNewContext(effectCode, context);
    },
    visible() {
      return runInNewContext(maskExpression, { maskVisible: state.mask, backgroundSuspended: context.backgroundSuspended })
        .split(/\s+/).includes("is-visible");
    },
  };
}
const checks = [];
const check = (name, fn) => { fn(); checks.push(name); };

check("institution-to-reader-same-effective-suspension-releases-black-cover", () => {
  const h = createHarness();
  h.update("suspended", true);
  assert.equal(h.state.mask, false); assert.equal(h.visible(), false);
  assert.equal(h.state.switching, false); assert.equal(h.state.mountedMode, null);
  assert.equal(h.state.mountedStyle, null); assert.equal(h.context.switchTokenRef.current, 13);
  assert.deepEqual(h.calls.filter(([name]) => name === "clear-timer"), [["clear-timer", 47]]);
  assert.equal(h.calls.some(([name]) => name === "mount"), false);
});
check("tool-first-mount-and-stale-visible-state-never-cover-tool-or-error", () => {
  const h = createHarness("suspended", true);
  assert.equal(h.visible(), false);
  h.update("suspended", true);
  assert.equal(h.calls.length, 0);
  h.state.mask = true; assert.equal(h.visible(), false);
});
check("repeated-tool-render-does-not-remount-or-renew-cancellation", () => {
  const h = createHarness(); h.update("suspended", true);
  const count = h.calls.length, token = h.context.switchTokenRef.current;
  h.update("suspended", true);
  assert.equal(h.calls.length, count); assert.equal(h.context.switchTokenRef.current, token);
});
check("reader-to-institution-restores-cover-without-new-renderer", () => {
  const h = createHarness("suspended", true, false);
  h.update("suspended", false);
  assert.equal(h.state.mask, true); assert.equal(h.visible(), true);
  assert.equal(h.calls.some(([name]) => name === "mount"), false);
});
check("workbench-to-reader-disposes-background-before-tool", () => {
  const h = createHarness("workbench", false, false);
  h.update("suspended", true);
  assert.equal(h.state.mountedMode, null); assert.equal(h.visible(), false);
  assert.equal(h.context.switchTokenRef.current, 13);
});
check("leaving-tool-mounts-only-one-current-preferred-background", () => {
  const h = createHarness(); h.update("suspended", true); h.update("agent", false);
  assert.deepEqual(h.calls.filter(([name]) => name === "mount"), [["mount", "theory", true, "random-field"]]);
  h.update("agent", false);
  assert.equal(h.calls.filter(([name]) => name === "mount").length, 1);
});
check("matching-mounted-renderer-resumes-without-replacement", () => {
  const h = createHarness(); h.update("agent", false);
  assert.equal(h.state.mask, false); assert.equal(h.state.switching, false);
  assert.equal(h.calls.some(([name]) => name === "mount"), false);
});
check("workbench-resume-keeps-workbench-style", () => {
  const h = createHarness(); h.update("suspended", true); h.update("workbench", false);
  assert.deepEqual(h.calls.filter(([name]) => name === "mount"), [["mount", "immersive", true, "star-river"]]);
});
check("static-background-path-does-not-start-heavy-renderer", () => {
  const h = createHarness(); h.context.forceStaticBackground = true;
  h.update("suspended", true); assert.equal(h.visible(), false); assert.equal(h.calls.length, 0);
});
check("native-command-uses-tested-core-lookup-without-rewriting-request-id", () => {
  const rust = read("src-tauri/src/lib.rs");
  const start = rust.indexOf("fn get_papers_by_ids("), end = rust.indexOf("\n#[tauri::command]", start);
  const command = rust.slice(start, end);
  assert.match(command, /paper_lookup::get_project_papers_by_ids\(\s*&conn, &project_id, &ids, row_to_paper,/);
  assert.doesNotMatch(command, /scoped_id\(/);
  assert.match(read("src-tauri/core/src/lib.rs"), /pub mod paper_lookup;/);
});

// Run the actual async production mount, not a parallel imitation of its token
// checks. A late payload must not recreate a background behind an open reader.
{
  const h = createHarness("agent", false, false);
  let finishPayload;
  const payload = new Promise((resolve) => { finishPayload = resolve; });
  Object.assign(h.context, {
    delay: () => Promise.resolve(), ensurePayload: () => payload,
    setBackgroundFailure: () => {}, setDynamicFallbackNotice: () => {},
    mountedFlowCheckpointRef: { current: null }, flowCheckpointRefs: { current: { "random-field": null } },
  });
  h.context.mountBackground = runInNewContext(javascript(`(${mountCallback})`), h.context);
  const pending = h.context.mountBackground("immersive", true, "random-field");
  await Promise.resolve(); await Promise.resolve();
  assert.equal(h.state.mask, true);
  h.update("suspended", true);
  finishPayload(); await pending;
  assert.equal(h.state.mountedMode, null); assert.equal(h.state.mountedStyle, null);
  assert.equal(h.state.mask, false); assert.equal(h.visible(), false);
  checks.push("late-production-payload-cannot-remount-background-or-cover-reader");
}

console.log(JSON.stringify({ status: "PASS", checks, groups: checks.length,
  method: "production-effect-and-JSX-binding-execution-with-controlled-state-plus-native-wiring",
  rustBehavior: "SEPARATE CORE TEST REQUIRED", nativePDF: "UNVERIFIED", realProvider: "NOT RUN" }, null, 2));
