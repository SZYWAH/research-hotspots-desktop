import type { SideraReadingContextScope, DocumentEvidenceAnchor, DocumentReaderState } from "./documentReaderContract.ts";
import type { AgentEvidenceViewState } from "./projectSavedEvidence.ts";

export type AgentToolKind = "hotspots" | "reader" | "evidence" | "institution";
export type PaperResearchContext =
  | { kind: "hotspot"; snapshotId: string; hotspotId: string }
  | { kind: "paper"; paperId: string };
export type AgentResearchContext = {
  workspaceKey: string;
  label: string;
  /** Memory-only document identity, not sent as retrieval authority. */
  documentSha256?: string;
} & (PaperResearchContext | { kind: "document"; readingContext: SideraReadingContextScope }
  | { kind: "institution"; institutionContext: import("./agentInstitution.ts").InstitutionContext });
export type AgentHotspotViewState = { focusId: string; page: number; query: string; selectedPaperId: string };
export type AgentReaderRequest = { paperId: string; title?: string; versionId?: string; anchor?: DocumentEvidenceAnchor;
  citationSummary?: string; anchorConsumed?: boolean; view?: DocumentReaderState; returnTool?: "evidence"; nonce: number };
export type AgentToolWorkspaceState = {
  open: boolean;
  expanded: boolean;
  tool: AgentToolKind;
  intentNonce: number;
  hotspotRequest: { hotspotId: string; nonce: number } | null;
  hotspot: AgentHotspotViewState;
  reader: AgentReaderRequest | null;
  evidence: AgentEvidenceViewState;
  institutionEvidence?: import("./agentInstitution.ts").InstitutionAbstractEvidence | null;
};
export const emptyAgentToolWorkspace = (): AgentToolWorkspaceState => ({
  open: false, expanded: false, tool: "hotspots", intentNonce: 0, hotspotRequest: null,
  hotspot: { focusId: "", page: 0, query: "", selectedPaperId: "" }, reader: null,
  evidence: { query: "", paperId: "", paperTitle: "", cursors: [null], selectedId: "", scrollOffset: 0, refreshRevision: 0 },
});
export function openAgentTool(state: AgentToolWorkspaceState, tool: AgentToolKind): AgentToolWorkspaceState {
  return { ...state, open: true, tool, intentNonce: state.intentNonce + 1 };
}
export function openAgentPaper(state: AgentToolWorkspaceState, request: Omit<AgentReaderRequest, "nonce">): AgentToolWorkspaceState {
  const previous = state.reader;
  const sameDocument = previous?.paperId === request.paperId && previous.versionId === request.versionId;
  return { ...openAgentTool(state, "reader"), reader: { ...request,
    title: request.title ?? (sameDocument ? previous?.title : undefined),
    view: request.view ?? (sameDocument ? previous?.view : undefined),
    nonce: (previous?.nonce ?? 0) + 1 } };
}
export function focusAgentHotspot(state: AgentToolWorkspaceState, hotspotId: string): AgentToolWorkspaceState {
  return { ...openAgentTool(state, "hotspots"),
    hotspotRequest: { hotspotId, nonce: state.intentNonce + 1 },
    hotspot: { ...state.hotspot, focusId: hotspotId, page: 0, selectedPaperId: "" } };
}
export function closeAgentTools(state: AgentToolWorkspaceState): AgentToolWorkspaceState {
  return { ...state, open: false, expanded: false,
    reader: state.reader && (state.reader.anchor || state.reader.citationSummary !== undefined)
      ? { ...state.reader, anchor: undefined, citationSummary: undefined, anchorConsumed: undefined }
      : state.reader };
}
export function rememberAgentReaderView(state: AgentToolWorkspaceState, nonce: number, view: DocumentReaderState): AgentToolWorkspaceState {
  if (!state.reader || state.reader.nonce !== nonce || !Number.isFinite(view.pageNumber)
    || view.pageNumber < 1 || !Number.isFinite(view.scale) || view.scale <= 0
    || !Number.isFinite(view.scrollOffset) || view.scrollOffset < 0) return state;
  const previous = state.reader.view;
  if (previous?.documentVersionId === view.documentVersionId && previous.pageNumber === view.pageNumber
    && previous.scale === view.scale && previous.scrollOffset === view.scrollOffset) return state;
  return { ...state, reader: { ...state.reader, view: { ...view } } };
}
export function agentResearchWorkspaceKey(databaseDir: string, projectId: string) {
  return JSON.stringify([databaseDir.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(), projectId]);
}
export function isAgentResearchContextCurrent(context: AgentResearchContext, workspaceKey: string, snapshotId?: string) {
  return context.workspaceKey === workspaceKey && (context.kind !== "hotspot" || context.snapshotId === snapshotId);
}
/** No label, local path or client membership list is sent as authority. */
export function agentResearchPromptContext(context?: AgentResearchContext | null): {
  researchContext?: PaperResearchContext; readingContext?: SideraReadingContextScope;
  institutionContext?: import("./agentInstitution.ts").InstitutionContext;
} {
  if (!context) return {};
  if (context.kind === "institution") return { institutionContext: structuredClone(context.institutionContext) };
  if (context.kind === "document") return { readingContext: structuredClone(context.readingContext) };
  if (context.kind === "hotspot") return { researchContext: { kind: "hotspot", snapshotId: context.snapshotId, hotspotId: context.hotspotId } };
  return { researchContext: { kind: "paper", paperId: context.paperId } };
}
