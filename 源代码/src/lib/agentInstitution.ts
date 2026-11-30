import type { AgentReadingOrigin } from "./agentReadingActions.ts";
import type { SideraNormalizedCandidateDraft, SideraResearchSearchSnapshot } from "./sideraInstitution.ts";

export type InstitutionContext = { institutionId: "whu" };
export type InstitutionConversationScope = { databaseDir: string; projectId: string; conversationId: string };
export type InstitutionTaskOwner = InstitutionConversationScope & { sessionId: string; messageId: string; epoch: number; revision: number };
export type InstitutionAbstractEvidence = {
  id: string; searchId: string; generation: number; query: string; capturedAtMs: number; contentSha256: string;
  candidate: SideraNormalizedCandidateDraft; truth: SideraResearchSearchSnapshot["truth"];
  readingRoute?: { path: string; parameters: Record<string, string> } | null;
};
export type InstitutionAcquisitionHandoff = {
  nonce: number; origin: AgentReadingOrigin; owner: InstitutionConversationScope;
  snapshot: SideraResearchSearchSnapshot; candidate: SideraNormalizedCandidateDraft; evidenceId?: string;
};

export function institutionOwnerMatches(owner: InstitutionConversationScope | null | undefined, scope: InstitutionConversationScope) {
  const normalize = (s: string) => s.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return Boolean(owner && normalize(owner.databaseDir) === normalize(scope.databaseDir)
    && owner.projectId === scope.projectId && owner.conversationId === scope.conversationId);
}

/** Only the explicitly selected online source is sticky. Drafts/document scopes
 * remain owned by the existing conversation/composer mechanisms. No persistence. */
export class AgentInstitutionSourceSelection {
  private workspace = "";
  private conversation: string | null = null;
  private selected = new Map<string, boolean>();
  select(workspace: string, conversation: string | null, online: boolean) {
    if (workspace !== this.workspace) {
      this.workspace = workspace; this.conversation = conversation; this.selected.clear(); return false;
    }
    if (conversation === this.conversation) return online;
    if (this.conversation) this.selected.set(this.conversation, online);
    else if (conversation && online) this.selected.set(conversation, true); // first session adopts explicit selection
    this.conversation = conversation;
    return conversation ? this.selected.get(conversation) === true : false;
  }
}

export function onlineSourceNeedsDraftConfirmation(draft: string, kind?: string | null) {
  return Boolean(draft.trim() && kind && kind !== "institution");
}

/** A historical reference is a one-record saved snapshot, not a live search. */
export function institutionEvidenceSnapshot(evidence: InstitutionAbstractEvidence): SideraResearchSearchSnapshot {
  return {
    taskId: evidence.searchId, epoch: evidence.generation, sequence: 0,
    request: { institutionId: "whu", connectorIds: ["whu-academic-discovery-v2"], query: evidence.query,
      filters: { recordKinds: ["journal-article", "conference-paper", "thesis"], fullTextOnly: false },
      cursor: null, pageSize: 40, maxPages: 20, timeoutMs: 90_000, resultLimit: evidence.truth.resultLimit },
    status: "partial", candidates: [structuredClone(evidence.candidate)], sourceReports: [], truth: { ...evidence.truth },
    code: "SIDERA_SAVED_ABSTRACT_SNAPSHOT", message: "历史摘要快照，不是本次重新检索",
    startedAtMs: evidence.capturedAtMs, updatedAtMs: evidence.capturedAtMs, finishedAtMs: evidence.capturedAtMs,
  };
}
