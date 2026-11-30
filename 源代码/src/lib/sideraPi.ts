import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type SideraPiSessionInfo = {
  sessionId: string;
  processEpoch?: number;
  provider: string;
  model: string;
  packageVersion: string;
};

export type SideraPiRuntimeStatus = {
  supportsBackgroundSessions?: boolean;
  phase: "idle" | "ready" | "generating" | "error";
  sessionId?: string;
  provider?: string;
  model?: string;
  activeMessageId?: string;
  revision: number;
  processAlive: boolean;
  outputBytes: number;
  stderrBytes: number;
  lastErrorCode?: string;
};

export type PiUsage = {
  inputTokens?: number;
  outputTokens?: number;
  cacheRead?: number;
  cacheWrite?: number;
  cost?: number;
};

export type SideraCacheRetention = "auto" | "long";

export type SideraSessionStats = {
  sessionFile?: string;
  sessionId: string;
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  toolResults: number;
  totalMessages: number;
  tokens: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
  cost: number;
  contextUsage?: {
    tokens?: number;
    contextWindow?: number;
    percent?: number;
  };
};

export type SideraToolApprovalRequest = {
  approvalId: string;
  sessionId: string;
  messageId: string;
  toolCallId: string;
  tool: string;
  summary: string;
  target?: string;
  command?: string;
  diffPreview?: string;
  parameterHash: string;
};

export type SideraPiToolStage =
  | "reading-library-overview"
  | "searching-local-papers"
  | "searching-institution-papers"
  | "awaiting-institution-auth"
  | "reading-institution-abstracts"
  | "verifying-institution-evidence"
  | "summarizing-existing-evidence"
  | "reading-evidence"
  | "synthesizing"
  | "reading-files"
  | "reading-web"
  | "awaiting-tool-approval"
  | "using-tools";

export type SideraEvidenceGateStatus =
  | "undecided"
  | "retrieving"
  | "overview-ready"
  | "evidence-verified"
  | "no-results"
  | "invalid";

export type SideraPiRetrievalMode = "hybrid-e5-like" | "lexical-fallback" | "institution-abstract";

type SideraPiEventBase = {
  sequence: number;
  revision: number;
  sessionId?: string;
  conversationId?: string;
  projectId?: string;
  databaseDir?: string;
  processEpoch?: number;
};

export type SideraPiEvent = SideraPiEventBase & (
  | { type: "session-ready"; sessionId: string; provider: string; model: string }
  | { type: "turn-start"; sessionId: string; messageId: string }
  | { type: "assistant-delta"; sessionId: string; messageId: string; delta: string }
  | { type: "assistant-replace"; sessionId: string; messageId: string; markdown: string }
  | { type: "tool-stage"; sessionId: string; messageId: string; stage: SideraPiToolStage }
  | { type: "tool-approval-requested"; request: SideraToolApprovalRequest }
  | { type: "tool-approval-resolved"; approvalId: string; decision: "approved" | "rejected" }
  | {
      type: "turn-complete";
      sessionId: string;
      messageId: string;
      usage?: PiUsage;
      entityRefs: import("./sideraFocus").SideraAnswerEntityReference[];
      retrievalMode?: SideraPiRetrievalMode;
      citationStatus?: "verified" | "unverified";
      evidenceGateStatus?: SideraEvidenceGateStatus;
    }
  | { type: "turn-cancelled"; sessionId: string; messageId: string }
  | { type: "runtime-error"; sessionId?: string; messageId?: string; code: string; message: string }
);

export type SideraPiStartSessionInput = {
  projectId: string;
  conversationId: string;
  databaseDir: string;
  provider: "deepseek" | "openai-compatible";
  baseUrl: string;
  model: string;
  useEnvKey: boolean;
  cacheRetention: SideraCacheRetention;
};

function requireDesktop() {
  if (!isTauri()) {
    throw new Error("Pi 会话仅可在 Sidera 桌面版中使用。");
  }
}

export async function startSideraPiSession(input: SideraPiStartSessionInput) {
  requireDesktop();
  return invoke<SideraPiSessionInfo>("sidera_pi_start_session", { input });
}

export type SideraPiSessionOwner = { databaseDir: string; projectId: string; processEpoch?: number };

export async function submitSideraPiPrompt(input: {
  sessionId: string;
  messageId: string;
  prompt: string;
  readingContext?: import("./documentReaderContract").SideraReadingContextScope;
  researchContext?: import("./agentResearchWorkspace").PaperResearchContext;
  institutionContext?: import("./agentInstitution").InstitutionContext;
}, owner?: SideraPiSessionOwner) {
  requireDesktop();
  await invoke("sidera_pi_submit_prompt", { input, owner });
}

