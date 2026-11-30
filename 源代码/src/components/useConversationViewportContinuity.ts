import { useLayoutEffect, useRef, type RefObject } from "react";
import { captureConversationViewport, restoreConversationViewport,
  type ConversationViewport } from "../lib/conversationViewportContinuity";

/** A single in-memory owner: no history persistence, new conversation, or extra input. */
export function useConversationViewportContinuity(input: {
  historyRef: RefObject<HTMLDivElement | null>;
  ownerKey: string;
  layoutKey: string;
  visible: boolean;
  turnCount: number;
  messages: unknown;
}) {
  const latest = useRef(input); latest.current = input;
  const snapshot = useRef<{ ownerKey: string; view: ConversationViewport } | undefined>(undefined);
  const previous = useRef({ ownerKey: input.ownerKey, turnCount: input.turnCount });
  const restoring = useRef(false);
  const onScroll = (history: HTMLElement) => {
    if (restoring.current || !latest.current.visible) return;
    const view = captureConversationViewport(history);
    if (view) snapshot.current = { ownerKey: latest.current.ownerKey, view };
  };
  useLayoutEffect(() => {
    const current = latest.current;
    const ownerChanged = previous.current.ownerKey !== current.ownerKey;
    const turnAdded = !ownerChanged && current.turnCount > previous.current.turnCount;
    previous.current = { ownerKey: current.ownerKey, turnCount: current.turnCount };
    if (ownerChanged) snapshot.current = undefined;
    if (turnAdded || !snapshot.current) snapshot.current = {
      ownerKey: current.ownerKey, view: { followLatest: true, scrollTop: 0 },
    };
    if (!current.visible) return;
    const history = current.historyRef.current;
    if (!history) return;
    let disposed = false;
    let frame: number | undefined;
    let releaseFrame: number | undefined;
    const apply = () => {
      frame = undefined;
      const owner = snapshot.current;
      if (disposed || !latest.current.visible || latest.current.ownerKey !== current.ownerKey
        || latest.current.historyRef.current !== history || history.clientHeight <= 0
        || owner?.ownerKey !== current.ownerKey) return;
      restoring.current = true;
      restoreConversationViewport(history, owner.view);
      const updated = captureConversationViewport(history);
      if (updated) snapshot.current = { ownerKey: current.ownerKey, view: updated };
      if (releaseFrame !== undefined) window.cancelAnimationFrame(releaseFrame);
      releaseFrame = window.requestAnimationFrame(() => { restoring.current = false; });
    };
    const schedule = () => {
      if (!disposed && frame === undefined) frame = window.requestAnimationFrame(apply);
    };
    // Apply after React layout, before paint; observe later CSS/window geometry too.
    apply();
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    resize?.observe(history);
    return () => {
      disposed = true;
      resize?.disconnect();
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      if (releaseFrame !== undefined) window.cancelAnimationFrame(releaseFrame);
      restoring.current = false;
    };
  }, [input.ownerKey, input.layoutKey, input.visible, input.turnCount, input.messages]);
  return onScroll;
}
