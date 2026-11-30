import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { assertAssistantStreamGateWiring } from "./sidera_stream_gate_wiring_fixture.mjs";
import { assertAssistantReplacementBehavior } from "./sidera_assistant_replacement_fixture.mjs";

import {
  resolveSideraCachePolicy,
  SIDERA_CACHE_POLICY_VERSION,
} from "../src/lib/sideraCachePolicy.ts";
import {
  resolveSideraComposerHeight,
  SIDERA_COMPOSER_MAX_HEIGHT_PX,
  SIDERA_COMPOSER_MIN_HEIGHT_PX,
  SIDERA_COMPOSER_TEXTAREA_MAX_HEIGHT_PX,
  SIDERA_COMPOSER_TEXTAREA_MIN_HEIGHT_PX,
  SIDERA_COMPOSER_TRACK_PADDING_BLOCK_PX,
} from "../src/lib/sideraComposerLayout.ts";

const root = process.cwd();
const read = (file) => readFile(path.join(root, file), "utf8");
const [app, page, dialogStyles, types, settingsStore, cachePolicy, bridge, runtime, streamGate, harness, packageText] = await Promise.all([
  read("src/App.tsx"),
  read("src/components/AgentDualBackgroundPage.tsx"),
  read("src/components/AgentDualBackgroundPage.css"),
  read("src/types.ts"),
  read("src/data/researchStore.ts"),
  read("src/lib/sideraCachePolicy.ts"),
  read("src/lib/sideraPi.ts"),
  read("src-tauri/src/sidera_pi_runtime.rs"),
  read("src-tauri/src/sidera_stream_gate.rs"),
  read("src-tauri/conversation-store-test-harness/src/lib.rs"),
  read("package.json"),
]);
const pkg = JSON.parse(packageText);

assert.equal(SIDERA_CACHE_POLICY_VERSION, 2);
assert.deepEqual(resolveSideraCachePolicy({ sideraCacheRetention: "auto" }), {
  sideraCacheRetention: "long",
  sideraCachePolicyVersion: 2,
  migrated: true,
});
assert.deepEqual(resolveSideraCachePolicy({ sideraCacheRetention: "long" }), {
  sideraCacheRetention: "long",
  sideraCachePolicyVersion: 2,
  migrated: true,
});
assert.deepEqual(resolveSideraCachePolicy({}), {
  sideraCacheRetention: "long",
  sideraCachePolicyVersion: 2,
  migrated: true,
});
assert.deepEqual(resolveSideraCachePolicy({
  sideraCacheRetention: "auto",
  sideraCachePolicyVersion: 2,
}), {
  sideraCacheRetention: "auto",
  sideraCachePolicyVersion: 2,
  migrated: false,
});

assert.equal(SIDERA_COMPOSER_MIN_HEIGHT_PX, 42);
assert.equal(SIDERA_COMPOSER_MAX_HEIGHT_PX, 100);
assert.equal(SIDERA_COMPOSER_TRACK_PADDING_BLOCK_PX, 6);
assert.equal(SIDERA_COMPOSER_TEXTAREA_MIN_HEIGHT_PX, 20);
assert.equal(SIDERA_COMPOSER_TEXTAREA_MAX_HEIGHT_PX, 88);
assert.deepEqual(resolveSideraComposerHeight("", 96), {
  heightPx: 42,
  textareaHeightPx: 20,
  overflowY: "hidden",
});
assert.deepEqual(resolveSideraComposerHeight("单行草稿", 20), {
  heightPx: 42,
  textareaHeightPx: 20,
  overflowY: "hidden",
});
assert.deepEqual(resolveSideraComposerHeight("第一行\n第二行", 40), {
  heightPx: 52,
  textareaHeightPx: 40,
  overflowY: "hidden",
});
assert.deepEqual(resolveSideraComposerHeight("超长多行草稿", 144), {
  heightPx: 100,
  textareaHeightPx: 88,
  overflowY: "auto",
});

assert.ok(types.includes("sideraCachePolicyVersion: number"));
assert.ok(cachePolicy.includes('sideraCacheRetention === "auto" ? "auto" : "long"'));
assert.ok(settingsStore.includes('sideraCacheRetention: "long"'));
assert.ok(settingsStore.includes("migrateSideraCachePolicies"));
assert.ok(settingsStore.includes("tx.store.openCursor()"));
assert.ok(app.includes('label: "长缓存（默认，推荐）"'));
assert.ok(app.includes('label: "兼容模式（上游不支持长缓存时使用）"'));

assert.ok(!runtime.includes("TEXT_DECISION_BUFFER_BYTES"));
assert.ok(!runtime.includes("pending_text"));
assertAssistantStreamGateWiring(runtime);
assert.ok(runtime.includes("SideraPiEventPayload::AssistantReplace"));
assert.ok(runtime.includes("SideraTextDeltaDecision::Emit"));
assert.ok(runtime.includes("SIDERA_PI_LONG_CACHE_UNSUPPORTED"));
assert.ok(streamGate.includes("direct_text_streams_from_the_first_delta"));
assert.ok(streamGate.includes("text_then_tool_retracts_once_and_hides_process_prose"));
assert.ok(streamGate.includes("tool_first_hides_prose_until_final_release"));
assert.ok(harness.includes("sidera_stream_gate.rs"));
assert.ok(bridge.includes('type: "assistant-replace"'));
assert.ok(bridge.includes("SIDERA_PI_LONG_CACHE_UNSUPPORTED"));
const replacementBehavior = await assertAssistantReplacementBehavior({ app });
const replacementRuntime = await read("src/lib/piConversationRuntime.ts");
const appendedReplacement = replacementRuntime.replace(
  ': event.markdown } }));', ': turn.assistant.markdown + event.markdown } }));');
assert.notEqual(appendedReplacement, replacementRuntime, "negative control mutates the real reducer");
await assert.rejects(assertAssistantReplacementBehavior({ app, runtime: appendedReplacement }),
  { name: "AssertionError" }, "behavior check must reject appending instead of replacing");
const delayedReplacement = app.replace('terminal || event.type === "assistant-replace"', "terminal");
assert.notEqual(delayedReplacement, app, "negative control mutates the real subscription");
await assert.rejects(assertAssistantReplacementBehavior({ app: delayedReplacement }),
  { name: "AssertionError" }, "behavior check must reject delayed replacement checkpoints");
assert.ok(page.includes("sideraPrefersReducedMotion() ? 1 : 2"));
assert.match(
  dialogStyles,
  /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.agent-dual-dialog__reading-shell,[\s\S]*?\.agent-dual-dialog > \*,/u,
  "reduced motion must collapse timing without leaving dialog content hidden",
);

assert.equal(
  pkg.scripts["audit:sidera-agent-conversation-r4-r3"],
  "node --experimental-strip-types scripts/sidera_agent_conversation_r4_r3_audit.mjs",
);

console.log(JSON.stringify({
  status: "PASS",
  package: "M2.0b-R4-R3",
  cacheDefault: "long",
  legacyAutoMigration: "all-projects-once",
  explicitCompatibilityAfterMigration: "auto",
  firstDelta: "immediate",
  toolPrelude: "replace-on-toolcall-start",
  replacementBehavior,
  replacementNegativeControls: 2,
  rustStreamGate: "WIRING_ONLY_IN_THIS_AUDIT_EXECUTION_TESTED_SEPARATELY",
  reducedMotion: "one-stable-frame-no-timed-text-delay",
  composerHeight: "empty-42-content-clamped-to-100",
  providerCalls: 0,
  productAcceptance: "UNVERIFIED",
}, null, 2));
