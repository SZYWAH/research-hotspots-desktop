import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

// Execute the actual Rust SQL strings on disposable in-memory data. Not a Rust compilation test.
const source = readFileSync(new URL("../src-tauri/src/sidera_research_context.rs", import.meta.url), "utf8");
const capture = (expression) => { const match = source.match(expression); assert.ok(match, `SQL source changed: ${expression}`); return match[1]; };
const hotspotPredicate = capture(/format!\("(\{base\} AND EXISTS[^"\n]+)"/);
const paperPredicate = capture(/format!\("(\{base\} AND \{alias\}\.id=\?2)"/);
const selectSql = capture(/"(SELECT p\.id,p\.title,p\.abstract,p\.year,p\.source,p\.field FROM papers p[\s\S]*?LIMIT \?\{\})"/);
const validationSql = capture(/"(SELECT 1 FROM v20_analysis_state[\s\S]*?h\.hotspot_id=\?3)"/);
const countSql = capture(/"(SELECT COUNT\(\*\) FROM v20_paper_memberships[^"\n]+)"/);
const condition = JSON.parse(`"${capture(/"(lower\(p\.search_blob\) LIKE \?\{\} ESCAPE '[^"\n]+)"/)}"`);
const db = new DatabaseSync(":memory:");
db.exec(`CREATE TABLE papers(id TEXT,project_id TEXT,title TEXT,abstract TEXT,year INTEGER,source TEXT,field TEXT,search_blob TEXT);
 CREATE TABLE v20_analysis_state(project_id TEXT,active_snapshot_id TEXT);
 CREATE TABLE v20_analysis_snapshots(id TEXT,project_id TEXT,status TEXT);
 CREATE TABLE v20_hotspots(project_id TEXT,snapshot_id TEXT,hotspot_id TEXT);
 CREATE TABLE v20_paper_memberships(project_id TEXT,snapshot_id TEXT,hotspot_id TEXT,paper_id TEXT);
 INSERT INTO v20_analysis_state VALUES('p','s'); INSERT INTO v20_analysis_snapshots VALUES('s','p','ready');
 INSERT INTO v20_hotspots VALUES('p','s','a'),('p','s','b');
 INSERT INTO papers VALUES('inside','p','Inside','quantum',2020,'local','x','quantum 100% literal_value'),
 ('outside','p','Outside','quantum',2026,'local','x','quantum'),('foreign','q','Foreign','quantum',2026,'local','x','quantum');
 INSERT INTO v20_paper_memberships VALUES('p','s','a','inside'),('p','s','b','outside');`);
const bound = (values) => Object.fromEntries(values.map((value, index) => [`?${index + 1}`, value]));
const apply = (predicate) => predicate.replaceAll("{base}", "p.project_id=?1").replaceAll("{alias}", "p");
function search(predicate, scopeValues, query, limit) {
  const values = [...scopeValues];
  const conditions = query.split(/\s+/).filter(Boolean).slice(0, 8).map((term) => {
    values.push(`%${term.toLowerCase().replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`);
    return condition.replace("{}", String(values.length));
  });
  if (!conditions.length) return [];
  values.push(limit);
  const sql = selectSql.replace("{predicate}", apply(predicate)).replace("({})", `(${conditions.join(" OR ")})`).replace("?{}", `?${values.length}`);
  return db.prepare(sql).all(bound(values)).map((row) => row.id);
}
const checks = [];
const check = (name, body) => { body(); checks.push(name); };
try {
  const before = JSON.stringify(db.prepare("SELECT * FROM papers ORDER BY id").all());
  check("hotspot-filter-before-limit-newer-outsider-cannot-win", () => assert.deepEqual(search(hotspotPredicate, ["p", "s", "a"], "quantum", 1), ["inside"]));
  check("single-paper-filter-before-limit", () => assert.deepEqual(search(paperPredicate, ["p", "inside"], "quantum", 1), ["inside"]));
  check("no-results-never-broaden-scope", () => assert.deepEqual(search(hotspotPredicate, ["p", "s", "a"], "missing", 12), []));
  check("foreign-project-and-unknown-hotspot-are-empty", () => {
    assert.deepEqual(search(paperPredicate, ["p", "foreign"], "quantum", 12), []);
    assert.deepEqual(search(hotspotPredicate, ["p", "s", "unknown"], "quantum", 12), []);
  });
  check("parameterized-like-escapes-and-query-injection", () => {
    assert.deepEqual(search(hotspotPredicate, ["p", "s", "a"], "100%", 12), ["inside"]);
    assert.deepEqual(search(hotspotPredicate, ["p", "s", "a"], "literal_value", 12), ["inside"]);
    assert.deepEqual(search(hotspotPredicate, ["p", "s", "a"], "'OR1=1--", 12), []);
    assert.deepEqual(search(hotspotPredicate, ["p", "s", "a' OR 1=1--"], "quantum", 12), []);
  });
  check("read-only-query-path-does-not-change-fixture", () => assert.equal(JSON.stringify(db.prepare("SELECT * FROM papers ORDER BY id").all()), before));
  check("precise-ready-snapshot-required", () => {
    assert.equal(db.prepare(validationSql).all(bound(["p", "s", "a"])).length, 1);
    assert.equal(db.prepare(validationSql).all(bound(["q", "s", "a"])).length, 0);
    db.exec("UPDATE v20_analysis_state SET active_snapshot_id='new'");
    assert.equal(db.prepare(validationSql).all(bound(["p", "s", "a"])).length, 0);
    db.exec("UPDATE v20_analysis_state SET active_snapshot_id='s'; UPDATE v20_analysis_snapshots SET status='writing'");
    assert.equal(db.prepare(validationSql).all(bound(["p", "s", "a"])).length, 0);
  });
  check("membership-completeness-detects-deleted-papers", () => {
    db.exec("INSERT INTO v20_paper_memberships VALUES('p','s','a','deleted')");
    const declared = db.prepare(countSql).get(bound(["p", "s", "a"]))["COUNT(*)"];
    const existing = db.prepare(`SELECT p.id FROM papers p WHERE ${apply(hotspotPredicate)}`).all(bound(["p", "s", "a"]));
    assert.equal(declared, 2); assert.equal(existing.length, 1);
  });
  console.log(JSON.stringify({ status: "PASS", groups: checks.length, checks,
    method: "production-SQL-strings-on-in-memory-SQLite", databaseWrites: "disposable-fixture-only", rustCompilation: "UNVERIFIED" }, null, 2));
} finally { db.close(); }
