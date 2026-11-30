export type ConversationViewport = {
  followLatest: boolean;
  scrollTop: number;
  turnId?: string;
  blockIndex?: number;
  blockFraction?: number;
};
// Markdown list items can contain inline text without a paragraph element.
// Anchor those items too, instead of jumping to the next heading on reflow.
const textBlocks = "p, li, h1, h2, h3, h4, h5, h6, pre, blockquote";

export function captureConversationViewport(history: HTMLElement): ConversationViewport | undefined {
  if (history.clientHeight <= 0) return undefined;
  const top = history.getBoundingClientRect().top;
  const view: ConversationViewport = {
    followLatest: history.scrollHeight - history.scrollTop - history.clientHeight <= 48,
    scrollTop: Math.max(0, history.scrollTop),
  };
  const turns = Array.from(history.querySelectorAll<HTMLElement>("[data-turn-id]"));
  const turn = turns.find((item) => item.getBoundingClientRect().bottom > top);
  if (!turn) return view;
  const blocks = Array.from(turn.querySelectorAll<HTMLElement>(textBlocks));
  const blockIndex = blocks.findIndex((block) => block.getBoundingClientRect().bottom > top);
  const block = blocks[blockIndex] ?? turn;
  const bounds = block.getBoundingClientRect();
  return { ...view, turnId: turn.dataset.turnId, blockIndex: blockIndex < 0 ? undefined : blockIndex,
    blockFraction: bounds.height > 0 ? (top - bounds.top) / bounds.height : 0 };
}

export function restoreConversationViewport(history: HTMLElement, view: ConversationViewport) {
  if (view.followLatest) {
    history.scrollTop = history.scrollHeight;
    return;
  }
  const turn = Array.from(history.querySelectorAll<HTMLElement>("[data-turn-id]"))
    .find((item) => item.dataset.turnId === view.turnId);
  const block = turn && view.blockIndex !== undefined
    ? turn.querySelectorAll<HTMLElement>(textBlocks)[view.blockIndex] : turn;
  const bounds = block?.getBoundingClientRect();
  history.scrollTop = Math.max(0, bounds
    ? history.scrollTop + bounds.top - history.getBoundingClientRect().top
      + (view.blockFraction ?? 0) * bounds.height
    : view.scrollTop);
}
