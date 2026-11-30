import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import postcss from "postcss";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
const css = postcss.parse(await read("src/components/agentResearchWorkspace.css"));
const readerCss = postcss.parse(await read("src/components/DocumentReaderShell.css"));
const rule = (tree, selector) => tree.nodes.find((node) => node.type === "rule" && node.selector === selector);
const prop = (node, name) => node?.nodes.find((child) => child.prop === name)?.value;
const bars = [".agent-research-workspace .agent-research-tool__toolbar",
  ".agent-research-workspace .agent-research-reader > header",
  ".agent-research-workspace .document-reader-toolbar"];
const barSelector = bars.join(",\n");
const separatorSelector = bars.map((selector) => `${selector}::after`).join(",\n");
const results = [];
const check = (name, run) => { run(); results.push(name); };

check("one masked, noninteractive rim is above the local tool content stack", () => {
  const support = css.nodes.find((node) => node.type === "atrule" && node.params.includes("mask-composite: exclude"));
  const rim = rule(support, ".agent-tool-launcher__menu::before,\n  .agent-research-workspace::before");
  const overlay = rule(support, ".agent-research-workspace::before");
  const content = rule(css, ".agent-research-workspace > .agent-research-tool");
  assert.equal(prop(rim, "padding"), "1px");
  assert.equal(prop(rim, "inset"), "0");
  assert.equal(prop(rim, "border-radius"), "inherit");
  assert.equal(prop(rim, "mask-composite"), "exclude");
  assert.equal(prop(rim, "-webkit-mask-composite"), "xor");
  assert.equal(prop(rim, "pointer-events"), "none");
  assert.equal(prop(overlay, "pointer-events"), "none");
  assert.equal(prop(overlay, "z-index"), "1");
  assert.equal(prop(content, "position"), "relative");
  assert.equal(prop(content, "z-index"), "0");
  assert.deepEqual(content.nodes.filter((node) => node.type === "decl").map((node) => node.prop), ["position", "z-index"]);
});
check("all three toolbar separators fade before the outer edge without changing border space", () => {
  const bar = rule(css, barSelector);
  const separator = rule(css, separatorSelector);
  assert.equal(prop(bar, "border-bottom-color"), "transparent");
  assert.equal(prop(bar, "border-bottom-width"), undefined);
  assert.equal(prop(bar, "height"), undefined);
  assert.equal(prop(bar, "padding"), undefined);
  for (const edge of ["left", "right"]) assert.equal(prop(separator, edge), "14px");
  assert.equal(prop(separator, "bottom"), "-1px");
  assert.equal(prop(separator, "height"), "1px");
  assert.equal(prop(separator, "position"), "absolute");
  assert.equal(prop(separator, "pointer-events"), "none");
  assert.equal(prop(separator, "background"), "linear-gradient(90deg, transparent, rgba(217, 233, 253, 0.08) 16px, rgba(217, 233, 253, 0.08) calc(100% - 16px), transparent)");
});
check("workspace size, clipping and toolbar geometry stay unchanged", () => {
  const shell = rule(css, ".agent-research-workspace");
  assert.equal(prop(shell, "inset"), "58px 432px 16px 16px");
  assert.equal(prop(shell, "border-radius"), "24px");
  assert.equal(prop(shell, "overflow"), "hidden");
  assert.equal(prop(shell, "z-index"), "22");
  assert.equal(prop(rule(css, ".agent-research-tool__toolbar"), "padding"), "12px 14px");
  assert.equal(prop(rule(css, ".agent-research-reader > header"), "padding"), "10px 14px");
  assert.equal(prop(rule(readerCss, ".document-reader-toolbar"), "padding"), "8px 14px");
  assert.equal(prop(rule(readerCss, ".document-reader-toolbar"), "z-index"), "2");
});
check("reading and chat scroll containers retain their existing geometry", () => {
  assert.equal(prop(rule(css, ".agent-research-tool__body"), "overflow"), "auto");
  assert.equal(prop(rule(css, ".agent-research-reader"), "height"), "100%");
  const host = rule(css, '.agent-research-reader .document-reader-shell[data-presentation="agent-tool"]');
  assert.equal(prop(host, "padding-top"), "0");
  assert.equal(prop(host, "flex"), "1");
  const history = rule(css, '.agent-dual-page[data-tool-workspace="true"] .agent-dual-dialog__history');
  assert.equal(prop(history, "max-height"), "none");
  assert.equal(prop(history, "flex"), "1");
});
check("standalone reader and launcher are not placed in the new frame content stack", () => {
  const shell = rule(readerCss, ".document-reader-shell");
  assert.equal(prop(shell, "grid-template-rows"), "52px minmax(0, 1fr) 2px");
  assert.equal(prop(shell, "padding-top"), "var(--sidera-titlebar-height, 38px)");
  assert.equal(prop(rule(readerCss, ".document-reader-toolbar"), "background"), "#000");
  assert.equal(prop(rule(css, ".agent-tool-launcher__menu"), "z-index"), "45");
  css.walkRules((node) => {
    if (node.selector.includes(".document-reader-toolbar")) {
      assert.ok(node.selector.split(",").every((selector) => selector.trim().startsWith(".agent-research-workspace ")));
    }
  });
});
check("narrow and expanded workspaces still use the existing bounds", () => {
  const narrow = css.nodes.find((node) => node.type === "atrule" && node.params === "(max-width: 1279px)");
  assert.equal(prop(rule(narrow, ".agent-research-workspace"), "inset"), "84px 12px 12px");
  assert.equal(prop(rule(css, '.agent-dual-page[data-tool-expanded="true"] .agent-research-workspace'), "right"), "16px");
  assert.equal(prop(rule(narrow, '.agent-dual-page[data-tool-expanded="true"] .agent-research-workspace'), "right"), "12px");
});
check("higher contrast and forced colors restore plain visible separators", () => {
  for (const [condition, color] of [["prefers-reduced-transparency", "rgba(217, 233, 253, 0.24)"], ["forced-colors", "CanvasText"]]) {
    const fallback = css.nodes.find((node) => node.type === "atrule" && node.params.includes(condition));
    assert.equal(prop(rule(fallback, barSelector.replaceAll("\n", "\n  ")), "border-bottom-color"), color);
    assert.equal(prop(rule(fallback, separatorSelector.replaceAll("\n", "\n  ")), "display"), "none");
  }
});
check("the frame adds no effects, animation, PDF-page styling or pointer interception", () => {
  const changedRules = [rule(css, ".agent-research-workspace > .agent-research-tool"), rule(css, barSelector), rule(css, separatorSelector)];
  for (const node of changedRules) {
    for (const forbidden of ["animation", "transition", "filter", "backdrop-filter", "transform", "overflow", "contain"]) {
      assert.equal(prop(node, forbidden), undefined);
    }
  }
  css.walkRules((node) => {
    assert.doesNotMatch(node.selector, /pdf-canvas|textLayer|annotationLayer|document-reader__page/);
    if (node.selector.includes("::after")) {
      assert.ok(prop(node, "pointer-events") === "none" || prop(node, "display") === "none");
    }
  });
});

console.log(JSON.stringify({ status: "PASS", checks: results.length, results,
  scope: "agent-tool-frame-css-contracts", verification: "CSS_AST_CONTRACTS",
  nativeVisualAcceptance: "UNVERIFIED", performance: "UNVERIFIED", modelCalls: 0 }, null, 2));
