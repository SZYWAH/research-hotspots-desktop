import { useCallback, useRef, useState } from "react";
import type { AgentWorkspaceMemory } from "../lib/agentWorkspaceMemory";

/** Separate unsent text per conversation, without a transient A-draft frame in B. */
export function useConversationDraft(workspaceKey: string, conversationId?: string, sharedMemory?: AgentWorkspaceMemory) {
  const key = JSON.stringify([workspaceKey, conversationId ?? "pending"]);
  const drafts = useRef(new Map<string, string>());
  const read = () => sharedMemory?.draft(workspaceKey, conversationId) ?? drafts.current.get(key) ?? "";
  const [state, setState] = useState({ key, value: read() });
  const value = state.key === key ? state.value : read();
  const setValue = useCallback((next: string) => {
    if (sharedMemory) sharedMemory.writeDraft(workspaceKey, conversationId, next);
    else drafts.current.set(key, next);
    setState({ key, value: next });
  }, [key, sharedMemory, workspaceKey, conversationId]);
  return [value, setValue] as const;
}
