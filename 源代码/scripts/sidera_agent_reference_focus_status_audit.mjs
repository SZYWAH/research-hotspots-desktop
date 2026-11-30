import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { compile, find, read } from "./sidera_frontend_continuity_fixture.mjs";

const source = await read("src/components/AgentDualBackgroundPage.tsx");
const noticePath = "src/components/AgentReferenceFocusNotice.tsx";
const api = existsSync(new URL(`../${noticePath}`, import.meta.url)) ? compile(await read(noticePath)).api : {};
const checks = [];
const check = (name, run) => { run(); checks.push(name); };
const message = { id: "answer", status: "complete", markdown: "fixture", citationStatus: "verified",
  evidenceGateStatus: "evidence-verified", entityRefs: [{ kind: "paper", entityId: "exact-paper", mentionOrder: 0,
    role: "cited", relationSummary: "metadata", citationIndex: 1 }] };
const missing = { status: "failed", entities: [], missing: [], error: "AGENT_IMMERSIVE_VISUAL_SOURCE_MISSING" };

// Render the actual production JSX, including the pre-fix branch. The first
// assertion therefore reproduces the old misclassification, not a missing file.
function productionNotice(msg = message, resolution = missing, hasReader = true) {
  const state = { message: msg, resolution, onOpenTool: hasReader ? () => {} : undefined,
    onOpenPaperDetail: hasReader ? () => {} : undefined, ...api };
  if (api.describeAgentReferenceFocus) {
    const { node, tree } = find(source, node => ts.isVariableDeclaration(node)
      && node.name.getText() === "referenceFocus");
    state.referenceFocus = compile(`export const value = () => (${node.initializer.getText(tree)});`, state).api.value();
  }
  const { node, tree } = find(source, node =>
    ts.isJsxSelfClosingElement(node) && node.tagName.getText() === "AgentReferenceFocusNotice"
    || ts.isJsxElement(node) && node.openingElement.tagName.getText() === "small"
      && node.getText().includes("引用解析失败："));
  return renderToStaticMarkup(compile(`export const render = () => (${node.getText(tree)});`, state).api.render());
}

check("no-v20-is-not-a-citation-failure-in-real-production-render", () => {
  const html = productionNotice();
  assert.doesNotMatch(html, /引用解析失败/, "a verified readable paper is not invalid because the star source is missing");
  assert.match(html, /暂无可用星图/);
  assert.match(html, /已核验的论文引用仍可打开题录\/摘要/);
  assert.doesNotMatch(html, /sidera-answer__error/, "expected missing visualization is a neutral status");
});
check("resolving-label-describes-focus-not-evidence-verification", () => {
  const state = api.describeAgentReferenceFocus(message, { ...missing, status: "resolving" }, true);
  assert.equal(state.progressLabel, "正在准备星图聚焦");
  assert.equal(state.notice, undefined);
});
check("missing-focus-without-a-reader-never-claims-readable-citations", () => {
  const html = productionNotice(message, missing, false);
  assert.match(html, /暂无可用星图/);
  assert.doesNotMatch(html, /仍可打开/);
});
check("unverified-or-invalid-evidence-never-gets-a-verified-reader-claim", () => {
  for (const changed of [{ citationStatus: "unverified" }, { evidenceGateStatus: "invalid" }]) {
    assert.doesNotMatch(productionNotice({ ...message, ...changed }), /已核验|仍可打开/);
  }
});
check("hotspot-only-and-document-only-do-not-inherit-a-paper-reader-claim", () => {
  for (const kind of ["hotspot", "document-anchor", "institution-abstract"]) {
    const msg = { ...message, entityRefs: [{ ...message.entityRefs[0], kind }] };
    assert.doesNotMatch(productionNotice(msg), /仍可打开/);
  }
});
check("nonterminal-and-ready-states-dont-display-an-old-focus-failure", () => {
  for (const status of ["streaming", "cancelled", "failed", "interrupted"]) {
    assert.equal(productionNotice({ ...message, status }), "");
  }
  for (const status of ["idle", "ready", "resolving"]) {
    assert.equal(productionNotice(message, { ...missing, status }), "");
  }
});
check("unknown-focus-error-is-retained-and-html-escaped", () => {
  const html = productionNotice(message, { ...missing, error: "DB_READ_FAILED <script>bad</script>" });
  assert.match(html, /星图聚焦失败/);
  assert.match(html, /DB_READ_FAILED/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /sidera-answer__error/);
});
check("production-citation-button-opens-exact-paper-without-a-focus-payload", () => {
  const { node, tree } = find(source, node => ts.isJsxAttribute(node) && node.name.getText() === "onClick"
    && node.initializer?.getText().includes("onOpenPaperDetail?.(reference.entityId)"));
  const calls = [];
  const state = { message, resolution: missing, reference: message.entityRefs[0],
    institutionEvidence: false, documentEvidence: false, onOpenTool: () => {},
    onOpenPaperDetail: id => calls.push(["reader", id]),
    activateMessageFocus: () => calls.push(["focus"]),
  };
  const handler = compile(`export const handler = ${node.initializer.expression.getText(tree)};`, state).api.handler;
  handler();
  assert.deepEqual(calls, [["reader", "exact-paper"]]);
});

process.stdout.write(`${JSON.stringify({ audit: "sidera-agent-reference-focus-status", status: "PASS", checks }, null, 2)}\n`);