export async function abortSideraPiTurn(input: {
  sessionId: string;
  messageId: string;
}) {
  requireDesktop();
  await invoke("sidera_pi_abort_turn", { input });
}

export async function getSideraPiStatus(sessionId?: string) {
  requireDesktop();
  return invoke<SideraPiRuntimeStatus>("sidera_pi_get_status", { sessionId });
}

export async function getSideraPiSessionStats(sessionId?: string) {
  requireDesktop();
  return invoke<SideraSessionStats>("sidera_pi_get_session_stats", { sessionId });
}

export async function decideSideraToolApproval(input: {
  approvalId: string;
  decision: "approved" | "rejected";
}) {
  requireDesktop();
  await invoke("sidera_pi_decide_tool_approval", { input });
}

export async function stopSideraPiSession(sessionId?: string, owner?: SideraPiSessionOwner) {
  if (!isTauri()) return;
  await invoke("sidera_pi_stop_session", { sessionId, owner });
}

export async function listenSideraPiEvents(
  handler: (event: SideraPiEvent) => void,
): Promise<UnlistenFn> {
  requireDesktop();
  return listen<SideraPiEvent>("sidera-pi-event", ({ payload }) => handler(payload));
}

const safePiErrorMessages: Record<string, string> = {
  SIDERA_PI_TURN_ALREADY_ACTIVE: "当前会话仍在处理上一轮或停止收尾，请等待完成后再发送；其他会话可以正常切换和使用。",
  SIDERA_PI_TURN_CANCELLED: "本次问题已取消，不会继续发送或自动重试。",
  SIDERA_PI_SESSION_OWNER_MISMATCH: "本次操作不属于当前库、项目或工作进程，已拒绝交接；未停止其他会话。",
  SIDERA_CONVERSATION_TURN_OWNER_MISMATCH: "该条回答不属于目标会话，已拒绝保存到另一会话；原记录保留。",
  SIDERA_RESEARCH_SEARCH_AUTH_CANCELLED: "本次机构认证已取消，当前问题结束；登录与已有摘要保留，不会自动重新发送。",
  SIDERA_INSTITUTION_AUTH_HANDOFF_TARGET_UNAVAILABLE: "登录后的官方落地页未能核实，未转交旧认证地址；当前问题已结束。",
  SIDERA_INSTITUTION_AUTH_PARENT_MISSING: "登录已完成，但绑定的机构检索页面不存在；当前问题已结束，登录保留。",
  SIDERA_INSTITUTION_AUTH_PARENT_NAVIGATE_FAILED: "登录后的机构检索页面导航失败；当前问题已结束，登录保留。",
  SIDERA_INSTITUTION_AUTH_PARENT_REPLACED: "登录后的绑定检索页面已被替换；当前问题已结束，未恢复旧任务。",
  SIDERA_INSTITUTION_AUTH_PARENT_LOAD_TIMEOUT: "登录后的机构检索页面加载超时；当前问题已结束。这不表示账号、密码或模型连接异常。",
  SIDERA_INSTITUTION_AUTH_PARENT_VERIFY_TIMEOUT: "登录已确认，但机构检索页面的可用性核对超时；当前问题已结束，登录与摘要保留。",
  SIDERA_INSTITUTION_AUTH_PARENT_FAILED: "登录后的机构页面返回服务错误；当前问题已结束，登录与摘要保留。",
  SIDERA_INSTITUTION_AGENT_BUSY: "机构检索正在处理另一项任务。本轮已结束；未取消其他任务，可在其结束后手动重新发送。",
  SIDERA_PI_INSTITUTION_TOOL_TIMEOUT: "武大在线检索请求超时，本轮已结束；已有摘要仍保留。这不是模型连接状态异常。",
  SIDERA_PI_INSTITUTION_TURN_TIMEOUT: "武大在线问答超过本轮有效运行期限，已停止；未自动重试。",
  SIDERA_INSTITUTION_AGENT_EVIDENCE_INSUFFICIENT: "本轮没有可核验的已读取摘要，不能据此生成研究结论；未读取全文或扩大来源。",
  SIDERA_INSTITUTION_AGENT_REFERENCE_NOT_READ: "模型引用了本轮未读取的摘要，已拒绝该引用并结束本轮。",
  SIDERA_INSTITUTION_AGENT_SNAPSHOT_STALE: "本次摘要快照不可用或不属于当前会话；未改用最新搜索结果。",
  SIDERA_INSTITUTION_AGENT_OWNER_MISMATCH: "在线任务与当前库、项目或会话不一致，已拒绝交接。",
  SIDERA_RESEARCH_SCOPE_CONFLICT: "本轮只能使用一个研究范围，请重新选择。",
  SIDERA_RESEARCH_SCOPE_INVALID: "研究范围无效，请重新选择热点或论文。",
  SIDERA_RESEARCH_SCOPE_STALE: "研究范围或结果快照已变化，请重新选择后提问。",
  SIDERA_RESEARCH_SCOPE_INCOMPLETE: "该热点成员不完整，当前不会扩大到其他论文检索。",
  SIDERA_RESEARCH_SCOPE_READ_FAILED: "无法核实研究范围，请重新载入后提问。",
  SIDERA_RESEARCH_SCOPE_VIOLATION: "已拒绝超出本轮研究范围的工具调用或证据。",
  SIDERA_RAG_EVIDENCE_ID_LIMIT_EXCEEDED: "本轮已达到六篇论文的证据读取上限，请另起一轮继续。",
  SIDERA_RESEARCH_SEARCH_FAILED: "范围内检索失败；不会改为全库检索，请重试。",
  SIDERA_PI_CREDENTIAL_REQUIRED: "尚未配置模型凭据，请先在设置中保存 API Key。",
  SIDERA_PI_MODEL_REQUIRED: "尚未配置模型 ID，请先打开设置。",
  SIDERA_PI_ENDPOINT_INVALID: "模型服务地址无效，请检查设置中的 Base URL。",
  SIDERA_PI_PROVIDER_UNSUPPORTED: "当前模型 Provider 暂不受 Pi 会话支持。",
  SIDERA_PI_PACKAGE_NOT_FOUND: "未找到固定版本的 Pi 运行依赖。",
  SIDERA_PI_PACKAGE_VERSION_MISMATCH: "Pi 运行依赖版本与 Sidera 锁定版本不一致。",
  SIDERA_PI_NODE_NOT_FOUND: "未找到 Node.js，Pi 运行时无法启动。",
  SIDERA_PI_NODE_UNAVAILABLE: "Node.js 当前不可用，Pi 运行时无法启动。",
  SIDERA_PI_EXTENSION_INVALID: "Pi 工具扩展资源不完整，请修复开发版构建。",
  SIDERA_PI_PROCESS_START_FAILED: "Pi 运行进程启动失败，请确认 Node.js 可用。",
  SIDERA_PI_PROCESS_EXITED: "Pi 进程意外退出；问题没有被自动重放。",
  SIDERA_PI_PROVIDER_ERROR: "模型服务未能完成本轮回答。",
  SIDERA_PI_LONG_CACHE_UNSUPPORTED: "当前模型服务不支持长缓存，请在设置中切换为兼容模式后重新发送。本轮未自动重试。",
  SIDERA_PI_RPC_COMMAND_FAILED: "Pi 未能接受本轮请求。",
  SIDERA_PI_LOCAL_TOOL_TIMEOUT: "本地证据工具等待超过 60 秒，本轮已结束；这不是模型网络超时。可确认当前范围后重新填入问题。",
  SIDERA_PI_TURN_TIMEOUT: "本轮证据问答超过 180 秒期限，已停止且未自动重试。",
  SIDERA_PI_TOOL_QUEUE_FULL: "本地工具待处理队列已满，本轮已停止。",
  SIDERA_PI_TOOL_RESPONSE_FAILED: "本地工具响应未能送达模型，本轮已停止。",
  SIDERA_PI_TOOL_RESPONSE_MISSING: "模型提前结束，但本地工具尚未完成响应，本轮证据未被标记为有效答案。",
  SIDERA_PI_LOCAL_TOOL_FAILED: "本地证据工具执行异常，本轮已结束。",
  SIDERA_PI_TOOL_REQUEST_DUPLICATE: "模型重复请求同一工具调用，本轮已停止。",
  SIDERA_RAG_SEARCH_REJECTION_LIMIT_EXCEEDED: "检索额度耗尽后，模型仍连续三次请求新增检索，本轮已明确结束。",
  SIDERA_RAG_TOOL_CALL_LIMIT_EXCEEDED: "本轮已达到七次受理工具调用上限，生成已停止。",
  SIDERA_PI_OUTPUT_LIMIT_EXCEEDED: "本轮输出超过安全上限，生成已停止。",
  SIDERA_PI_TOOL_EVENT_BLOCKED: "Pi 尝试调用本阶段禁用的工具，生成已停止。",
  SIDERA_TOOL_APPROVAL_EXPIRED: "该工具审批已经失效，没有执行操作。",
  SIDERA_TOOL_REJECTED_BY_USER: "工具操作已拒绝。",
  SIDERA_PI_CACHE_RETENTION_INVALID: "缓存策略无效，请重新保存模型设置。",
  SIDERA_RAG_DATABASE_NOT_FOUND: "本地论文库不可用，请检查数据库设置。",
  SIDERA_RAG_TOOL_LIMIT_EXCEEDED: "本轮证据读取或核验调用超过安全上限，生成已停止。",
  SIDERA_DOCUMENT_AGENT_SEGMENT_LIMIT_EXCEEDED: "本轮文档读取触发了片段数量限制；这不是 Agent 连接异常。请确认开发版已更新后，再准备问题。",
  SIDERA_DOCUMENT_AGENT_TEXT_LIMIT_EXCEEDED: "本轮文档读取达到文字预算，未读取的部分不能作为证据；这不是 Agent 连接异常。",
  SIDERA_DOCUMENT_AGENT_READ_INPUT_INVALID: "文档读取请求没有有效片段，未执行读取。",
  SIDERA_DOCUMENT_AGENT_SEGMENT_NOT_SEARCHED: "文档读取请求包含本轮尚未检索到的片段，未扩大阅读范围。",
  SIDERA_DOCUMENT_AGENT_REFERENCE_NOT_READ: "引用核验失败：引用包含未成功读取、重复或无效的文档片段。",
  SIDERA_DOCUMENT_AGENT_SCOPE_VIOLATION: "文档问答范围与论文、版本或页码不一致，未读取其他范围。请重新准备当前阅读问题。",
  SIDERA_CONVERSATION_DATABASE_DIR_REQUIRED: "尚未设置论文库目录，请先打开设置。",
  SIDERA_CONVERSATION_DATABASE_DIR_NOT_FOUND: "论文库目录不存在，请在设置中重新选择。",
  SIDERA_CONVERSATION_SCHEMA_TOO_NEW: "会话库版本高于当前程序支持范围，未进行自动修改。",
  SIDERA_CONVERSATION_SCHEMA_INCOMPATIBLE: "会话库结构不兼容，未进行破坏性自动恢复。请在设置中运行“检测 Agent”。",
  SIDERA_CONVERSATION_STORE_FAILED: "会话存储暂不可用，请在设置中运行“检测 Agent”。",
};

