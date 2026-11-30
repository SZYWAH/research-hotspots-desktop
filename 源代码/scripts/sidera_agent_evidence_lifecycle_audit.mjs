import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate as nextTick } from "node:timers/promises";
import { describeSideraPiError, isSideraPiTurnErrorCurrent } from "../src/lib/sideraPi.ts";
import { PiConversationRuntimes } from "../src/lib/piConversationRuntime.ts";

process.env.SIDERA_PI_TOOL_NONCE = "lifecycle-mock-nonce";
const { default: register, waitForBridge, RAG_BRIDGE_TIMEOUT_MS } = await import("../src-tauri/resources/sidera_pi_paper_tools.ts");
const tools = new Map();
register({ registerTool(tool) { tools.set(tool.name, tool); } });
const checks = [];
const check = async (name, body) => { await body(); checks.push(name); };

async function fakeClock(body) {
  const originalSet = globalThis.setTimeout, originalClear = globalThis.clearTimeout;
  const timers = new Map(); let id = 0;
  globalThis.setTimeout = (callback, milliseconds) => {
    const key = ++id; timers.set(key, { callback, milliseconds }); return key;
  };
  globalThis.clearTimeout = (key) => timers.delete(key);
  try { await body(timers); } finally {
    globalThis.setTimeout = originalSet; globalThis.clearTimeout = originalClear;
    assert.equal(timers.size, 0, "all bridge timers must be released");
  }
}

function trackedController() {
  const controller = new AbortController(), listeners = new Set();
  const add = controller.signal.addEventListener.bind(controller.signal);
  const remove = controller.signal.removeEventListener.bind(controller.signal);
  controller.signal.addEventListener = (type, listener, options) => {
    if (type === "abort") listeners.add(listener); add(type, listener, options);
  };
  controller.signal.removeEventListener = (type, listener, options) => {
    if (type === "abort") listeners.delete(listener); remove(type, listener, options);
  };
  return { controller, listeners };
}

await check("actual-extension-structured-soft-overflow-remains-recoverable", async () => {
  await fakeClock(async () => {
    const { controller, listeners } = trackedController();
    const result = await tools.get("sidera_search_local_papers").execute("search4", { query: "spin" }, controller.signal, null,
      { ui: { editor(title, data) {
        assert.equal(title, "SIDERA_TOOL_BRIDGE_V1:lifecycle-mock-nonce");
        const request = JSON.parse(data); assert.equal(request.toolCallId, "search4");
        return Promise.resolve(JSON.stringify({ ok: true, result: {
          status: "search-budget-exhausted", recoverable: true, candidateIds: ["paper1"],
          remainingBudget: { search: 0, read: 2, finalize: 1, overview: 1, total: 4 },
        } }));
      } } });
    assert.equal(result.details.result.recoverable, true);
    assert.equal(result.details.result.remainingBudget.finalize, 1);
    assert.equal(listeners.size, 0);
  });
});

await check("actual-extension-stop-breaks-unresolved-editor-and-releases-listener", async () => {
  await fakeClock(async () => {
    const { controller, listeners } = trackedController();
    const promise = waitForBridge(() => new Promise(() => {}), controller.signal, RAG_BRIDGE_TIMEOUT_MS);
    const rejected = assert.rejects(promise, /SIDERA_TOOL_BRIDGE_ABORTED/);
    controller.abort(); await rejected; assert.equal(listeners.size, 0);
  });
});

await check("actual-extension-65-second-fallback-cleans-timeout-and-listener", async () => {
  await fakeClock(async (timers) => {
    const { controller, listeners } = trackedController();
    const pending = tools.get("sidera_get_papers_by_ids").execute("read", { paperIds: ["paper1"] }, controller.signal, null,
      { ui: { editor: () => new Promise(() => {}) } });
    const rejected = assert.rejects(pending, /SIDERA_PI_LOCAL_TOOL_TIMEOUT/);
    assert.equal([...timers.values()][0].milliseconds, 65_000);
    [...timers.values()][0].callback(); await rejected; assert.equal(listeners.size, 0);
  });
});

await check("human-approval-tools-have-no-evidence-timeout", async () => {
  await fakeClock(async (timers) => {
    const { controller, listeners } = trackedController();
    const pending = tools.get("sidera_run_shell").execute("approval", { command: "mock-no-execution" }, controller.signal, null,
      { ui: { editor: () => new Promise(() => {}) } });
    assert.equal(timers.size, 0);
    const rejected = assert.rejects(pending, /SIDERA_TOOL_BRIDGE_ABORTED/);
    controller.abort(); await rejected; assert.equal(listeners.size, 0);
  });
});

await check("late-editor-rejection-is-observed-not-unhandled", async () => {
  let lateReject, unhandled = 0;
  const listener = () => unhandled++;
  process.on("unhandledRejection", listener);
  try {
    await fakeClock(async () => {
      const controller = new AbortController();
      const pending = waitForBridge(() => new Promise((_resolve, reject) => { lateReject = reject; }), controller.signal, 65_000);
      const rejected = assert.rejects(pending, /ABORTED/); controller.abort(); await rejected;
      lateReject(new Error("late old response")); await nextTick();
      assert.equal(unhandled, 0);
    });
  } finally { process.off("unhandledRejection", listener); }
});

