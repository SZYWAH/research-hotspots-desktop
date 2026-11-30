import { useCallback, useLayoutEffect, useRef, useState, type SetStateAction } from "react";
import { emptyAgentToolWorkspace, type AgentToolWorkspaceState } from "../lib/agentResearchWorkspace";
import {
  agentConversationToolCatalogKey, agentConversationToolOwnerKey, createAgentConversationToolStore,
  type AgentConversationToolCatalog, type AgentConversationToolOwner,
} from "../lib/agentConversationTools";

export function useAgentConversationTools(owner: AgentConversationToolOwner, catalog: AgentConversationToolCatalog) {
  const storeRef = useRef<ReturnType<typeof createAgentConversationToolStore> | null>(null);
  if (!storeRef.current) storeRef.current = createAgentConversationToolStore(owner, catalog);
  const store = storeRef.current;
  const [frame, setFrame] = useState(store.getFrame);
  const ownerKey = agentConversationToolOwnerKey(owner);
  const catalogKey = agentConversationToolCatalogKey(catalog);
  const live = useRef({ ownerKey, catalogKey, revision: 0 });
  if (live.current.ownerKey !== ownerKey || live.current.catalogKey !== catalogKey) {
    live.current = { ownerKey, catalogKey, revision: live.current.revision + 1 };
  }
  const revision = live.current.revision;
  const generation = frame.generation;
  const ready = frame.ownerKey === ownerKey && frame.catalogKey === catalogKey;
  // Do not paint the previous conversation's target while the layout effect commits.
  const state = ready ? frame.state : { ...emptyAgentToolWorkspace(), open: frame.state.open, expanded: frame.state.expanded };
  useLayoutEffect(() => {
    setFrame(store.select(owner, catalog));
  }, [ownerKey, catalogKey, store]);
  const update = useCallback((action: SetStateAction<AgentToolWorkspaceState>) => {
    if (live.current.ownerKey !== ownerKey || live.current.catalogKey !== catalogKey || live.current.revision !== revision) return;
    setFrame(store.update(ownerKey, generation, action));
  }, [ownerKey, catalogKey, revision, generation, store]);
  const adoptInitialConversation = useCallback((id: string) => {
    if (live.current.ownerKey !== ownerKey || live.current.revision !== revision) return;
    store.adoptInitialConversation(id, ownerKey, generation);
  }, [ownerKey, revision, generation, store]);
  return { state, update, ready, notice: ready ? frame.notice : "",
    sessionKey: `${ownerKey}:${generation}`, adoptInitialConversation };
}
