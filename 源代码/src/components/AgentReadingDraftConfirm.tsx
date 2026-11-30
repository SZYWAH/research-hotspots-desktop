import type { AgentReadingDraftIntent } from "../lib/agentReadingActions";

type Props = { intent: AgentReadingDraftIntent; onKeep: () => void; onUse: () => void };

/** The safe/default choice leaves both the existing draft and its scope untouched. */
export function AgentReadingDraftConfirm({ intent, onKeep, onUse }: Props) {
  return <section className="agent-reading-draft-confirm" role="group" aria-label="阅读问题准备确认">
    <p>已有未发送问题。阅读操作尚未改变问题或范围。</p>
    <span title={intent.context.label}>{intent.context.label}</span>
    <div>
      <button type="button" onClick={onKeep}>保留现有问题</button>
      <button type="button" onClick={onUse}>使用阅读问题</button>
    </div>
  </section>;
}
