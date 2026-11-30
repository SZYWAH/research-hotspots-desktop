import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");
const runtime = await read("src-tauri/src/sidera_institution_runtime.rs");
const script = runtime.match(/const ACADEMIC_RECORD_NAVIGATION_SCRIPT: &str = r#"([\s\S]*?)"#;/)?.[1];
assert.ok(script, "production navigation projection exists");
const checks = [];
const check = async (name, run) => { await run(); checks.push(name); };
const host = "whu-primo.hosted.exlibrisgroup.com.cn";
const page = `https://${host}/primo-explore/search?vid=fixture-view&tab=fixture-tab&search_scope=fixture-scope&query=any,contains,fixture`;
const display = (docid, context = "PC") => `https://${host}/primo-explore/fulldisplay?docid=${encodeURIComponent(docid)}&context=${context}&vid=fixture-view`;
function observe(url, rows = [], diagnostics = { domReads: 0 }) {
  const nodes = rows.map((row) => ({
    row,
    getAttribute: (name) => row.attributes?.[name] ?? null,
    querySelectorAll: () => (row.links ?? []).map((href) => ({ getAttribute: () => href })),
  }));
  return JSON.parse(JSON.stringify(vm.runInNewContext(script, {
    URL, location: { href: url, origin: new URL(url).origin },
    document: { querySelectorAll: () => { diagnostics.domReads += 1; return nodes; } },
    window: { angular: { element: (node) => ({ controller: () => ({ item: node.row.bound }) }) } },
  })));
}

await check("production DOM projection captures exact PC mapping but no metadata or query", () => {
  const observed = observe(page, [{ bound: { pnx: { control: { recordid: ["pc-1"] }, display: { title: ["never extracted"], description: ["never extracted"] } }, context: "PC" }, links: [display("official-display-1")] }]);
  assert.deepEqual(observed.records, [{ recordId: "pc-1", displayRecordId: "official-display-1", context: "PC", url: display("official-display-1") }]);
  assert.equal(new URL(observed.pageUrl).searchParams.has("query"), false);
  assert.deepEqual(Object.keys(observed).sort(), ["pageUrl", "records"]);
  assert.ok(!JSON.stringify(observed).includes("never extracted"));
});
const ordinaryPageParameters = {
  institution: "fixture-institution", displayMode: "full", bulkSize: "10",
  highlight: "true", dum: "true", displayField: "all", pcAvailabiltyMode: "true",
};
const withParameters = (url, parameters) => {
  const value = new URL(url);
  for (const [key, parameter] of Object.entries(parameters)) value.searchParams.append(key, parameter);
  return value.href;
};
await check("native-regression search presentation parameters reach DOM and yield the exact official record link", () => {
  const recordId = "cdi_scopus_primary_2_s2_0_85150653141";
  const displayId = "TN_cdi_scopus_primary_2_s2_0_85150653141";
  const reading = withParameters(display(displayId), { tab: "fixture-tab", search_scope: "fixture-scope" });
  const rows = [{ bound: { pnx: { control: { recordid: [recordId] } }, context: "PC" }, links: [reading] }];
  const variants = [ordinaryPageParameters, ...Object.entries(ordinaryPageParameters).map(([key, value]) => ({ [key]: value }))];
  for (const parameters of variants) {
    const diagnostics = { domReads: 0 };
    const observed = observe(withParameters(page, parameters), rows, diagnostics);
    assert.equal(diagnostics.domReads, 1, "ordinary official parameters must not prevent record scanning");
    assert.deepEqual(observed.records, [{ recordId, displayRecordId: displayId, context: "PC", url: reading }]);
    const projected = new URL(observed.pageUrl);
    assert.deepEqual([...projected.searchParams.keys()].sort(), ["search_scope", "tab", "vid"]);
    assert.equal(projected.searchParams.get("vid"), "fixture-view");
    assert.ok(!JSON.stringify(observed).includes("fixture-institution"));
  }
});
await check("navigation page projection preserves only observed view parameters, not query or record identifiers", () => {
  const observed = observe(withParameters(page, {
    ...ordinaryPageParameters, lang: "zh_CN", docid: "not-a-record-mapping", context: "PC", adaptor: "Primo", fn: "permalink",
  }), [{ attributes: { "data-record-id": "pc-1", "data-doc-id": "explicit-display-1" } }]);
  assert.deepEqual([...new URL(observed.pageUrl).searchParams.keys()].sort(), ["lang", "search_scope", "tab", "vid"]);
  assert.deepEqual(observed.records, [{ recordId: "pc-1", displayRecordId: "explicit-display-1", context: null, url: null }]);
  assert.ok(!JSON.stringify(observed).includes("not-a-record-mapping"));
});
await check("ordinary page-only parameters do not relax the official reading-link guard", () => {
  const reading = display("pc-1");
  const observed = observe(withParameters(page, ordinaryPageParameters), [{ attributes: { "data-record-id": "pc-1" }, links: [
    ...Object.entries(ordinaryPageParameters).map(([key, value]) => withParameters(reading, { [key]: value })), reading,
  ] }]);
  assert.deepEqual(observed.records, [{ recordId: "pc-1", displayRecordId: "pc-1", context: "PC", url: reading }]);
});
await check("credential, unknown and duplicate parameters still reject the page before any DOM read", () => {
  const ordinary = withParameters(page, ordinaryPageParameters);
  for (const suffix of [
    "token=fixture-private", "ticket=fixture-private", "cookie=fixture-private", "access_token=fixture-private", "password=fixture-private",
    "redirect=https%3A%2F%2Fother.example", "unknown=fixture", "vid=other", "VID=other", "institution=other", "%69nstitution=other",
  ]) {
    const diagnostics = { domReads: 0 };
    assert.deepEqual(observe(`${ordinary}&${suffix}`, [{ links: [display("pc-1")] }], diagnostics), { pageUrl: "", records: [] });
    assert.equal(diagnostics.domReads, 0);
  }
  for (const unsafe of [
    ordinary.replace("https:", "http:"), ordinary.replace(host, `${host}.other.example`),
    ordinary.replace(host, `${host}:8443`), ordinary.replace("https://", "https://user:fixture@"), `${ordinary}#fragment`,
    ordinary.replace("/primo-explore/search", "/primo_library/libweb/webservices/rest/primo-explore/v1/pnxs"),
  ]) {
    const diagnostics = { domReads: 0 };
    assert.deepEqual(observe(unsafe, [{ links: [display("pc-1")] }], diagnostics), { pageUrl: "", records: [] });
    assert.equal(diagnostics.domReads, 0);
  }
});
await check("production DOM projection handles local, encoded and permalink identities", () => {
  const observed = observe(page, [
    { attributes: { "data-record-id": "local-1" }, links: [display("local-1", "L")] },
    { links: [display("record:/+&汉字")] },
    { links: [`https://${host}/permalink/f/fixture-view/record%2B1`] },
  ]);
  assert.deepEqual(observed.records.map((item) => item.displayRecordId), ["local-1", "record:/+&汉字", "record+1"]);
  assert.equal(observed.records[0].context, "L");
});
await check("API, external, credentials and abnormal port are not copied from DOM", () => {
  const observed = observe(page, [{ attributes: { "data-record-id": "pc-1" }, links: [
    `https://${host}/primo_library/libweb/webservices/rest/primo-explore/v1/pnxs/pc-1`,
    display("pc-1").replace(host, "other.example"), `${display("pc-1")}&ticket=fixture-private`,
    display("pc-1").replace(host, `${host}:8443`), display("pc-1").replace("https://", "https://user:fixture@"),
  ] }]);
  assert.equal(observed.records.length, 0);
  assert.deepEqual(observe(`${page}&access_token=fixture-private`), { pageUrl: "", records: [] });
});
await check("absent DOM binding never invents a TN prefix or display identity", () => {
  const observed = observe(page, [{ attributes: { "data-record-id": "pc-1" }, links: [] }]);
  assert.equal(observed.records.length, 0);
  const mapped = observe(page, [{ attributes: { "data-record-id": "pc-1", "data-doc-id": "explicit-display-1" }, links: [] }]);
  assert.deepEqual(mapped.records, [{ recordId: "pc-1", displayRecordId: "explicit-display-1", context: null, url: null }]);
});
await check("projection preserves conflicting links for host ambiguity rejection and is bounded", () => {
  const observed = observe(page, Array.from({ length: 120 }, () => ({ attributes: { "data-record-id": "pc-1" }, links: [display("one"), display("two")] })));
  assert.equal(observed.records.length, 200);
  assert.deepEqual(observed.records.slice(0, 2).map((item) => item.displayRecordId), ["one", "two"]);
});

function compile(source, dependencies = {}) {
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, { module, exports: module.exports, URL, console, require(name) {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    throw new Error(`unmocked dependency ${name}`);
  } });
  return module.exports;
}
const messages = compile(await read("src/lib/sideraRecordNavigation.ts"));
const calls = [];
let failure;
const api = compile(await read("src/lib/sideraInstitution.ts"), {
  "@tauri-apps/api/core": { isTauri: () => true, invoke: async (command, args) => {
    calls.push({ command, args });
    if (failure) throw failure;
    return { ok: true, code: "OPENED_FOR_VERIFICATION" };
  } },
  "@tauri-apps/api/event": { listen: () => { throw new Error("unexpected event subscription"); } },
  "./sideraRecordNavigation": messages,
});
await check("new and legacy production wrappers retain opaque command contracts in both modes", async () => {
  for (const mode of ["embedded", "system"]) {
    const value = await api.openSideraResearchResult({ candidateId: "candidate-fixture", mode });
    assert.equal(value.code, "OPENED_FOR_VERIFICATION");
    assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), { command: "sidera_research_result_open", args: { input: { candidateId: "candidate-fixture", mode, target: "record" } } });
    await api.openSideraInstitutionResult({ resultId: "institution-fixture", mode });
    assert.equal(calls.at(-1).command, "sidera_institution_result_open");
    assert.equal(calls.at(-1).args.input.target, "record");
  }
  assert.ok(!JSON.stringify(calls).includes("https://"));
});
await check("both production wrappers clearly settle missing, rejected and stale record failures", async () => {
  for (const code of ["SIDERA_WHU_RECORD_URL_REJECTED", "SIDERA_RESEARCH_SEARCH_LOCATOR_UNAVAILABLE", "SIDERA_RESEARCH_SEARCH_LOCATOR_STALE", "SIDERA_INSTITUTION_RESULT_STALE"]) {
    failure = code;
    for (const open of [() => api.openSideraResearchResult({ candidateId: "candidate-fixture" }), () => api.openSideraInstitutionResult({ resultId: "institution-fixture" })]) {
      const before = calls.length;
      await assert.rejects(open, (error) => /摘要.*(?:查看|保留)/.test(error.message) && !error.message.includes("https://"));
      assert.equal(calls.length, before + 1, "no automatic retry or login");
    }
  }
  failure = undefined;
});
await check("full-text and catalogue command failures keep their existing separate behavior", async () => {
  failure = "existing-unrelated-error";
  for (const open of [
    () => api.openSideraResearchResult({ candidateId: "candidate-fixture", target: "full-text" }),
    () => api.openSideraInstitutionResult({ resultId: "institution-fixture", source: "catalog" }),
  ]) { await assert.rejects(open, (error) => error === failure); }
  failure = undefined;
});
const component = compile(await read("src/components/InstitutionRecordNavigationAction.tsx"), {
  "react/jsx-runtime": await import("react/jsx-runtime"), "../lib/sideraRecordNavigation": messages,
}).InstitutionRecordNavigationAction;
await check("actual result action JSX shows missing-locator fallback without opening or hiding abstract", () => {
  let opened = 0;
  for (const locator of [undefined, null, ""]) {
    const markup = renderToStaticMarkup(React.createElement(component, { locator, onOpen: () => opened++ }));
    assert.ok(markup.includes("原始记录暂无法定位，摘要仍可查看"));
    assert.ok(!markup.includes("<button"));
  }
  assert.equal(opened, 0);
  const element = component({ locator: "opaque-fixture", onOpen: () => opened++ });
  assert.ok(renderToStaticMarkup(element).includes("核对原始记录"));
  assert.equal(opened, 0);
  element.props.onClick();
  assert.equal(opened, 1);
});
await check("navigation supplemental wiring cannot bypass generation or either record-open guard", () => {
  const supplement = runtime.slice(runtime.indexOf("async fn supplement_task_record_navigation("), runtime.indexOf("fn academic_pagination_click_point("));
  assert.ok(supplement.includes("whu_navigation_generation_is_current"));
  assert.ok(supplement.includes("guard.research_search.token_is_current(&run.token)"));
  assert.ok(supplement.indexOf("whu_navigation_generation_is_current") < supplement.indexOf("supplement_whu_structured_navigation(page"));
  for (const [start, end] of [["pub async fn sidera_research_result_open(", "pub async fn sidera_import_review_create_from_search("], ["pub async fn sidera_institution_result_open(", "async fn run_institution_search"]]) {
    const command = runtime.slice(runtime.indexOf(start), runtime.indexOf(end, runtime.indexOf(start)));
    assert.ok(command.indexOf("validate_whu_record_reading_url") < command.indexOf('if input.mode == "system"'));
    assert.ok(command.includes('target != "full-text"'));
  }
  const app = read("src/App.tsx");
  return app.then((source) => assert.equal((source.match(/<InstitutionRecordNavigationAction /g) ?? []).length, 2));
});
console.log(JSON.stringify({ package: "sidera-whu-record-navigation", status: "PASS", checks: checks.length, executed: checks,
  boundaries: { modelCalls: 0, liveNetworkRequests: 0, rustCompilation: false, nativeAcceptance: "UNVERIFIED", performance: "UNVERIFIED" } }, null, 2));