export function isSideraPiTurnErrorCurrent(
  event: { sessionId?: string; messageId?: string; revision: number },
  active: { sessionId: string; messageId: string; revision: number } | null,
) {
  if (!active) return !event.messageId;
  return (!event.sessionId || event.sessionId === active.sessionId)
    && (!event.messageId || event.messageId === active.messageId)
    && (active.revision === 0 || event.revision === active.revision);
}

export function describeSideraPiError(error: unknown) {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const code = Object.keys(safePiErrorMessages).find((candidate) => raw.includes(candidate));
  if (code) return safePiErrorMessages[code];
  const institutionCode = raw.match(/\bSIDERA_(?:INSTITUTION|RESEARCH_SEARCH|WHU)_[A-Z0-9_]+\b/)?.[0];
  if (institutionCode) {
    if (/AUTH|SESSION_NOT_READY|SESSION_UNINITIALIZED/.test(institutionCode)) return `机构登录或访问能力尚未就绪（${institutionCode}）。本轮已结束；请手动完成官方登录后再发送，不会自动清除登录或重新提问。`;
    if (/TIMEOUT/.test(institutionCode)) return `机构检索超时（${institutionCode}），本轮已结束；已有摘要保留，未自动重试。`;
    return `机构摘要检索或引用核对失败（${institutionCode}）；已有结果保留，未扩大来源或自动重试。`;
  }
  const documentCode = raw.match(/\bSIDERA_DOCUMENT_[A-Z0-9_]+\b/)?.[0];
  if (documentCode) {
    return `文档阅读或证据核验失败（${documentCode}），请检查当前论文版本与阅读范围；这不表示 Agent 连接异常。`;
  }
  if (/network|fetch|connect|timeout|ECONN|HTTP/i.test(raw)) {
    return "模型服务连接失败，请检查网络、Base URL 和模型状态。";
  }
  if (raw.trim().startsWith("SIDERA_")) {
    const safeCode = raw.trim().split(":", 1)[0];
    return `Agent 本地运行失败（${safeCode}），请在设置中运行“检测 Agent”。`;
  }
  return raw.trim() || "Pi 会话发生未知错误。";
}
