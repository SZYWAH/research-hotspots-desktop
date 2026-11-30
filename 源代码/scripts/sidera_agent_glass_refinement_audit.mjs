import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import postcss from "postcss";

const stylePath = new URL("../src/components/AgentDualBackgroundPage.css", import.meta.url);
const css = await readFile(stylePath, "utf8");
const page = await readFile(new URL("../src/components/AgentDualBackgroundPage.tsx", import.meta.url), "utf8");
const globals = await readFile(new URL("../src/index.css", import.meta.url), "utf8");
const tree = postcss.parse(css, { from: stylePath.pathname });
let checks = 0;
const check = (label, run) => { run(); checks += 1; console.log(`PASS ${label}`); };
const rule = (selector, parent = tree) => parent.nodes.find((node) => node.type === "rule" && node.selector === selector);
const property = (node, name) => node?.nodes?.find((child) => child.type === "decl" && child.prop === name)?.value;
const pageRule = rule(".agent-dual-page");
const dialog = rule(".agent-dual-dialog");
const history = rule(".agent-dual-dialog__history");
const empty = rule('.agent-dual-dialog__history[data-empty="true"]');
const composer = rule(".agent-dual-dialog__composer");
const alpha = (color) => Number(color.match(/,\s*([\d.]+)\)$/u)?.[1]);

check("clear material is local to the dialog, not the shared titlebar", () => {
  assert.equal(property(pageRule, "--sidera-dialog-glass-blur"), "1.25px");
  assert.equal(property(pageRule, "--sidera-dialog-glass-saturation"), "105%");
  assert.equal(property(dialog, "--sidera-glass-blur"), "var(--sidera-dialog-glass-blur)");
  assert.equal(property(dialog, "--sidera-glass-saturation"), "var(--sidera-dialog-glass-saturation)");
  assert.equal(property(dialog, "--sidera-glass-fill"), "var(--sidera-dialog-glass-fill)");
  assert.equal(property(dialog, "--sidera-glass-smoke"), "var(--sidera-dialog-glass-reading)");
  assert.ok(!globals.includes("--sidera-dialog-glass-"));
  assert.ok(globals.includes("--sidera-optical-glass-blur: 18px"));
});

check("body and reading tint stay below 25 percent combined base fill", () => {
  const shell = alpha(property(pageRule, "--sidera-dialog-glass-fill"));
  const reading = alpha(property(pageRule, "--sidera-dialog-glass-reading"));
  assert.ok(Number.isFinite(shell) && shell > 0 && shell <= 0.10);
  assert.ok(Number.isFinite(reading) && reading > 0 && reading <= 0.16);
  assert.ok(shell + reading * (1 - shell) <= 0.25);
  assert.ok(property(history, "background").includes("var(--sidera-glass-smoke)"));
  assert.equal(property(history, "border"), "1px solid transparent");
});

check("compact and returning states cannot restore the old opaque plate", () => {
  for (const selector of [
    ".agent-dual-dialog--collapsed",
    ".agent-dual-page--explore .agent-dual-dialog",
    ".agent-dual-page--returning .agent-dual-dialog",
  ]) {
    assert.equal(property(rule(selector), "background"), "var(--sidera-glass-fill)");
  }
  const bodySheen = property(rule(".agent-dual-dialog::before"), "background");
  assert.ok(bodySheen.includes("0.02") && !bodySheen.includes("0.19"));
});

check("empty conversations expose the outer glass without an inner card", () => {
  assert.equal(property(empty, "background"), "transparent");
  assert.equal(property(empty, "border-color"), "transparent");
  assert.equal(property(empty, "box-shadow"), "none");
  assert.ok(page.includes("data-empty={visibleConversationTurns.length === 0}"));
});

check("composer does not create a second backdrop capture", () => {
  assert.equal(property(composer, "backdrop-filter"), "none");
  assert.equal(property(composer, "-webkit-backdrop-filter"), "none");
  assert.equal(property(rule(".agent-dual-dialog__composer:focus-within"), "border-color"), "rgba(208, 231, 255, 0.32)");
});

check("static masked rim cannot intercept pointer input", () => {
  const support = tree.nodes.find((node) => node.type === "atrule" && node.name === "supports" && node.params.includes("mask-composite"));
  const rim = rule(".agent-dual-dialog::after", support);
  assert.equal(property(rim, "pointer-events"), "none");
  assert.equal(property(rim, "mask-composite"), "exclude");
  for (const forbidden of ["animation", "backdrop-filter", "filter", "transition"]) {
    assert.equal(property(rim, forbidden), undefined);
  }
});

check("dialog geometry and composer sizing are unchanged", () => {
  assert.equal(property(dialog, "width"), "var(--sidera-glass-dialog-width)");
  assert.equal(property(dialog, "border-radius"), "26px");
  assert.equal(property(history, "max-height"), "min(56vh, 580px)");
  assert.equal(property(composer, "min-height"), "42px");
  assert.equal(property(rule(".agent-dual-dialog__composer-track"), "max-height"), "100px");
  for (const behavior of ["handleInputKeyDown", "onStopGeneration : submitPrompt", "requestHistoryOpen(!historyOpen)", "requestDialogCollapsed(true)"]) {
    assert.ok(page.includes(behavior));
  }
});

check("reduced transparency and contrast override empty and compact states", () => {
  const fallback = tree.nodes.find((node) => node.type === "atrule" && node.name === "media" && node.params.includes("prefers-reduced-transparency"));
  const shell = fallback.nodes.find((node) => node.type === "rule" && node.selector.includes(".agent-dual-page .agent-dual-dialog,"));
  assert.equal(property(shell, "background"), "rgba(7, 10, 14, 0.96)");
  assert.equal(property(shell, "backdrop-filter"), "none");
  assert.equal(property(shell, "-webkit-backdrop-filter"), "none");
  assert.equal(property(rule(".agent-dual-page .agent-dual-dialog__history", fallback), "background"), "rgba(2, 4, 7, 0.96)");
  assert.equal(property(rule(".agent-dual-dialog::before,\n  .agent-dual-dialog::after", fallback), "display"), "none");
});

check("forced colors and unsupported backdrop retain solid surfaces", () => {
  const forced = tree.nodes.find((node) => node.type === "atrule" && node.name === "media" && node.params === "(forced-colors: active)");
  const surfaces = forced.nodes.find((node) => node.type === "rule" && node.selector.includes(".agent-dual-page .agent-dual-dialog__composer"));
  assert.equal(property(surfaces, "background"), "Canvas");
  assert.equal(property(surfaces, "backdrop-filter"), "none");
  const unsupported = tree.nodes.find((node) => node.type === "atrule" && node.name === "supports" && node.params.startsWith("not ((backdrop-filter"));
  const solid = unsupported.nodes.find((node) => node.type === "rule" && node.selector.includes(".agent-dual-page .agent-dual-dialog,"));
  assert.equal(property(solid, "background"), "rgb(8, 11, 16)");
});

console.log(JSON.stringify({ status: "PASS", checks, scope: "dialog-only-static-clear-glass", providerCalls: 0, visualAcceptance: "UNVERIFIED", nativeAcceptance: "UNVERIFIED", performance: "UNVERIFIED" }, null, 2));
