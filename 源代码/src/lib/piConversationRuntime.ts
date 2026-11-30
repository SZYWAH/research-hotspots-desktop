import type { AgentResearchContext } from "./agentResearchWorkspace";
import type { SideraConversationSummary } from "./sideraConversations";
import type { SideraConversationTurn } from "./sideraFocus";
import type { SideraPiEvent, SideraPiSessionInfo, SideraSessionStats, SideraToolApprovalRequest } from "./sideraPi";

export type PiConversationOwner = {
  workspaceKey: string;
  databaseDir: string;
  projectId: string;
  conversationId: string;
};
export type PiConversationActivity = "generating" | "awaiting-approval" | "awaiting-auth" | "complete" | "cancelled" | "failed";
export type PiConversationRuntime = {
  owner: PiConversationOwner;
  conversation: SideraConversationSummary;
  turns: SideraConversationTurn[];
  session: SideraPiSessionInfo | null;
  active: { sessionId: string; messageId: string; revision: number } | null;
  error: string;
  approval: SideraToolApprovalRequest | null;
  stats: SideraSessionStats | null;
  researchContext: AgentResearchContext | null;
  activity?: PiConversationActivity;
  sequence: number;
  generation: number;
};
const libraryIdentity = (path: string) => path.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const ownerKey = (owner: PiConversationOwner) => JSON.stringify([owner.workspaceKey, owner.conversationId]);

/** Check numbering, not whether the cited passage proves the prose claim. */
export function answerCitationMarkersMatch(markdown: string,
  references: readonly { citationIndex?: number; mentionOrder: number }[]) {
  if (!references.length) return true; // Direct, non-evidence answers are unaffected.
  const indexes = new Set<number>();
  for (const reference of references) {
    const index = reference.citationIndex ?? reference.mentionOrder + 1;
    if (!Number.isSafeInteger(index) || index < 1 || indexes.has(index)) return false;
    indexes.add(index);
  }
  let fence = "", fenceLength = 0;
  const proseLines: string[] = [];
  for (const line of markdown.split("\n")) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) { fence = marker[0]; fenceLength = marker.length; }
      else if (marker[0] === fence && marker.length >= fenceLength) fence = "";
      continue;
    }
    if (!fence) proseLines.push(line);
  }
  const prose = proseLines.join("\n")
    .replace(/(`+)[\s\S]*?\1(?!`)/g, " ")
    .replace(/!?\[[^\]\n]*\]\([^\n)]*\)/g, " ")
    .replace(/^ {0,3}\[[^\]\n]*\]:.*$/gm, " ");
  for (const match of prose.matchAll(/\[\[(\d+)\]\]|\[(\d+)\]/g)) {
    let escapes = 0;
    for (let i = match.index! - 1; i >= 0 && prose[i] === "\\"; i--) escapes++;
    if (escapes % 2) continue;
    // A bare identifier[9] is an index expression, not an explicit citation.
    if (match[2] && /[A-Za-z0-9_]/.test(prose[match.index! - 1] ?? "")) continue;
    if (!indexes.has(Number(match[1] ?? match[2]))) return false;
  }
  return true;
}

/** Runtime ownership is independent of the conversation currently on screen. */
export class PiConversationRuntimes {
  private entries = new Map<string, PiConversationRuntime>();

  ensure(owner: PiConversationOwner, conversation: SideraConversationSummary, turns: SideraConversationTurn[]) {
    const key = ownerKey(owner);
    const old = this.entries.get(key);
    if (old) {
      old.conversation = conversation;
      return old; // A late database snapshot must not replace live/background deltas.
    }
    const entry: PiConversationRuntime = {
      owner: { ...owner }, conversation, turns, session: null, active: null,
      error: "", approval: null, stats: null, researchContext: null, sequence: 0, generation: 0,
    };
    this.entries.set(key, entry);
    return entry;
  }

  values() { return [...this.entries.values()]; }
  clear() { this.entries.clear(); }
  get(workspaceKey: string, conversationId: string) {
    return this.entries.get(JSON.stringify([workspaceKey, conversationId]));
  }
  has(entry: PiConversationRuntime) { return this.entries.get(ownerKey(entry.owner)) === entry; }
  remove(entry: PiConversationRuntime) { this.entries.delete(ownerKey(entry.owner)); }
  forMessage(messageId: string) { return this.values().find(entry => entry.turns.some(turn => turn.id === messageId)); }

  begin(entry: PiConversationRuntime, turn: SideraConversationTurn) {
    if (!this.has(entry) || entry.active) throw new Error("SIDERA_PI_TURN_ALREADY_ACTIVE");
    entry.turns = [...entry.turns, turn];
    entry.active = { sessionId: entry.owner.conversationId, messageId: turn.id, revision: 0 };
    entry.session = null;
    entry.generation += 1;
    entry.activity = "generating";
    entry.error = "";
    entry.approval = null;
  }

  update(messageId: string, updater: (turn: SideraConversationTurn) => SideraConversationTurn) {
    const entry = this.forMessage(messageId);
    if (!entry) return undefined;
    entry.turns = entry.turns.map(turn => turn.id === messageId ? updater(turn) : turn);
    return entry;
  }

