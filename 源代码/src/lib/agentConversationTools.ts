import { emptyAgentToolWorkspace, type AgentToolWorkspaceState } from "./agentResearchWorkspace.ts";

export type AgentConversationToolOwner = { workspaceKey: string; conversationId: string | null };
export type AgentConversationToolCatalog = { snapshotId?: string; hotspotIds: readonly string[] | null };
export type AgentConversationToolFrame = {
  ownerKey: string; generation: number; catalogKey: string;
  state: AgentToolWorkspaceState; notice: string;
};
type SavedView = { snapshotId?: string; state: AgentToolWorkspaceState };

export const agentConversationToolOwnerKey = (owner: AgentConversationToolOwner) =>
  JSON.stringify([owner.workspaceKey, owner.conversationId]);
export const agentConversationToolCatalogKey = (catalog: AgentConversationToolCatalog) =>
  JSON.stringify([catalog.snapshotId ?? null, catalog.hotspotIds ? [...catalog.hotspotIds].sort() : null]);

function saveView(state: AgentToolWorkspaceState, snapshotId?: string): SavedView {
  const saved = structuredClone(state);
  saved.hotspotRequest = null;
  // Citation/selection requests are one-shot, not reusable reading positions.
  if (saved.reader) { saved.reader.anchor = undefined; saved.reader.anchorConsumed = true; }
  return { snapshotId, state: saved };
}

function restoreView(saved: SavedView | undefined, catalog: AgentConversationToolCatalog) {
  const state = saved ? structuredClone(saved.state) : emptyAgentToolWorkspace();
  let notice = "";
  if (state.hotspot.focusId && (!saved?.snapshotId || saved.snapshotId !== catalog.snapshotId
    || !catalog.hotspotIds?.includes(state.hotspot.focusId))) {
    state.hotspot = emptyAgentToolWorkspace().hotspot;
    notice = "该会话的热点记录已失效或尚未核实，已返回全局；未恢复提问范围。";
  }
  state.hotspotRequest = null;
  if (state.reader) {
    state.reader.anchor = undefined; state.reader.anchorConsumed = true;
    const view = state.reader.view;
    if (view && (view.documentVersionId !== state.reader.versionId || !Number.isFinite(view.pageNumber)
      || view.pageNumber < 1 || !Number.isFinite(view.scale) || view.scale <= 0
      || !Number.isFinite(view.scrollOffset) || view.scrollOffset < 0)) state.reader.view = undefined;
  }
  return { state, notice };
}

/** Bounded, in-memory browsing records only. No research scope, drafts, model output or database writes. */
export function createAgentConversationToolStore(
  initialOwner: AgentConversationToolOwner, initialCatalog: AgentConversationToolCatalog, limit = 64,
) {
  const views = new Map<string, SavedView>();
  let owner = { ...initialOwner };
  let catalog = initialCatalog;
  let serial = 0;
  let frame: AgentConversationToolFrame = {
    ownerKey: agentConversationToolOwnerKey(owner), generation: 0,
    catalogKey: agentConversationToolCatalogKey(catalog), state: emptyAgentToolWorkspace(), notice: "",
  };
  const cache = (id: string, view: SavedView) => {
    views.delete(id); views.set(id, view);
    while (views.size > Math.max(1, limit)) views.delete(views.keys().next().value!);
  };
  return {
    getFrame: () => frame,
    select(nextOwner: AgentConversationToolOwner, nextCatalog: AgentConversationToolCatalog) {
      const ownerKey = agentConversationToolOwnerKey(nextOwner);
      const catalogKey = agentConversationToolCatalogKey(nextCatalog);
      if (frame.ownerKey === ownerKey && frame.catalogKey === catalogKey) return frame;
      const sameWorkspace = owner.workspaceKey === nextOwner.workspaceKey;
      if (sameWorkspace && owner.conversationId) cache(owner.conversationId, saveView(frame.state, catalog.snapshotId));
      if (!sameWorkspace) views.clear();
      const saved = sameWorkspace && nextOwner.conversationId ? views.get(nextOwner.conversationId) : undefined;
      const restored = restoreView(saved, nextCatalog);
      if (saved && nextOwner.conversationId) cache(nextOwner.conversationId, saveView(restored.state, nextCatalog.snapshotId));
      const previous = frame.state;
      serial = Math.max(serial, previous.intentNonce, restored.state.intentNonce,
        previous.reader?.nonce ?? 0, restored.state.reader?.nonce ?? 0) + 1;
      restored.state.open = sameWorkspace ? previous.open : false;
      restored.state.expanded = sameWorkspace ? previous.expanded : false;
      restored.state.intentNonce = serial;
      if (restored.state.reader) restored.state.reader.nonce = serial;
      owner = { ...nextOwner }; catalog = nextCatalog;
      frame = { ownerKey, catalogKey, generation: frame.generation + 1, ...restored };
      return frame;
    },
    update(ownerKey: string, generation: number,
      update: AgentToolWorkspaceState | ((state: AgentToolWorkspaceState) => AgentToolWorkspaceState)) {
      if (ownerKey !== frame.ownerKey || generation !== frame.generation) return frame;
      const state = typeof update === "function" ? update(frame.state) : update;
      if (state !== frame.state) frame = { ...frame, state, notice: "" };
      return frame;
    },
    adoptInitialConversation(conversationId: string, ownerKey: string, generation: number) {
      if (!conversationId || owner.conversationId || ownerKey !== frame.ownerKey || generation !== frame.generation) return;
      cache(conversationId, saveView(frame.state, catalog.snapshotId));
    },
    getCachedCount: () => views.size,
  };
}
