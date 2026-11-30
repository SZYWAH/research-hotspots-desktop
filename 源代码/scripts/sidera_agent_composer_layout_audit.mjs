import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BookOpen, Eye, History, Send, Square } from "lucide-react";
import postcss from "postcss";
import ts from "typescript";

const source = await readFile(new URL("../src/components/AgentDualBackgroundPage.tsx", import.meta.url), "utf8");
const css = await readFile(new URL("../src/components/AgentDualBackgroundPage.css", import.meta.url), "utf8");
const launcherSource = await readFile(new URL("../src/components/AgentResearchToolLauncher.tsx", import.meta.url), "utf8");
const file = ts.createSourceFile("AgentDualBackgroundPage.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const className = (node) => node.openingElement?.attributes.properties
  .find((attr) => ts.isJsxAttribute(attr) && attr.name.text === "className")?.initializer?.text;
let composer;
function findComposer(node) {
  if (ts.isJsxElement(node) && className(node) === "agent-dual-dialog__composer") composer = node;
  ts.forEachChild(node, findComposer);
}
findComposer(file);
assert.ok(composer, "actual composer JSX must exist");
const elements = (node) => node.children.filter((child) => ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child));
const track = elements(composer)[0];
const children = elements(track);
const tree = postcss.parse(css);
const rule = (selector) => tree.nodes.find((node) => node.type === "rule" && node.selector === selector);
const prop = (selector, name) => rule(selector)?.nodes.find((node) => node.type === "decl" && node.prop === name)?.value;
let checks = 0;
const check = (label, run) => { run(); checks += 1; if (!process.argv.includes("--review-html")) console.log(`PASS ${label}`); };

check("fixed actions, flexible textarea and trailing send are the three track children", () => {
  assert.equal(className(track), "agent-dual-dialog__composer-track");
  assert.equal(children.length, 3);
  assert.equal(className(children[0]), "agent-dual-dialog__composer-actions");
  assert.equal(children[1].tagName.getText(file), "textarea");
  assert.equal(children[2].openingElement.tagName.getText(file), "button");
  const actions = children[0].getText(file);
  for (const name of ["AgentResearchToolLauncher", "agent-dual-dialog__history-toggle", "agent-dual-dialog__restore"]) assert.ok(actions.includes(name));
  assert.ok(launcherSource.includes('className="agent-tool-launcher"'));
});
check("all dialog modes use one non-wrapping flex track and a shrinkable input", () => {
  assert.equal(prop(".agent-dual-dialog__composer-track", "display"), "flex");
  assert.equal(prop(".agent-dual-dialog__composer-track", "flex-wrap"), "nowrap");
  assert.equal(prop(".agent-dual-dialog__composer-track textarea", "flex"), "1 1 0");
  assert.equal(prop(".agent-dual-dialog__composer-track textarea", "min-width"), "0");
  assert.equal(prop(".agent-dual-dialog__composer-actions:empty", "display"), "none");
  tree.walkRules((node) => {
    if (node.selector.includes("composer-track")) assert.ok(!node.nodes.some((child) => child.prop === "grid-template-columns"));
  });
});
check("nested launcher and collapsed controls share fixed button dimensions, not menu styling", () => {
  const buttons = tree.nodes.find((node) => node.type === "rule" && node.selector.includes("composer-track > button,") && !node.selector.includes(":hover") && !node.selector.includes(":disabled"));
  assert.ok(buttons.selector.includes("composer-actions > .agent-tool-launcher > button"));
  assert.ok(!buttons.selector.includes("__menu"));
  for (const name of ["width", "height"]) assert.equal(buttons.nodes.find((node) => node.prop === name)?.value, "30px");
  assert.equal(prop(".agent-dual-dialog--collapsed .agent-dual-dialog__composer", "overflow"), "visible");
});
check("input, submit, stop, history and restore behavior stay wired", () => {
  const fragment = composer.getText(file);
  for (const behavior of ["onKeyDown={handleInputKeyDown}", "resizeComposerTextarea(event.currentTarget)", "onStopGeneration : submitPrompt", "requestHistoryOpen(!historyOpen)", "requestDialogCollapsed(false)"]) assert.ok(fragment.includes(behavior));
});