await check("pre-aborted-request-never-opens-editor", async () => {
  const controller = new AbortController(); controller.abort(); let opened = false;
  await assert.rejects(waitForBridge(() => { opened = true; return Promise.resolve("unused"); }, controller.signal), /ABORTED/);
  assert.equal(opened, false);
});

await check("failed-admitted-tool-retains-remaining-budget-in-model-error", async () => {
  await fakeClock(async () => {
    await assert.rejects(tools.get("sidera_get_papers_by_ids").execute("read", { paperIds: ["unread"] }, new AbortController().signal, null,
      { ui: { editor: () => Promise.resolve(JSON.stringify({ ok: false, error: "SIDERA_RAG_EVIDENCE_NOT_SEARCHED",
        remainingBudget: { search: 0, read: 1, finalize: 1, total: 3 } })) } }),
      /SIDERA_RAG_EVIDENCE_NOT_SEARCHED.*"finalize":1/);
  });
});

await check("production-frontend-turn-fencing-and-safe-errors", () => {
  const active = { sessionId: "s", messageId: "new", revision: 4 };
  assert.equal(isSideraPiTurnErrorCurrent({ sessionId: "s", messageId: "old", revision: 3 }, active), false);
  assert.equal(isSideraPiTurnErrorCurrent({ sessionId: "s", messageId: "new", revision: 3 }, active), false);
  assert.equal(isSideraPiTurnErrorCurrent({ sessionId: "other", messageId: "new", revision: 4 }, active), false);
  assert.equal(isSideraPiTurnErrorCurrent({ sessionId: "s", messageId: "new", revision: 4 }, active), true);
  assert.equal(isSideraPiTurnErrorCurrent({ sessionId: "s", revision: 4 }, active), true);
  assert.equal(isSideraPiTurnErrorCurrent({ messageId: "old", revision: 3 }, null), false);
  assert.match(describeSideraPiError("SIDERA_PI_LOCAL_TOOL_TIMEOUT"), /本地.*60 秒/);
  assert.doesNotMatch(describeSideraPiError("SIDERA_PI_LOCAL_TOOL_TIMEOUT"), /检查网络/);
  assert.match(describeSideraPiError("SIDERA_PI_TURN_TIMEOUT"), /180 秒/);
  assert.match(describeSideraPiError("SIDERA_RAG_SEARCH_REJECTION_LIMIT_EXCEEDED"), /连续三次/);
  assert.match(describeSideraPiError("SIDERA_PI_TURN_ALREADY_ACTIVE"), /其他会话可以正常切换和使用/);
  assert.doesNotMatch(describeSideraPiError("SIDERA_PI_SESSION_OWNER_MISMATCH"), /检测 Agent/);
});

await check("production-ui-cleanup-manual-refill-and-interrupted-recovery-wiring", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../src/components/AgentDualBackgroundPage.tsx", import.meta.url), "utf8");
  const store = readFileSync(new URL("../src-tauri/src/sidera_conversations.rs", import.meta.url), "utf8");
  assert.match(app, /piRuntimesRef\.current\.accept\(event\)/);
  assert.match(app, /syncPiConversationRuntime\(entry\)/);
  assert.match(app, /checkpointPiTurn\(messageId, terminal/);
  const runtimes = new PiConversationRuntimes();
  const entry = runtimes.ensure({ workspaceKey: "w", databaseDir: "D:/fixture", projectId: "p", conversationId: "a" },
    { id: "a", projectId: "p" }, []);
  runtimes.begin(entry, { id: "current", assistant: { status: "streaming", markdown: "partial", toolStage: "reading",
    entityRefs: [{ entityId: "not-finalized" }], citationStatus: "verified" } });
  runtimes.accept({ type: "turn-start", sequence: 1, sessionId: "a", messageId: "current", revision: 4 });
  assert.equal(runtimes.accept({ type: "runtime-error", sequence: 2, sessionId: "a", messageId: "old", revision: 3,
    code: "stale", message: "must be ignored" }), undefined);
  runtimes.accept({ type: "runtime-error", sequence: 3, sessionId: "a", messageId: "current", revision: 4,
    code: "fixture", message: "failed owned turn" });
  assert.equal(entry.active, null);
  assert.equal(entry.turns[0].assistant.status, "failed");
  assert.equal(entry.turns[0].assistant.toolStage, undefined);
  assert.deepEqual(entry.turns[0].assistant.entityRefs, []);
  assert.equal(entry.turns[0].assistant.citationStatus, undefined);
  assert.equal(entry.turns[0].assistant.evidenceGateStatus, "invalid");
  assert.match(page, /summarizing-existing-evidence.*正在整理已取得证据/);
  assert.match(page, /setDraft\(turn\.userText\)/); assert.match(page, /仅填回问题，请确认当前研究范围后手动发送/);
  assert.match(store, /mark_interrupted/);
});

console.log(JSON.stringify({ status: "PASS", groups: checks.length, checks,
  method: "production-extension-and-frontend-functions-with-controlled-promises-and-clock",
  realModel: "NOT RUN", nativeAcceptance: "UNVERIFIED", gpu: "NOT RUN" }, null, 2));
