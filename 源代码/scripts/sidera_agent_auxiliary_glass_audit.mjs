import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import postcss from "postcss";
import ts from "typescript";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
const css = postcss.parse(await read("src/components/AgentDualBackgroundPage.css"));
const tools = postcss.parse(await read("src/components/agentResearchWorkspace.css"));
const launcher = await read("src/components/AgentResearchToolLauncher.tsx");
const page = await read("src/components/AgentDualBackgroundPage.tsx");
const rule = (tree, selector) => tree.nodes.find((node) => node.type === "rule" && node.selector === selector);
const prop = (node, name) => node?.nodes.find((child) => child.prop === name)?.value;
// Resolve equal-specificity, top-level surface rules in order; a shared rule alone
// does not establish what an overlapping popup actually paints.
const surfaceProp = (tree, selector, name) => {
  let value;
  for (const node of tree.nodes) {
    if (node.type !== "rule" || !node.selector.split(",").map((part) => part.trim()).includes(selector)) continue;
    for (const child of node.nodes) if (child.prop === name) value = child.value;
  }
  return value;
};
const results = [];
const check = (name, run) => { run(); results.push(name); };
const family = rule(tools, ".agent-tool-launcher__menu,\n.agent-research-workspace");

check("history and workspace shells retain the accepted clear-dialog material", () => {
  const drawer = rule(css, ".agent-conversation-drawer");
  for (const [local, shared] of [["blur", "blur"], ["saturation", "saturation"], ["fill", "fill"], ["smoke", "reading"]]) {
    assert.equal(prop(drawer, `--sidera-glass-${local}`), `var(--sidera-dialog-glass-${shared})`);
  }
  assert.match(prop(family, "background"), /var\(--sidera-dialog-glass-fill\)/);
  assert.equal(prop(family, "backdrop-filter"), "blur(var(--sidera-dialog-glass-blur)) saturate(var(--sidera-dialog-glass-saturation))");
  assert.match(prop(drawer, "box-shadow"), /sidera-panel-glass-shadow/);
});
check("popup alone obscures underlying UI text without filtering its own labels", () => {
  const menu = rule(tools, ".agent-tool-launcher__menu");
  const blur = Number.parseFloat(prop(menu, "--sidera-menu-glass-blur"));
  const alpha = Number(prop(menu, "--sidera-menu-glass-fill").match(/,\s*([\d.]+)\)$/)?.[1]);
  assert.ok(blur >= 12 && blur <= 20);
  assert.ok(alpha >= 0.94 && alpha <= 0.98);
  assert.equal(surfaceProp(tools, ".agent-tool-launcher__menu", "background"), "var(--sidera-panel-glass-sheen), var(--sidera-menu-glass-fill)");
  for (const name of ["backdrop-filter", "-webkit-backdrop-filter"]) {
    assert.equal(surfaceProp(tools, ".agent-tool-launcher__menu", name), "blur(var(--sidera-menu-glass-blur)) saturate(var(--sidera-dialog-glass-saturation))");
    assert.equal(surfaceProp(tools, ".agent-research-workspace", name), prop(family, name));
  }
  const tokens = rule(css, ".agent-dual-page");
  assert.equal(prop(tokens, "--sidera-dialog-glass-blur"), "1.25px");
  assert.equal(prop(tokens, "--sidera-dialog-glass-fill"), "rgba(22, 36, 51, 0.08)");
  tools.walkRules((node) => {
    if (node.selector.startsWith(".agent-tool-launcher__menu ")) {
      assert.equal(prop(node, "filter"), undefined);
      assert.equal(prop(node, "backdrop-filter"), undefined);
    }
  });
});
check("history no longer accumulates opaque inner cards or a tall empty list", () => {
  assert.equal(prop(rule(css, ".agent-conversation-drawer__search"), "background"), "var(--sidera-glass-smoke)");
  assert.equal(prop(rule(css, ".agent-conversation-drawer__list"), "min-height"), "64px");
  assert.equal(prop(rule(css, ".agent-conversation-drawer__list"), "overflow"), "auto");
  assert.equal(prop(rule(css, ".agent-conversation-item__open strong"), "font-size"), "12px");
});
check("menu is a compact single-line list with accessible descriptions", () => {
  const menu = rule(tools, ".agent-tool-launcher__menu");
  const button = rule(tools, ".agent-tool-launcher__menu button");
  assert.equal(prop(menu, "width"), "max-content");
  assert.equal(prop(menu, "min-width"), undefined);
  assert.equal(prop(menu, "--sidera-menu-width"), undefined);
  assert.equal(prop(menu, "max-width"), "calc(100vw - 24px)");
  assert.equal(prop(menu, "padding"), "5px");
  assert.match(launcher, /menu\.style\.width = "max-content"/);
  assert.match(launcher, /const maxWidth = Math\.max\(0, rightEdge - leftEdge\)/);
  assert.match(launcher, /const \{ width, height \} = menu\.getBoundingClientRect\(\)/);
  assert.ok(launcher.indexOf("menu.style.maxWidth =") < launcher.indexOf("const { width, height } ="));
  assert.match(launcher, /width: "max-content",\s*maxWidth,/);
  assert.doesNotMatch(launcher, /preferredWidth|--sidera-menu-width|\|\| 176/);
  assert.equal(prop(button, "text-align"), "left");
  assert.equal(prop(button, "background"), "transparent");
  assert.equal(prop(button, "min-height"), "32px");
  const title = rule(tools, ".agent-tool-launcher__menu strong");
  assert.equal(prop(title, "font-size"), "11px");
  assert.equal(prop(title, "font-weight"), "500");
  assert.equal(prop(title, "white-space"), "nowrap");
  const description = rule(tools, ".agent-tool-launcher__menu small");
  assert.equal(prop(description, "position"), "absolute");
  assert.equal(prop(description, "clip-path"), "inset(50%)");
  const file = ts.createSourceFile("launcher.tsx", launcher, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const roles = [];
  const visit = (node) => {
    if (ts.isJsxAttribute(node) && node.name.text === "role" && ts.isStringLiteral(node.initializer)) roles.push(node.initializer.text);
    ts.forEachChild(node, visit);
  };
  visit(file);
  // Three research tools plus the conditional close-workspace item.
  assert.equal(roles.filter((role) => role === "menuitem").length, 4);
  assert.ok(roles.includes("menu"));
  assert.match(launcher, /浏览热点、论文与研究证据/);
  assert.match(launcher, /阅读论文摘要与已有全文/);
  assert.match(launcher, /title="浏览热点、论文与研究证据"/);
  assert.match(launcher, /aria-describedby=\{`\$\{id\}-hotspots-description`\}/);
  assert.match(launcher, /aria-describedby=\{`\$\{id\}-reader-description`\}/);
  assert.match(launcher, /aria-describedby=\{`\$\{id\}-evidence-description`\}/);
  assert.match(launcher, /title="查找已保存原文并返回出处"/);
  assert.match(launcher, /<Atom size=\{14\}/);
  assert.match(launcher, /<BookOpen size=\{14\}/);
  assert.match(launcher, /<Bookmark size=\{14\}/);
  assert.match(launcher, /workspaceOpen &&/);
});
check("launcher closes independently and preserves keyboard focus", () => {
  for (const term of ['aria-haspopup="menu"', 'aria-controls={open ? id', '"ArrowDown"', '"ArrowUp"', '"Home"', '"End"', '"Tab"', '"Escape"', '"pointerdown"', 'triggerRef.current?.focus()', 'event.stopPropagation()', 'aria-modal="true"']) assert.ok(launcher.includes(term));
  assert.match(launcher, /removeEventListener\("pointerdown", outside, true\)/);
  assert.match(launcher, /removeEventListener\("keydown", escape, true\)/);
  assert.match(page, /<AgentResearchToolLauncher open=\{toolMenuOpen\}/);
});
check("popup can flip and clamp to the page viewport without a new animation loop", () => {
  for (const term of ["getBoundingClientRect", "above", "below", "maxHeight", 'closest(".agent-dual-page")', 'removeEventListener("resize", position)', 'removeEventListener("scroll", position, true)']) assert.ok(launcher.includes(term));
  assert.doesNotMatch(launcher, /requestAnimationFrame|setInterval|ResizeObserver|invoke\(|localStorage|fetch\(/);
});
check("tool styling stops at the shell and does not restyle PDF pages", () => {
  const selectors = [];
  tools.walkRules((node) => selectors.push(node.selector));
  assert.ok(!selectors.includes(".agent-research-tool button"));
  assert.ok(!selectors.some((selector) => /pdf-page|pdf-canvas|textLayer|annotationLayer|document-reader__page/.test(selector)));
  assert.equal(prop(rule(tools, ".agent-research-tool__body"), "overflow"), "auto");
  assert.match(prop(rule(tools, ".agent-research-reader__metadata"), "background"), /sidera-dialog-glass-reading/);
  assert.ok(!selectors.some((selector) => selector.includes("canvas")));
});
check("all additional shells have solid and forced-color fallbacks", () => {
  for (const condition of ["prefers-reduced-transparency", "forced-colors", "not ((backdrop-filter"]) {
    const fallback = tools.nodes.find((node) => node.type === "atrule" && node.params.includes(condition));
    assert.ok(fallback);
    const surface = fallback.nodes.find((node) => node.type === "rule" && node.selector.includes(".agent-tool-launcher__menu,"));
    assert.ok(surface.selector.includes(".agent-research-workspace"));
    assert.ok(["Canvas", "rgba(7, 10, 14, 0.96)", "rgb(8, 11, 16)"].includes(prop(surface, "background")));
  }
  tools.walkRules((node) => {
    if (node.selector.includes("::before")) assert.ok(prop(node, "pointer-events") === "none" || prop(node, "display") === "none");
  });
});

console.log(JSON.stringify({ status: "PASS", checks: results.length, results, scope: "agent-auxiliary-glass-and-menu", providerCalls: 0,
  browserInteraction: "UNVERIFIED", nativeAcceptance: "UNVERIFIED", performance: "UNVERIFIED" }, null, 2));
