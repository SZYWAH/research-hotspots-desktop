import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import ts from "typescript";
import { conversationFixture } from "./sidera_frontend_continuity_fixture.mjs";

// Run the actual shipped hooks and header JSX with controlled layout/RAF.
// No browser, WebGL, database, provider, native build or model is started.
const source = await readFile(new URL("../src/components/AgentDualBackgroundPage.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("AgentDualBackgroundPage.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function find(predicate) {
  let found;
  const visit = (node) => { if (!found && predicate(node)) found = node; ts.forEachChild(node, visit); };
  visit(ast);
  assert.ok(found, "production hook/JSX must exist");
  return found;
}
const header = find((node) => ts.isJsxElement(node) && node.openingElement.tagName.getText(ast) === "header"
  && node.openingElement.getText(ast).includes('className="agent-dual-dialog__header"')).getText(ast);
function callback(name) {
  const declaration = find((node) => ts.isVariableDeclaration(node) && node.name.getText(ast) === name);
  assert.ok(ts.isCallExpression(declaration.initializer));
  assert.equal(declaration.initializer.expression.getText(ast), "useCallback");
  return declaration.initializer.arguments[0].getText(ast);
}
const applyExploreAmount = callback("applyTheoryDialogExploreAmount");
const beginExploreExit = callback("beginTheoryExploreExit");
const returnProgress = callback("handleTheoryReturnProgress");
const require = createRequire(import.meta.url);
async function harness() {
  const h = await conversationFixture(source);
  h.node.scrollHeight = 1600; h.node.clientHeight = 300;
  return h;
}
function geometryHarness(collapsed) {
  const styles = new Map();
  const page = { style: { setProperty(name, value) { styles.set(name, value); } }, dataset: {} };
  const state = {
    module: { exports: {} }, pageRef: { current: page }, dialogCollapsed: collapsed,
    exploreTheory: true, theoryReturnActive: false, theoryReturnPhase: "idle",
    setExploreTheory(value) { state.exploreTheory = value; },
    setTheoryReturnActive(value) { state.theoryReturnActive = value; },
    setTheoryReturnPhase(value) { state.theoryReturnPhase = value; },
  };
  vm.runInContext(ts.transpileModule(`
    const applyTheoryDialogExploreAmount = ${applyExploreAmount};
    module.exports = { apply: applyTheoryDialogExploreAmount, begin: ${beginExploreExit}, progress: ${returnProgress} };
  `, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText,
  vm.createContext(state));
  return { state, page, styles, ...state.module.exports };
}
function assertDialogGeometry(h, amount) {
  assert.deepEqual(Object.fromEntries(h.styles), {
    "--agent-return-dialog-top": `calc(${50 + amount * 50}% - ${amount * 21}px)`,
    "--agent-return-dialog-translate-y": `${-50 - amount * 50}%`,
    "--agent-return-dialog-width": `${500 - amount * 60}px`,
    "--agent-return-dialog-min-height": `${182 * (1 - amount)}px`,
    "--agent-return-dialog-padding": `${18 * (1 - amount)}px`,
    "--agent-return-dialog-radius": `${26 - amount * 11}px`,
  });
  assert.equal(h.page.dataset.theoryReturnDialogExploreAmount, amount.toFixed(6));
}
let checks = 0;
async function check(name, run) { await run(); checks++; console.log(`PASS ${name}`); }

await check("unchanged messages return to latest after exploration remount exactly once", async () => {
  const h = await harness(); h.enter(); h.exit(); h.flush();
  assert.equal(h.node.scrollTop, 1300); assert.equal(h.node.writes, 1);
  h.render(); h.flush(); assert.equal(h.node.writes, 1); h.unmount();
});
await check("return animation retains viewport intent until its final visible frame", async () => {
  const h = await harness(); h.enter();
  h.render({ exploreTheory: false, theoryReturnActive: true, historyRef: { current: h.node } });
  h.flush(); assert.equal(h.node.writes, 0);
  h.render({ theoryReturnActive: false }); h.flush(); assert.equal(h.node.scrollTop, 1300); h.unmount();
});
await check("collapsed, geometry, passive resize and loading defer without consuming", async () => {
  for (const [key, value] of [["dialogCollapsed", true], ["dialogMotionPhase", "geometry"],
    ["windowGeometryTransitionActive", true], ["passiveWindowResizeActive", true], ["conversationLoading", true]]) {
    const h = await harness(); h.enter(); h.state[key] = value; h.exit(); h.flush();
    assert.equal(h.node.writes, 0);
    h.render({ [key]: key === "dialogMotionPhase" ? "visible" : false });
    h.flush(); assert.equal(h.node.scrollTop, 1300); h.unmount();
  }
});
await check("hidden tool/fullscreen panes defer until conversation becomes visible", async () => {
  for (const flags of [{ toolWorkspaceExpanded: true }, { narrowTools: true, toolView: "tool" }]) {
    const h = await harness(); h.enter(); Object.assign(h.state, { toolWorkspaceOpen: true }, flags);
    h.exit(); h.flush(); assert.equal(h.node.writes, 0);
    h.render({ toolWorkspaceExpanded: false, toolView: "conversation" }); h.flush();
    assert.equal(h.node.scrollTop, 1300); h.unmount();
  }
});
await check("zero-height history waits for resize and reduced-motion direct return needs no animation", async () => {
  const h = await harness(); h.node.clientHeight = 0; h.enter(); h.exit(); h.flush();
  assert.equal(h.node.writes, 0);
  h.node.clientHeight = 300; h.clock.resize(); h.flush(); assert.equal(h.node.scrollTop, 1300); h.unmount();
});
await check("project/session switches discard old paragraph ownership, including A to B to A", async () => {
  for (const key of ["projectKey", "activeConversationId"]) {
    const h = await harness(); const origin = h.state[key]; h.render(); h.flush(); h.manual(300); h.enter();
    h.render({ exploreTheory: false, historyRef: { current: h.node }, [key]: "other" }); h.flush();
    assert.equal(h.node.scrollTop, 1300);
    h.render({ [key]: origin }); h.flush(); assert.equal(h.node.scrollTop, 1300); h.unmount();
  }
});
await check("cancelled RAF, replaced DOM and superseded owner cannot apply late scroll", async () => {
  for (const invalidation of ["unmount", "node", "owner"]) {
    const h = await harness(); h.enter(); h.exit(); h.flush(); h.clock.resize();
    const late = [...h.clock.pending.values()][0];
    if (invalidation === "unmount") h.unmount();
    else {
      if (invalidation === "node") h.state.historyRef.current = {};
      else h.render({ activeConversationId: "other" });
    }
    h.node.writes = 0; late(); assert.equal(h.node.writes, 0); h.unmount();
  }
});
await check("ordinary streaming keeps manual reading position; new turns still follow", async () => {
  const h = await harness(); h.render(); h.flush(); h.manual(300);
  h.render({ visibleConversationTurns: [...h.state.visibleConversationTurns] }); h.flush();
  assert.equal(h.node.scrollTop, 300);
  h.render({ visibleConversationTurns: [...h.state.visibleConversationTurns, {}] }); h.flush();
  assert.equal(h.node.scrollTop, 1300); h.unmount();
});
await check("production header hides collapse only in tool mode, retaining history and new chat", () => {
  const module = { exports: {} };
  const context = vm.createContext({ module, exports: module.exports, require, React, activeConversation: { title: "Fixture" },
    preferredMode: "theory", historyOpen: false, conversationLoading: false,
    requestHistoryOpen() {}, onNewConversation() {}, requestDialogCollapsed() {},
    History: () => null, Plus: () => null, Minimize2: () => null });
  vm.runInContext(ts.transpileModule(`module.exports = (toolWorkspaceOpen: boolean) => (${header});`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, context);
  for (const tools of [false, true]) {
    const html = renderToStaticMarkup(module.exports(tools));
    assert.equal(html.includes('title="收起对话"'), !tools);
    assert.ok(html.includes('title="打开历史"')); assert.ok(html.includes('title="新对话"'));
  }
});
await check("collapsed dialog stays a bottom input bar in every return frame and at idle", () => {
  const h = geometryHarness(true);
  h.begin(); assertDialogGeometry(h, 1);
  assert.equal(h.state.exploreTheory, false); assert.equal(h.state.theoryReturnActive, true);
  h.progress({ phase: "return-preparing", progress: 0.9 }); assertDialogGeometry(h, 1);
  assert.equal(h.page.dataset.theoryReturnCameraProgress, "0.000000");
  for (let frame = 0; frame <= 100; frame++) {
    const progress = frame / 100;
    h.progress({ phase: "returning-anchor", progress });
    assertDialogGeometry(h, 1);
    assert.equal(h.state.dialogCollapsed, true);
    assert.equal(h.page.dataset.theoryReturnCameraProgress, progress.toFixed(6));
    assert.equal(h.page.dataset.theoryReturnProgressError, "0.000000");
  }
  h.progress({ phase: "return-commit", progress: 1 }); assertDialogGeometry(h, 1);
  h.progress({ phase: "idle", progress: 0 }); assertDialogGeometry(h, 1);
  assert.equal(h.state.theoryReturnActive, false); assert.equal(h.state.dialogCollapsed, true);
});
await check("expanded dialog retains camera-synchronized return and its expanded endpoint", () => {
  const h = geometryHarness(false);
  h.begin(); assertDialogGeometry(h, 1);
  h.progress({ phase: "return-preparing", progress: 0.9 }); assertDialogGeometry(h, 1);
  for (let frame = 0; frame <= 100; frame++) {
    const progress = frame / 100;
    h.progress({ phase: "returning-anchor", progress });
    assertDialogGeometry(h, 1 - progress);
    assert.equal(h.page.dataset.theoryReturnProgressError, "0.000000");
  }
  h.progress({ phase: "return-commit", progress: 1 }); assertDialogGeometry(h, 0);
  h.progress({ phase: "idle", progress: 0 }); assertDialogGeometry(h, 0);
  assert.equal(h.state.theoryReturnActive, false); assert.equal(h.state.dialogCollapsed, false);
});
await check("re-entering exploration during return does not change the remembered dialog state", () => {
  for (const collapsed of [true, false]) {
    const h = geometryHarness(collapsed);
    for (let run = 0; run < 3; run++) {
      h.state.exploreTheory = true; h.begin();
      h.progress({ phase: "returning-anchor", progress: 0.5 });
      h.apply(1); h.state.theoryReturnActive = false; h.state.exploreTheory = true;
      h.state.theoryReturnPhase = "idle"; assertDialogGeometry(h, 1);
      h.begin(); h.progress({ phase: "return-commit", progress: 1 });
      h.progress({ phase: "idle", progress: 0 }); assertDialogGeometry(h, collapsed ? 1 : 0);
      assert.equal(h.state.dialogCollapsed, collapsed);
    }
  }
});
await check("immediate return without intermediate frames preserves both collapsed and expanded targets", () => {
  for (const collapsed of [true, false]) {
    const h = geometryHarness(collapsed);
    h.begin(); h.progress({ phase: "idle", progress: 0 });
    assertDialogGeometry(h, collapsed ? 1 : 0);
    assert.equal(h.state.theoryReturnPhase, "idle"); assert.equal(h.state.theoryReturnActive, false);
    assert.equal(h.page.dataset.theoryReturnProgressError, "0.000000");
  }
});
await check("return geometry clamps expanded inputs and missing page teardown is safe", () => {
  const h = geometryHarness(false);
  h.apply(-1); assertDialogGeometry(h, 0); h.apply(2); assertDialogGeometry(h, 1);
  h.state.dialogCollapsed = true; h.apply(-1); assertDialogGeometry(h, 1);
  h.state.pageRef.current = null;
  assert.doesNotThrow(() => h.progress({ phase: "returning-anchor", progress: 0.5 }));
  assert.doesNotThrow(() => h.progress({ phase: "idle", progress: 0 }));
  assert.equal(h.state.theoryReturnActive, false); assert.equal(h.state.dialogCollapsed, true);
});
console.log(`Agent explore history/header audit: ${checks}/${checks} PASS`);