// Render the actual production JSX in isolation, without mounting WebGL, Tauri or providers.
const compiled = ts.transpileModule(`function Composer(props) {
  const { onOpenTool, toolMenuOpen, toolWorkspaceOpen, dialogCollapsed, dialogExploreVisible, historyOpen, draft, conversationGenerating, conversationLoading = false } = props;
  const composerTextareaRef = null;
  const noop = () => {};
  const setToolMenuOpen = noop, setToolView = noop, showToolConversation = noop, onCloseTools = noop;
  const requestHistoryOpen = noop, requestDialogCollapsed = noop, setDraft = noop, resizeComposerTextarea = noop;
  const handleInputKeyDown = noop, onStopGeneration = noop, submitPrompt = noop;
  return (${composer.getText(file)});
}
exports.Composer = Composer;`, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }).outputText;
const launcherModule = { exports: {} };
vm.runInNewContext(ts.transpileModule(launcherSource, { compilerOptions: {
  jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText, { exports: launcherModule.exports, module: launcherModule, require: createRequire(import.meta.url) });
const sandbox = { React, BookOpen, Eye, History, Send, Square, AgentResearchToolLauncher: launcherModule.exports.AgentResearchToolLauncher, exports: {} };
vm.runInNewContext(compiled, sandbox);
const cases = [
  { id: "expanded-tools", label: "展开 · 研究工具", width: 760 },
  { id: "collapsed-tools", label: "收起 · 研究工具 / 历史 / 展开", width: 440, dialogCollapsed: true },
  { id: "narrow-tools", label: "窄栏 · 收起", width: 320, dialogCollapsed: true },
  { id: "expanded-no-tools", label: "展开 · 无研究工具", width: 560, noTools: true },
  { id: "collapsed-no-tools", label: "收起 · 无研究工具", width: 440, dialogCollapsed: true, noTools: true },
  { id: "collapsed-menu", label: "收起 · 工具菜单展开", width: 440, dialogCollapsed: true, toolMenuOpen: true, toolWorkspaceOpen: true },
  { id: "expanded-multiline", label: "展开 · 多行输入", width: 560, draft: "第一行研究问题\n第二行补充\n第三行补充", textareaHeight: 60 },
  { id: "collapsed-max-height", label: "收起 · 多行到高度上限", width: 440, dialogCollapsed: true, draft: "研究问题\n".repeat(12), textareaHeight: 88 },
  { id: "generating", label: "生成中 · 停止按钮", width: 560, conversationGenerating: true, draft: "研究问题" },
  { id: "loading-session", label: "会话切换 · 暂不可发送", width: 400, conversationLoading: true, draft: "未发送问题" },
];
const rendered = cases.map((item) => ({ ...item, markup: renderToStaticMarkup(React.createElement(sandbox.exports.Composer, {
  draft: "", dialogExploreVisible: false, historyOpen: false, onOpenTool: item.noTools ? undefined : () => {}, ...item,
})) }));
check("actual JSX renders tools/no-tools, compact, menu, multiline and stop variants", () => {
  for (const item of rendered) {
    assert.equal((item.markup.match(/<textarea/g) ?? []).length, 1);
    assert.ok(item.markup.includes('aria-label="输入研究问题"'));
    assert.equal(item.markup.includes('title="研究工具"'), !item.noTools);
    assert.equal(item.markup.includes('title="展开对话"'), Boolean(item.dialogCollapsed));
    assert.equal(item.markup.includes('title="停止生成"'), Boolean(item.conversationGenerating));
    if (item.conversationLoading) assert.match(item.markup, /title="提交" disabled=""/);
  }
});

if (process.argv.includes("--review-html")) {
  const panels = rendered.map((item) => `<section class="review-case" data-case="${item.id}" data-multiline="${item.textareaHeight ?? 20}" style="width:${item.width}px"><h2>${item.label}</h2><div class="agent-dual-page"><main class="agent-dual-dialog${item.dialogCollapsed ? " agent-dual-dialog--collapsed" : ""}">${item.markup}</main></div></section>`).join("\n");
  console.log(`<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Agent 输入栏局部布局回归</title>
<link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="/src/components/AgentDualBackgroundPage.css"><link rel="stylesheet" href="/src/components/agentResearchWorkspace.css">
<style>body{margin:0;padding:24px;overflow:auto;background:#090e15;color:#dae4f0;font:14px system-ui,sans-serif}h1{font-size:20px}h2{font-size:13px;margin:0 0 12px;color:#96aac2}.review-grid{display:flex;gap:32px;align-items:flex-start;flex-wrap:wrap}.review-case{max-width:100%}.review-case .agent-dual-page{position:relative;min-height:0;height:auto;overflow:visible;background:transparent}.review-case .agent-dual-dialog{position:relative;inset:auto;width:100%;max-width:none;transform:none;min-height:0}.review-case[data-case=collapsed-menu]{padding-top:130px}#report{white-space:pre-wrap;margin:24px 0;font:12px monospace}</style>
<h1>局部输入栏回归 · 无星空、无模型调用</h1><p>使用生产 JSX 与 CSS；只验证输入栏几何、按钮对齐及菜单裁切，不代表桌面玻璃视觉验收。</p><div class="review-grid">${panels}</div><pre id="report">等待布局测量…</pre>
<script>
const results = [];
const expect = (condition, label) => { results.push({ status: condition ? 'PASS' : 'FAIL', label }); };
const box = (element) => element.getBoundingClientRect();
const centerY = (element) => { const r = box(element); return r.y + r.height / 2; };
function measure() {
  results.length = 0;
  for (const panel of document.querySelectorAll('.review-case')) {
    const id = panel.dataset.case;
    const track = panel.querySelector('.agent-dual-dialog__composer-track');
    const textarea = track.querySelector('textarea');
    textarea.style.height = panel.dataset.multiline + 'px';
    textarea.style.overflowY = Number(panel.dataset.multiline) >= 88 ? 'auto' : 'hidden';
    const actions = track.querySelector('.agent-dual-dialog__composer-actions');
    const send = track.querySelector(':scope > button');
    const controls = [...actions.querySelectorAll(':scope > button, :scope > .agent-tool-launcher > button'), send];
    expect(box(textarea).width >= 140, id + ': input keeps useful flexible width (' + box(textarea).width.toFixed(1) + 'px)');
    expect(box(send).left >= box(textarea).right, id + ': send stays on right');
    expect(controls.every(button => Math.abs(centerY(button) - centerY(textarea)) < 1), id + ': controls remain on same row');
    expect(controls.every(button => Math.abs(box(button).width - 30) < 0.1 && Math.abs(box(button).height - 30) < 0.1), id + ': all controls are 30px');
    const expectedHeight = Math.max(42, Number(panel.dataset.multiline) + 12);
    expect(Math.abs(box(track).height - expectedHeight) < 0.1, id + ': height is ' + expectedHeight + 'px');
    if (!actions.children.length) expect(box(actions).width === 0, id + ': no empty action space');
    const menu = panel.querySelector('.agent-tool-launcher__menu');
    if (menu) {
      const first = menu.querySelector('button');
      const r = box(first);
      expect(first.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)), id + ': upward menu is not clipped');
      expect(box(first).width > 30, id + ': menu choices do not inherit icon width');
    }
  }
  document.querySelector('#report').textContent = JSON.stringify({ status: results.some(item => item.status === 'FAIL') ? 'FAIL' : 'PASS', viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio }, checks: results.length, results }, null, 2);
}
window.addEventListener('load', measure);
window.addEventListener('resize', measure);
</script></html>`);
} else {
  console.log(JSON.stringify({ status: "PASS", checks, renderedCases: rendered.length, scope: "agent-composer-layout-only", browserGeometry: "UNVERIFIED", nativeAcceptance: "UNVERIFIED", providerCalls: 0 }, null, 2));
}
