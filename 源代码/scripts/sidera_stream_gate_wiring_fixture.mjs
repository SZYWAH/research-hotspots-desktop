import assert from "node:assert/strict";

// This checks production wiring, not Rust execution. The bridge harness executes
// handle_message_update itself; a passing source check must not stand in for it.
export function assertAssistantStreamGateWiring(runtime) {
  const handler = runtime.match(/fn handle_message_update\b[\s\S]*?(?=\nfn settle_active_turn\b)/u)?.[0];
  assert.ok(handler, "the production message-update handler must exist");
  const event = handler.match(/let\s+(\w+)\s*=\s*value\s*\.get\("assistantMessageEvent"\)/u)?.[1];
  assert.ok(event, "stream decisions must use the actual assistant event");
  const kind = handler.match(new RegExp(`let\\s+(\\w+)\\s*=\\s*${event}\\s*\\.get\\("type"\\)`, "u"))?.[1];
  assert.ok(kind, "stream decisions must read that event's type");
  const branches = handler.match(new RegExp(
    `if\\s+${kind}\\s*==\\s*"toolcall_start"\\s*\\{([\\s\\S]*?)\\}\\s*else\\s+if\\s+${kind}\\s*==\\s*"text_delta"\\s*\\{([\\s\\S]*)`, "u"));
  assert.ok(branches, "tool and text branches must use the bound event type, regardless of its variable name");
  assert.match(branches[1], /if\s+turn\.stream_gate\.begin_tool\(\)\s*\{[\s\S]*?emit_locked\([\s\S]*?SideraPiEventPayload::AssistantReplace\s*\{[\s\S]*?markdown:\s*String::new\(\)/u,
    "the real tool branch must retract provisional text only when the gate requests it");
  assert.match(branches[2], /if\s+turn\.stream_gate\.on_text_delta\(\)\s*==\s*SideraTextDeltaDecision::Emit\s*\{[\s\S]*?emit_locked\([\s\S]*?SideraPiEventPayload::AssistantDelta/u,
    "the real text branch must honor the production gate's decision");
}
