import { lazy, Suspense, useRef, type Dispatch, type SetStateAction } from "react";
import type { DocumentIndexSnapshot, DocumentReaderService, SideraReadingContextScope } from "../lib/documentReaderContract";
import type { AgentReadingAction, AgentReadingOrigin } from "../lib/agentReadingActions";
import type { DocumentPdfAdapter } from "../lib/documentPdfJsAdapter";
import type { AgentResearchContext, AgentToolWorkspaceState } from "../lib/agentResearchWorkspace";
import { openAgentPaper, rememberAgentReaderView } from "../lib/agentResearchWorkspace";
import { getV20GalaxyPayload } from "../lib/desktop";

const GalaxyResultBrowser = lazy(() => import("./GalaxyResultBrowser").then((module) => ({ default: module.GalaxyResultBrowser })));
const AgentResearchReader = lazy(() => import("./AgentResearchReader").then((module) => ({ default: module.AgentResearchReader })));
const AgentProjectEvidence = lazy(() => import("./AgentProjectEvidence").then((module) => ({ default: module.AgentProjectEvidence })));
const AgentInstitutionResources = lazy(() => import("./AgentInstitutionResources").then((module) => ({ default: module.AgentInstitutionResources })));

type Props = {
  active?: boolean;
  databaseDir: string; projectId: string; workspaceKey: string; snapshotId?: string;
  state: AgentToolWorkspaceState; onChange: Dispatch<SetStateAction<AgentToolWorkspaceState>>;
  restoreNotice?: string;
  onUseScope: (context: AgentResearchContext) => void;
  readingOrigin: AgentReadingOrigin;
  onPrepareReadingAction: (action: AgentReadingAction, scope: SideraReadingContextScope,
    title: string, origin: AgentReadingOrigin) => void;
  onClose: () => void; onShowConversation: () => void;
  onOpenPipeline: () => void; onOpenSemantic: () => void; onOpenHotspot: (id: string) => void;
  onOpenPaperPage: (id: string) => void; onRefresh: () => Promise<void>;
  service: DocumentReaderService; pdfAdapter: DocumentPdfAdapter;
  onIndexActivityChange?: (snapshot: DocumentIndexSnapshot) => void;
  onNotice: (message: string, tone?: "info" | "error") => void;
  institutionScope?: import("../lib/agentInstitution").InstitutionConversationScope | null;
  onUseInstitutionSource: () => void;
  onAcquireInstitutionPaper: (snapshot: import("../lib/sideraInstitution").SideraResearchSearchSnapshot,
    candidate: import("../lib/sideraInstitution").SideraNormalizedCandidateDraft, evidenceId?: string) => void;
};