  cancel(entry: PiConversationRuntime, error = "") {
    if (entry.active) this.update(entry.active.messageId, turn => ({ ...turn,
      assistant: { ...turn.assistant, status: "cancelled", toolStage: undefined,
        entityRefs: [], citationStatus: undefined, evidenceGateStatus: "invalid" } }));
    entry.active = null;
    entry.approval = null;
    entry.activity = "cancelled";
    entry.error = error;
  }

  accept(event: SideraPiEvent): PiConversationRuntime | undefined {
    const sessionId = "sessionId" in event ? event.sessionId
      : event.type === "tool-approval-requested" ? event.request.sessionId : undefined;
    const candidates = this.values().filter(value => (sessionId
      ? value.owner.conversationId === sessionId
      : event.type === "tool-approval-resolved" && value.approval?.approvalId === event.approvalId)
      && (!event.projectId || event.projectId === value.owner.projectId)
      && (!event.databaseDir || libraryIdentity(event.databaseDir) === libraryIdentity(value.owner.databaseDir))
      && (!event.conversationId || event.conversationId === value.owner.conversationId));
    if (candidates.length !== 1) return undefined;
    const entry = candidates[0];
    if (event.sequence <= entry.sequence) return undefined;

    if (event.type === "session-ready") {
      if (!entry.active || entry.active.revision !== 0
        || event.processEpoch !== undefined && entry.session?.processEpoch !== undefined
          && event.processEpoch < entry.session.processEpoch) return undefined;
      entry.sequence = event.sequence;
      entry.session = { sessionId: event.sessionId, processEpoch: event.processEpoch,
        provider: event.provider, model: event.model, packageVersion: "0.82.1" };
      return entry;
    }
    const active = entry.active;
    if (event.processEpoch !== undefined && entry.session?.processEpoch !== undefined
      && event.processEpoch !== entry.session.processEpoch) return undefined;
    if (event.type === "tool-approval-resolved") {
      if (entry.approval?.approvalId !== event.approvalId) return undefined;
      entry.sequence = event.sequence;
      entry.approval = null;
      if (entry.active) entry.activity = "generating";
      return entry;
    }
    const messageId = event.type === "tool-approval-requested" ? event.request.messageId : event.messageId;
    if (!active || messageId && active.messageId !== messageId
      || (active.revision !== 0 && active.revision !== event.revision)) return undefined;
    // An old worker can finish exiting while a replacement start is pending.
    // Startup failures are also returned by the owning start/submit RPC; an
    // unowned process error must not fail a not-yet-submitted new question.
    if (active.revision === 0 && event.type === "runtime-error" && !messageId) return undefined;
    entry.sequence = event.sequence;
    if (event.type === "turn-start") {
      entry.active = { sessionId: event.sessionId, messageId: event.messageId, revision: event.revision };
    } else if (event.type === "tool-approval-requested") {
      entry.approval = event.request;
      entry.activity = "awaiting-approval";
    } else if (event.type === "assistant-delta" || event.type === "assistant-replace") {
      this.update(active.messageId, turn => ({ ...turn, assistant: { ...turn.assistant,
        status: "streaming", markdown: event.type === "assistant-delta" ? turn.assistant.markdown + event.delta : event.markdown } }));
    } else if (event.type === "tool-stage") {
      this.update(active.messageId, turn => ({ ...turn, assistant: { ...turn.assistant, toolStage: event.stage } }));
      if (!entry.approval) entry.activity = event.stage === "awaiting-institution-auth" ? "awaiting-auth" : "generating";
    } else if (event.type === "turn-complete") {
      let citationMismatch = false;
      this.update(active.messageId, turn => {
        citationMismatch = event.citationStatus === "verified"
          && !answerCitationMarkersMatch(turn.assistant.markdown, event.entityRefs);
        return { ...turn, assistant: { ...turn.assistant,
          status: "complete", toolStage: undefined, entityRefs: citationMismatch ? [] : event.entityRefs,
          retrievalMode: event.retrievalMode, citationStatus: citationMismatch ? "unverified" : event.citationStatus,
          evidenceGateStatus: citationMismatch ? "invalid" : event.evidenceGateStatus, usage: event.usage } };
      });
      if (citationMismatch) entry.error = "本轮回答的引用编号与已核验来源不一致。回答已保留，但未启用引用；请核对范围后手动重发。";
      entry.active = null;
      entry.approval = null;
      entry.activity = "complete";
    } else if (event.type === "turn-cancelled") {
      this.cancel(entry);
    } else if (event.type === "runtime-error") {
      this.update(active.messageId, turn => ({ ...turn, assistant: { ...turn.assistant,
        status: "failed", toolStage: undefined, entityRefs: [], citationStatus: undefined,
        evidenceGateStatus: "invalid", markdown: turn.assistant.markdown || event.message } }));
      entry.active = null;
      entry.approval = null;
      entry.activity = "failed";
      entry.error = event.message;
    }
    return entry;
  }
}
