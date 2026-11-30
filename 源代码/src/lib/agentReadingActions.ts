import type { AgentResearchContext } from "./agentResearchWorkspace.ts";
import type { SideraReadingContextScope } from "./documentReaderContract.ts";

export type AgentReadingAction = "translate-selection" | "explain-selection" | "summarize-page" | "ask-saved-evidence";
export type AgentReadingOrigin = {
  workspaceKey: string;
  conversationId: string | null;
  workspaceEpoch: number;
  conversationRevision: number;
};
export type AgentReadingDraftIntent = {
  nonce: number;
  origin: AgentReadingOrigin;
  action: AgentReadingAction;
  context: AgentResearchContext & { kind: "document" };
  suggestedPrompt: string;
};

const prompts: Record<AgentReadingAction, string> = {
  "ask-saved-evidence": "仅依据这段原文，解释其主要观点及依据；缺少上下文请明确说明。请引用本轮实际读取并核验的原文位置，不将已保存记录当作本轮已读取证据。",
  "translate-selection": "请仅根据当前选段，将其译为简体中文，保留术语、公式和限定条件，不补充段外内容。请引用本轮实际读取的原文位置。",
  "explain-selection": "请仅依据当前选段，解释其中实际涉及的概念、步骤或论证，按内容组织，不必凑齐类别。原文只描述流程时就解释步骤及关系，不补出原文未给出的论证。区分原文陈述与帮助理解的解释或推断，并明确标注后者，不把使用情况或步骤描述当作原文已经证明的效果或因果结论。缺少上下文时说明，不补猜段外前提或整篇结论。请引用本轮实际读取的原文位置。",
  "summarize-page": "请仅总结当前页的主要观点、方法或结果，区分原文事实与推断，不扩大到整篇论文。请引用本轮实际读取的原文位置。",
};

export function readingOriginsEqual(left: AgentReadingOrigin, right: AgentReadingOrigin) {
  return left.workspaceKey === right.workspaceKey && left.conversationId === right.conversationId
    && left.workspaceEpoch === right.workspaceEpoch && left.conversationRevision === right.conversationRevision;
}

export function createAgentReadingDraftIntent(action: AgentReadingAction, scope: SideraReadingContextScope,
  title: string, origin: AgentReadingOrigin, nonce: number): AgentReadingDraftIntent {
  const selected = action !== "summarize-page";
  if (!prompts[action] || !scope.paperId || !scope.documentVersionId || !Number.isInteger(scope.pageIndex)
    || scope.pageIndex! < 0 || scope.kind !== (selected ? "selected-anchor" : "current-page")
    || (selected && (!scope.anchor || scope.anchor.documentVersionId !== scope.documentVersionId
      || scope.anchor.pageIndex !== scope.pageIndex))) throw new Error("阅读操作范围无效，请重新选择原文。");
  const readingContext = structuredClone(scope);
  return {
    nonce, action, origin: { ...origin }, suggestedPrompt: prompts[action],
    context: { kind: "document", workspaceKey: origin.workspaceKey, readingContext,
      label: `${selected ? "选区" : "当前页"} · 第 ${scope.pageIndex! + 1} 页 · ${title}` },
  };
}

export function isAgentReadingDraftCurrent(intent: AgentReadingDraftIntent, origin: AgentReadingOrigin) {
  return readingOriginsEqual(intent.origin, origin) && intent.context.workspaceKey === origin.workspaceKey;
}

/** Pure decision used by the live composer: a nonempty draft never changes its scope. */
export function receiveAgentReadingDraft(draft: string, intent: AgentReadingDraftIntent,
  origin: AgentReadingOrigin, consumedNonce: number): "ignore" | "confirm" | "apply" {
  if (!isAgentReadingDraftCurrent(intent, origin) || intent.nonce <= consumedNonce) return "ignore";
  return draft.trim() ? "confirm" : "apply";
}

export function acceptAgentReadingDraft(intent: AgentReadingDraftIntent, origin: AgentReadingOrigin) {
  if (!isAgentReadingDraftCurrent(intent, origin)) return null;
  return { draft: intent.suggestedPrompt, context: structuredClone(intent.context) };
}