/** One mounted tool; only the current exact reader may remain dormant on collapse. */
export function AgentResearchTools(props: Props) {
  const { state, onChange } = props;
  const expandButton = useRef<HTMLButtonElement>(null);
  return <div className="agent-research-tool" aria-label="研究工具工作区">
    <header className="agent-research-tool__toolbar">
      <nav aria-label="研究工具">
        <button aria-pressed={state.tool === "hotspots"} onClick={() => onChange((value) => ({ ...value, tool: "hotspots" }))}>热点</button>
        <button aria-pressed={state.tool === "reader"} onClick={() => onChange((value) => ({ ...value, tool: "reader" }))}>阅读</button>
        <button aria-pressed={state.tool === "evidence"} onClick={() => onChange((value) => ({ ...value, tool: "evidence" }))}>证据</button>
        <button aria-pressed={state.tool === "institution"} onClick={() => onChange((value) => ({ ...value, tool: "institution" }))}>在线</button>
      </nav>
      <button className="agent-research-tool__conversation" onClick={props.onShowConversation}>返回对话</button>
      <button aria-pressed={state.expanded} onClick={() => onChange((value) => ({ ...value, expanded: !value.expanded }))}>{state.expanded ? "退出铺满" : "铺满工具"}</button>
      <button aria-label="收起研究工具" onClick={props.onClose}>收起工具</button>
    </header>
    {props.restoreNotice && <p className="agent-research-tool__restore-notice" role="status">{props.restoreNotice}</p>}
    <div className="agent-research-tool__body">
      <Suspense fallback={<p role="status">正在加载工具…</p>}>
        {state.tool === "institution" ? <AgentInstitutionResources scope={props.institutionScope ?? null} active={props.active !== false}
          evidence={state.institutionEvidence} onClearEvidence={() => onChange((value) => ({ ...value, institutionEvidence: null }))}
          onUseSource={props.onUseInstitutionSource} onShowConversation={props.onShowConversation} onAcquire={props.onAcquireInstitutionPaper} />
          : state.tool === "evidence" ? <AgentProjectEvidence databaseDir={props.databaseDir} projectId={props.projectId}
          view={state.evidence} readingOrigin={props.readingOrigin} readerService={props.service}
          onViewChange={(update) => onChange((value) => ({ ...value, evidence: update(value.evidence) }))}
          onOpenEvidence={(request) => onChange((value) => openAgentPaper(value, { ...request, returnTool: "evidence" }))}
          onPrepareReadingAction={props.onPrepareReadingAction} /> : state.tool === "hotspots" ? props.snapshotId ?
          <GalaxyResultBrowser scope={{ databaseDir: props.databaseDir, projectId: props.projectId, snapshotId: props.snapshotId }}
            expanded={state.expanded} expandButtonRef={expandButton} onToggleExpanded={() => onChange((value) => ({ ...value, expanded: !value.expanded }))}
            loadPayload={() => getV20GalaxyPayload({ databaseDir: props.databaseDir, projectId: props.projectId, mode: "nebula" })}
            onRefresh={props.onRefresh} onOpenSemantic={props.onOpenSemantic} onOpenHotspot={props.onOpenHotspot}
            initialViewState={state.hotspot} focusRequest={state.hotspotRequest} onViewStateChange={(hotspot) => onChange((value) => {
              if (JSON.stringify(value.hotspot) === JSON.stringify(hotspot)) return value;
              return { ...value, hotspot };
            })}
            onFocusRequestHandled={(nonce) => onChange((value) => value.hotspotRequest?.nonce === nonce ? ({ ...value, hotspotRequest: null }) : value)}
            onUseHotspot={(hotspotId, label) => props.onUseScope({ kind: "hotspot", workspaceKey: props.workspaceKey,
              snapshotId: props.snapshotId!, hotspotId, label: `热点 · ${label} · 题录/摘要` })}
            onOpenPaper={(paper) => onChange((value) => openAgentPaper(value, { paperId: paper.id, title: paper.title }))} />
          : <div className="agent-research-tool__empty"><h3>当前项目还没有已提交热点结果</h3>
            <p>打开工具不会自动开始建模。请先在分析流水线完成建模，再返回这里浏览。</p>
            <button onClick={props.onOpenPipeline}>打开分析流水线</button></div>
          : state.reader ? <AgentResearchReader key={`${props.workspaceKey}:${state.reader.paperId}`}
            active={props.active !== false}
            databaseDir={props.databaseDir} projectId={props.projectId} request={state.reader}
            service={props.service} pdfAdapter={props.pdfAdapter} workspaceKey={props.workspaceKey}
            onUseScope={props.onUseScope} onNotice={props.onNotice} onOpenPaperPage={props.onOpenPaperPage}
            readingOrigin={props.readingOrigin} onPrepareReadingAction={props.onPrepareReadingAction}
            onIndexActivityChange={props.onIndexActivityChange}
            onBackToHotspots={() => onChange((value) => ({ ...value, tool: state.reader?.returnTool ?? "hotspots" }))}
            onSavedEvidenceChange={() => onChange((value) => ({ ...value,
              evidence: { ...value.evidence, refreshRevision: value.evidence.refreshRevision + 1 } }))}
            onReaderStateChange={(view) => onChange((value) => rememberAgentReaderView(value, state.reader!.nonce, view))}
            onInitialAnchorHandled={(nonce) => onChange((value) => value.reader?.nonce === nonce
              ? ({ ...value, reader: { ...value.reader, anchorConsumed: true } }) : value)}
            onVersionChange={(versionId) => onChange((value) => value.reader?.nonce === state.reader!.nonce
              && value.reader.versionId !== versionId ? ({ ...value, reader: { ...value.reader, versionId,
                view: value.reader.view?.documentVersionId === versionId ? value.reader.view : undefined,
                anchor: undefined, citationSummary: undefined, anchorConsumed: undefined } }) : value)} />
          : <div className="agent-research-tool__empty"><h3>选择要阅读的论文</h3>
            <p>从热点成员列表或主对话的论文引用打开。浏览论文不会自动改变研究范围。</p>
            <button onClick={() => onChange((value) => ({ ...value, tool: "hotspots" }))}>选择热点论文</button></div>}
      </Suspense>
    </div>
  </div>;
}
