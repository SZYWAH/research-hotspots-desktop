import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { assertAssistantStreamGateWiring } from "./sidera_stream_gate_wiring_fixture.mjs";

const runtime = await readFile("src-tauri/src/sidera_pi_runtime.rs", "utf8");
const handler = runtime.match(/fn handle_message_update\b[\s\S]*?(?=\nfn settle_active_turn\b)/u)?.[0];
assert.ok(handler);
let checks = 0;
for (const candidate of [runtime, runtime.replace(/\bkind\b/gu, "event_type"),
  runtime.replace(/\bkind\b/gu, "message_kind").replace(/\bevent\b/gu, "assistant_event")]) {
  assertAssistantStreamGateWiring(candidate);
  checks++;
}

const mutations = [
  ["wrong event type field", body => body.replace('.get("type")', '.get("otherType")')],
  ["tool branch bypasses the gate", body => body.replace("stream_gate.begin_tool()", "stream_gate.other_tool()")],
  ["tool retraction keeps stale prose", body => body.replace("markdown: String::new()", 'markdown: "stale".into()')],
  ["text branch emits while suppressed", body => body.replace("== SideraTextDeltaDecision::Emit", "== SideraTextDeltaDecision::Suppress")],
  ["tool branch reads an unbound event variable", body => body.replace(/if\s+\w+\s*==\s*"toolcall_start"/u, 'if unrelated_kind == "toolcall_start"')],
  ["unrelated handler cannot satisfy the contract", body => body.replace("fn handle_message_update", "fn unrelated_handler")],
];
for (const [name, mutate] of mutations) {
  const changed = mutate(handler);
  assert.notEqual(changed, handler, `${name}: the negative control must actually mutate production wiring`);
  assert.throws(() => assertAssistantStreamGateWiring(runtime.replace(handler, changed)),
    { name: "AssertionError" }, name);
  checks++;
}
console.log(JSON.stringify({ audit: "production-stream-gate-wiring", status: "PASS_WIRING_ONLY", checks,
  rustMessageHandlerExecution: "NOT_RUN_BY_THIS_AUDIT",
  behaviorTests: "production_message_update_stream_gate_* in the no-Tauri bridge harness" }, null, 2));
