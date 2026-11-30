import type { SideraAnswerResolution, SideraAssistantMessage } from "../lib/sideraFocus";

type FocusNotice = { tone: "status" | "error"; text: string };
type FocusPresentation = { progressLabel?: string; notice?: FocusNotice };

/** Visualization resolution is not the evidence gate or the paper reader. */
export function describeAgentReferenceFocus(
  message: SideraAssistantMessage,
  resolution: SideraAnswerResolution | undefined,
  paperReaderAvailable: boolean,
): FocusPresentation {
  if (message.status !== "complete") return {};
  if (resolution?.status === "resolving") return { progressLabel: "正在准备星图聚焦" };
  if (resolution?.status !== "failed") return {};
  const error = resolution.error?.trim().replace(/^Error:\s*/, "");
  if (error !== "AGENT_IMMERSIVE_VISUAL_SOURCE_MISSING") {
    return { notice: { tone: "error", text: `星图聚焦失败：${error || "未知错误"}` } };
  }
  const readablePaper = paperReaderAvailable && message.citationStatus === "verified"
    && message.evidenceGateStatus === "evidence-verified"
    && message.entityRefs.some(reference => reference.kind === "paper"
      && !resolution.missing.some(missing => missing.kind === "paper" && missing.entityId === reference.entityId));
  return { notice: { tone: "status", text: readablePaper
    ? "当前库暂无可用星图。已核验的论文引用仍可打开题录/摘要。"
    : "当前库暂无可用星图，暂不能使用星图聚焦。" } };
}

export function AgentReferenceFocusNotice({ notice }: { notice?: FocusNotice }) {
  if (!notice) return null;
  return <small role={notice.tone === "error" ? "alert" : "status"}
    className={notice.tone === "error" ? "sidera-answer__error" : undefined}>
    {notice.text}
  </small>;
}
