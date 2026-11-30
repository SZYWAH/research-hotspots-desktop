import assert from "node:assert/strict";
import fs from "node:fs";
import postcss from "postcss";

const css = postcss.parse(fs.readFileSync("src/index.css", "utf8"));
const app = fs.readFileSync("src/App.tsx", "utf8");
const dialog = postcss.parse(fs.readFileSync("src/components/AgentDualBackgroundPage.css", "utf8"));
const scope = '.app-shell[data-shell-scene="agent"]';
const drawer = `${scope} .agent-navigation-drawer.sidebar-surface`;
const scrim = `${scope} .agent-navigation-scrim`;
const checks = [];
const check = (name, run) => { run(); checks.push(name); };
const rules = (selector) => {
  const found = [];
  css.walkRules((node) => { if (node.selector === selector) found.push(node); });
  return found;
};
const prop = (node, name) => node?.nodes.filter((child) => child.type === "decl" && child.prop === name).at(-1)?.value;
const mediaAncestor = (node) => {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === "atrule" && parent.name === "media") return parent.params;
  }
  return null;
};
const normal = (selector) => rules(selector).find((node) => !mediaAncestor(node));

check("Agent drawer has opaque backing even without blur", () => {
  const surface = normal(drawer);
  assert.ok(surface);
  assert.equal(prop(surface, "background"), "#000000");
  assert.equal(prop(surface, "backdrop-filter"), "none");
  assert.equal(prop(surface, "-webkit-backdrop-filter"), "none");
  assert.match(prop(surface, "border-right"), /1px solid/);
  for (const name of ["opacity", "filter", "width", "height", "position", "inset", "z-index", "transform"]) {
    assert.equal(prop(surface, name), undefined, `${name} must not change the overlay geometry or fade its backing`);
  }
});

check("top corner is rounded without a lighter wash or a title-bar overlap", () => {
  const surface = normal(drawer);
  assert.equal(prop(surface, "border-radius"), "0 16px 0 0");
  assert.equal(prop(surface, "border-right"), "1px solid rgba(222, 236, 251, 0.10)");
  assert.doesNotMatch(prop(surface, "background"), /gradient|rgba/);
  assert.doesNotMatch(prop(surface, "box-shadow"), /inset/);
  // Do not clip project-switcher menus or move the drawer over native controls.
  assert.equal(prop(surface, "overflow"), undefined);
  assert.equal(prop(normal(".agent-navigation-drawer"), "inset"), "var(--sidera-titlebar-height) auto 0 0");
});

check("scrim gently dims without filtering or receiving events behind it", () => {
  assert.equal(prop(normal(scrim), "background"), "rgba(0, 0, 0, 0.18)");
  assert.equal(prop(normal(scrim), "backdrop-filter"), undefined);
  assert.equal(prop(normal(scrim), "pointer-events"), undefined);
  const base = normal(".agent-navigation-scrim");
  assert.equal(prop(base, "position"), "fixed");
  assert.equal(prop(base, "z-index"), "90");
  assert.equal(prop(base, "backdrop-filter"), "none");
  assert.equal(prop(base, "inset"), "var(--sidera-titlebar-height) 0 0");
  assert.equal(prop(normal(".agent-navigation-drawer"), "z-index"), "91");
});

check("other scenes retain transparent navigation and their current layout", () => {
  assert.equal(prop(normal(".agent-navigation-scrim"), "background"), "transparent");
  assert.equal(prop(normal(".agent-navigation-drawer.sidebar-surface"), "background"), "transparent");
  assert.match(app, /data-shell-scene=\{shellScene\}/);
  assert.match(app, /const navigationLayout: SideraNavigationLayout = shellScene === "workbench"\s*\? "workbench-reserve"\s*: "spatial-overlay"/);
  for (const node of [...rules(drawer), ...rules(scrim)]) {
    assert.equal(node.selector.split(",").length, 1);
    assert.ok(node.selector.startsWith(scope));
  }
});

check("main dialog and history keep their accepted glass material", () => {
  let tokens;
  let history;
  dialog.walkRules((node) => {
    if (node.selector === ".agent-dual-page" && !tokens) tokens = node;
    if (node.selector === ".agent-conversation-drawer" && !history) history = node;
  });
  assert.equal(prop(tokens, "--sidera-dialog-glass-fill"), "rgba(22, 36, 51, 0.08)");
  assert.equal(prop(tokens, "--sidera-dialog-glass-blur"), "1.25px");
  assert.equal(prop(history, "--sidera-glass-fill"), "var(--sidera-dialog-glass-fill)");
});

check("outside click, close button and Escape retain production handlers", () => {
  assert.match(app, /className="agent-navigation-scrim"[\s\S]*?onClick=\{closeAgentNavigation\}/);
  assert.match(app, /className="agent-navigation-drawer__close"[\s\S]*?onClick=\{closeAgentNavigation\}/);
  assert.match(app, /if \(event\.key !== "Escape" \|\| !agentNavigationOpen\) return;[\s\S]*?closeAgentNavigation\(\)/);
  assert.match(app, /event\.altKey && event\.key\.toLowerCase\(\) === "n"/);
});

check("forced colors retain an opaque readable surface", () => {
  const highContrast = rules(drawer).find((node) => mediaAncestor(node) === "(forced-colors: active)");
  assert.equal(prop(highContrast, "background"), "Canvas");
  assert.equal(prop(highContrast, "color"), "CanvasText");
  assert.equal(prop(highContrast, "border-right"), "1px solid CanvasText");
  assert.equal(prop(highContrast, "text-shadow"), "none");
});

console.log(JSON.stringify({ audit: "sidera-agent-navigation-readability", status: "PASS", checks, nativeAcceptance: "UNVERIFIED" }, null, 2));
