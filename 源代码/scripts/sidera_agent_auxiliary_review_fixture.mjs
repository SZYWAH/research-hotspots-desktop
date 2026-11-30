// Emits local preview files; the caller saves them with apply_patch.
// Uses the actual history/composer JSX, actual launcher and empty tool workspace.
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/components/AgentDualBackgroundPage.tsx", import.meta.url), "utf8");
const file = ts.createSourceFile("AgentDualBackgroundPage.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const fragments = {};
function visit(node) {
  if (ts.isJsxElement(node)) {
    const name = node.openingElement.attributes.properties.find((attr) => ts.isJsxAttribute(attr) && attr.name.text === "className")?.initializer?.text;
    if (["agent-conversation-drawer", "agent-dual-dialog__composer"].includes(name)) fragments[name] = node.getText(file);
  }
  ts.forEachChild(node, visit);
}
visit(file);
if (Object.keys(fragments).length !== 2) throw new Error("Production UI fragments not found");

const parts = `import React from "react";
import { Plus, Search, Pencil, Archive, RotateCcw, Trash2, History, Eye, Square, Send } from "lucide-react";
import { AgentResearchToolLauncher } from "/src/components/AgentResearchToolLauncher";
import { resolveSideraComposerHeight } from "/src/lib/sideraComposerLayout";
export function FixtureHistory({ count = 1 }) {
  const conversations = Array.from({ length: count }, (_, index) => ({ id: "fixture-" + index, title: index ? "研究对话 " + (index + 1) : "新对话", turnCount: index * 2, updatedAtMs: Date.UTC(2026, 9, 3, 12, 0), contextAvailable: true, status: "active" }));
  const filteredConversations = conversations, activeConversationId = "fixture-0";
  const historyOpen = true, dialogTextSuppressed = false, conversationLoading = false;
  const [historyQuery, setHistoryQuery] = React.useState("");
  const [historyTab, setHistoryTab] = React.useState("active");
  const noop = () => {};
  const onNewConversation = noop, onSelectConversation = noop, onRenameConversation = noop;
  const onArchiveConversation = noop, onRestoreConversation = noop, onDeleteConversation = noop;
  return (${fragments["agent-conversation-drawer"]});
}
export function FixtureComposer(props) {
  const { toolMenuOpen, setToolMenuOpen, toolWorkspaceOpen, onOpenTool, onCloseTools, dialogCollapsed } = props;
  const dialogExploreVisible = false, historyOpen = true, conversationGenerating = false;
  const [draft, setDraft] = React.useState("");
  const composerTextareaRef = React.useRef(null);
  const noop = () => {};
  const setToolView = noop, showToolConversation = noop, requestHistoryOpen = noop, requestDialogCollapsed = noop;
  const resizeComposerTextarea = (element) => { element.style.height = "20px"; const next = resolveSideraComposerHeight(element.value, element.scrollHeight); element.style.height = next.textareaHeightPx + "px"; element.style.overflowY = next.overflowY; };
  const handleInputKeyDown = (event) => { if (event.key === "Enter" && !event.shiftKey) event.preventDefault(); };
  const onStopGeneration = noop, submitPrompt = noop;
  return (${fragments["agent-dual-dialog__composer"]});
}`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs><linearGradient id="band" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#0c192b" stop-opacity=".32"/><stop offset=".5" stop-color="#324252" stop-opacity=".25"/><stop offset="1" stop-color="#121624" stop-opacity=".35"/></linearGradient><pattern id="stars" width="320" height="180" patternUnits="userSpaceOnUse">${Array.from({ length: 36 }, (_, i) => {
  const x = (i * 719 + i * i * 13) % 320, y = (i * 397 + i * i * 7) % 180;
  return `<circle cx="${x}" cy="${y}" r="${i % 11 === 0 ? 1.3 : 0.7}" fill="#d4e5fa" opacity="${i % 9 === 0 ? 0.65 : 0.20}"/>`;
}).join("")}</pattern></defs><path d="M-100 590 Q320 470 680 330 T1450 90" fill="none" stroke="url(#band)" stroke-width="125"/><rect width="1280" height="720" fill="url(#stars)"/></svg>`;
const background = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
const edgeStyles = ".scene[data-edge=right] .agent-dual-dialog{padding:8px;min-height:0}.scene[data-edge=right] .agent-dual-dialog__history{display:none}";
const html = `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Agent 辅助面板 · 局部静态预览</title>
<link rel="stylesheet" href="/src/index.css"><link rel="stylesheet" href="/src/components/AgentDualBackgroundPage.css"><link rel="stylesheet" href="/src/components/agentResearchWorkspace.css">
<style>body{margin:0;overflow:auto;background:#030508;color:#dce6f3;font:12px system-ui,sans-serif}.fixture-controls{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:14px 24px}.fixture-controls h1{font-size:14px;margin:0 auto 0 0}.fixture-controls button{padding:6px 10px;border:1px solid #354052;border-radius:8px;background:#0c1420;color:#dce6f3}.fixture-note{margin:0 24px 12px;color:#8494a8;font-size:11px}.scene{height:calc(100vh - 98px);min-height:620px;background:#000 url("${background}") center/cover}.scene .agent-dual-dialog__header{min-height:42px}.scene:not([data-tool-workspace=true]) .agent-dual-dialog__history{min-height:90px}.scene .agent-research-workspace .agent-research-tool__empty{max-width:520px}.fixture-history{display:contents}.fixture-long .agent-conversation-drawer{max-height:70vh}#fixture-outcome{color:#94acc8}.scene[data-edge=right] .agent-dual-dialog{left:calc(100% - 8px);top:12px;width:320px;max-width:320px;transform:translateX(-100%)}.scene[data-edge=right] .agent-tool-launcher{margin-left:auto}.scene[data-edge=right] .agent-dual-dialog__composer-actions{flex:1}.scene[data-edge=right] .agent-conversation-drawer{display:none}.scene[data-edge=right] .agent-dual-dialog__history{min-height:28px}.scene[data-compact=true] .agent-conversation-drawer{display:none}@media(max-width:720px){.scene .agent-conversation-drawer{left:12px;top:32px;transform:none;width:260px}.scene .agent-dual-dialog--history-open{left:12px;top:300px;transform:none;width:calc(100% - 24px);max-width:none}.scene[data-compact=true] .agent-dual-dialog{top:calc(100% - 21px);transform:translateY(-100%)}}</style>
<style>${edgeStyles}</style><div id="root"></div>
<script type="module">
import React from "react";
import { createRoot } from "react-dom/client";
import { FixtureHistory, FixtureComposer } from "./FixtureParts.tsx";
import { AgentResearchTools } from "/src/components/AgentResearchTools.tsx";
import { emptyAgentToolWorkspace } from "/src/lib/agentResearchWorkspace.ts";
const h = React.createElement;
function Review() {
  const [menu, setMenu] = React.useState(false), [workspace, setWorkspace] = React.useState(false);
  const [state, setState] = React.useState(emptyAgentToolWorkspace);
  const [long, setLong] = React.useState(false), [compact, setCompact] = React.useState(false), [edge, setEdge] = React.useState(false);
  const [outcome, setOutcome] = React.useState("未选择工具");
  const close = () => { setWorkspace(false); setOutcome("工具已收起"); };
  const open = (tool) => { setState(v => ({ ...v, tool })); setWorkspace(true); setOutcome(tool === "reader" ? "已打开阅读工具" : "已打开热点工具"); };
  const noop = () => {};
  return h(React.Fragment, null,
    h("header", { className:"fixture-controls" }, h("h1", null, "辅助面板 · 静态局部预览"),
      h("button", { onClick:() => { setWorkspace(false); setCompact(false); setEdge(false); setMenu(false); } }, "历史与对话"),
      h("button", { onClick:() => { setLong(v => !v); setWorkspace(false); } }, "切换长短历史"),
      h("button", { onClick:() => { setCompact(v => !v); setWorkspace(false); setEdge(false); } }, "收起样式"),
      h("button", { onClick:() => { setEdge(v => !v); setWorkspace(false); setCompact(false); setMenu(false); } }, "右上边缘测试"),
      h("output", { id:"fixture-outcome" }, outcome)),
    h("p", { className:"fixture-note" }, "固定 SVG 背景 · 生产 CSS/历史与输入 JSX/工具菜单/空工作区 · 无 WebGL、数据库与模型调用；不是原生验收。"),
    h("div", { className:"agent-dual-page scene" + (long ? " fixture-long" : ""), "data-history-open":!workspace && !compact && !edge,
      "data-tool-workspace":workspace, "data-tool-view":"tool", "data-compact":compact, "data-edge":edge ? "right" : "normal" },
      h(FixtureHistory, { count:long ? 30 : 1 }),
      h("main", { className:"agent-dual-dialog" + (!workspace ? " agent-dual-dialog--history-open" : "") + (compact ? " agent-dual-dialog--collapsed" : "") },
        !compact && h("header", { className:"agent-dual-dialog__header" }, h("span", { className:"agent-dual-dialog__signal" }), h("div", null, h("strong", null, "SIDERA"), h("small", null, "新对话 · 沉浸星海"))),
        !compact && h("div", { className:"agent-dual-dialog__history", "data-empty":true }, h("p", { className:"agent-dual-dialog__empty" }, "在本地文献空间中提出研究问题。")),
        h(FixtureComposer, { toolMenuOpen:menu, setToolMenuOpen:setMenu, toolWorkspaceOpen:workspace, onOpenTool:open, onCloseTools:close, dialogCollapsed:compact }),
        !compact && h("footer", null, h("span", null, "Pi 本地 RAG · 可审计文件与 HTTPS 工具 · 变更操作逐次审批"), h("kbd", null, "Enter"))),
      workspace && h("section", { className:"agent-research-workspace", "aria-label":"研究工具" },
        h(AgentResearchTools, { state, onChange:setState, workspaceKey:"static-fixture", databaseDir:"", projectId:"", onClose:close,
          onShowConversation:close, onOpenPipeline:noop, onOpenSemantic:noop, onOpenHotspot:noop, onOpenPaperPage:noop,
          onRefresh:async () => {}, onUseScope:noop, onNotice:noop, service:{}, pdfAdapter:{} }))));
}
createRoot(document.getElementById("root")).render(h(Review));
</script></html>`;
const fixtureScript = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
for (const [name, source, kind] of [["FixtureParts.tsx", parts, ts.ScriptKind.TSX], ["review.js", fixtureScript, ts.ScriptKind.JS]]) {
  const parsed = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, kind);
  if (parsed.parseDiagnostics.length) throw new Error(`${name}: ${ts.flattenDiagnosticMessageText(parsed.parseDiagnostics[0].messageText, " ")}`);
}
console.log(JSON.stringify({ "FixtureParts.tsx": parts, "review.html": html }));
