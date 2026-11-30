import { useEffect, useMemo, useRef, useState } from "react";
import type { Paper } from "../types";
import { getPapersByIds, getPaperDocumentSnapshot, type SideraPaperDocumentSnapshot } from "../lib/desktop";
import type { AgentReaderRequest, AgentResearchContext } from "../lib/agentResearchWorkspace";
import type { AgentReadingAction, AgentReadingOrigin } from "../lib/agentReadingActions";
import type { DocumentIndexSnapshot, DocumentReaderService, DocumentReaderState, SideraReadingContextScope } from "../lib/documentReaderContract";
import type { DocumentPdfAdapter } from "../lib/documentPdfJsAdapter";
import { DocumentReaderShell } from "./DocumentReaderShell";
import { withDocumentReadingDeadline } from "../lib/documentEvidenceNavigation";
import { readingOriginsEqual } from "../lib/agentReadingActions";

type Props = {
  active?: boolean;
  databaseDir: string; projectId: string; workspaceKey: string; request: AgentReaderRequest;
  service: DocumentReaderService; pdfAdapter: DocumentPdfAdapter;
  onUseScope: (context: AgentResearchContext) => void;
  readingOrigin: AgentReadingOrigin;
  onPrepareReadingAction: (action: AgentReadingAction, scope: SideraReadingContextScope,
    title: string, origin: AgentReadingOrigin) => void;
  onNotice: (message: string, tone?: "info" | "error") => void;
  onOpenPaperPage: (id: string) => void; onBackToHotspots: () => void;
  onVersionChange: (versionId?: string) => void;
  onReaderStateChange: (state: DocumentReaderState) => void;
  onInitialAnchorHandled: (nonce: number) => void;
  onSavedEvidenceChange?: () => void;
  onIndexActivityChange?: (snapshot: DocumentIndexSnapshot) => void;
};

export function AgentResearchReader(props: Props) {
  const saveNotification = useRef({ origin: props.readingOrigin, notify: props.onSavedEvidenceChange });
  saveNotification.current = { origin: props.readingOrigin, notify: props.onSavedEvidenceChange };
  const trackedService = useMemo<DocumentReaderService>(() => ({ ...props.service,
    async saveEvidence(input) {
      const notification = saveNotification.current;
      const result = await props.service.saveEvidence(input);
      if (readingOriginsEqual(notification.origin, saveNotification.current.origin)) notification.notify?.();
      return result;
    },
  }), [props.service]);
  const [paper, setPaper] = useState<Paper | null>(null);
  const [documents, setDocuments] = useState<SideraPaperDocumentSnapshot | null>(null);
  const [error, setError] = useState("");
  const [documentError, setDocumentError] = useState("");
  const [retry, setRetry] = useState(0);
  const loadedMetadataOwner = useRef<string | undefined>(undefined);
  const { databaseDir, projectId, request } = props;
  const active = props.active !== false;
  const versionId = request.versionId;
  const reading = Boolean(versionId);
  const metadataOwner = JSON.stringify([databaseDir, projectId, request.paperId, retry]);
  useEffect(() => {
    if (!active || loadedMetadataOwner.current === metadataOwner) return;
    let disposed = false;
    const controller = new AbortController();
    setPaper(null); setDocuments(null); setError(""); setDocumentError("");
    void withDocumentReadingDeadline(() => Promise.allSettled([getPapersByIds(databaseDir, projectId, [request.paperId]),
      getPaperDocumentSnapshot({ databaseDir, projectId, paperId: request.paperId })]), controller).then(([rows, snapshot]) => {
      if (disposed) return;
      if (rows.status === "rejected") { setError(String(rows.reason)); return; }
      const found = rows.value.find((row) => row.id === request.paperId);
      if (!found) { setError("当前项目未找到该论文，不能使用旧项目的论文打开阅读。"); return; }
      setPaper(found);
      if (snapshot.status === "fulfilled") {
        if (snapshot.value.projectId !== projectId || snapshot.value.paperId !== request.paperId) { setDocumentError("文档身份不匹配，已拒绝载入。"); return; }
        setDocuments(snapshot.value);
        loadedMetadataOwner.current = metadataOwner;
      } else { setDocumentError("文档版本读取失败；仍可阅读题录/摘要，请重试。"); }
    }).catch((failure) => { if (!disposed) setError(failure instanceof Error ? failure.message : "论文与文档载入失败，请重试同一目标。"); });
    return () => { disposed = true; controller.abort(); };
  }, [databaseDir, projectId, request.paperId, metadataOwner, active]);
  const versionError = versionId && documents && !documents.versions.some((version) => version.id === versionId)
    ? "引用的精确文档版本已不可用，当前不会替换成其他版本。" : documentError;
  const useDocumentScope = (scope: SideraReadingContextScope) => props.onUseScope({
    kind: "document", workspaceKey: props.workspaceKey, readingContext: scope,
    label: `${scope.kind === "selected-anchor" ? "选区" : scope.kind === "current-page" ? `第 ${(scope.pageIndex ?? 0) + 1} 页` : "文档检索"} · ${paper?.title || request.paperId}`,
  });
  if (!paper) return <div className="agent-research-tool__empty" role={error ? "alert" : "status"}>
    <p>{error || "正在读取论文与已有文档版本…"}</p>{error && <button onClick={() => setRetry((value) => value + 1)}>重试</button>}
  </div>;
  return <div className="agent-research-reader">
    <header><button onClick={props.onBackToHotspots}>{request.returnTool === "evidence" ? "返回证据" : "返回热点"}</button>
      {reading && <button onClick={() => props.onVersionChange(undefined)}>题录/摘要</button>}
      <button onClick={() => props.onUseScope({ kind: "paper", workspaceKey: props.workspaceKey, paperId: paper.id,
        label: `论文 · ${paper.title || paper.id} · 题录/摘要` })}>以此论文提问</button></header>
    {reading && versionId && documents?.versions.some((version) => version.id === versionId) ?
      <DocumentReaderShell databaseDir={databaseDir} projectId={projectId} paperId={paper.id} versionId={versionId}
        title={paper.title} service={trackedService} pdfAdapter={props.pdfAdapter}
        active={active}
        initialEvidenceAnchor={request.anchor?.documentVersionId === versionId && !request.anchorConsumed ? request.anchor : undefined}
        initialEvidenceSummary={request.citationSummary}
        evidenceNavigationNonce={request.nonce}
        initialReaderState={request.view?.documentVersionId === versionId ? request.view : undefined}
        onReaderStateChange={props.onReaderStateChange}
        onInitialAnchorHandled={(nonce) => props.onInitialAnchorHandled(nonce ?? request.nonce)}
        onVersionChange={props.onVersionChange}
        presentation="agent-tool" onUseResearchScope={useDocumentScope} onNotice={props.onNotice} prepareNativeTextOnOpen
        onPrepareReadingAction={(action, scope) => props.onPrepareReadingAction(action, scope,
          paper.title || paper.id, props.readingOrigin)}
        readingActionOwnerKey={JSON.stringify(props.readingOrigin)}
        onIndexActivityChange={props.onIndexActivityChange}
        onBack={() => props.onVersionChange(undefined)} />
      : <article className="agent-research-reader__metadata">
        <h2>{paper.title || paper.id}</h2><p>{paper.authors} · {paper.year ?? "年份未知"} · {paper.source}</p>
        <h3>摘要</h3><p>{paper.abstract || "本论文暂无摘要；当前问答只能使用已有题录。"}</p>
        {versionError && <div role="alert"><p>{versionError}</p><button onClick={() => setRetry((value) => value + 1)}>重试文档版本</button></div>}
        <h3>已有全文版本</h3>
        {documents && documents.versions.length > 0 ? documents.versions.map((version) =>
          <button key={version.id} onClick={() => props.onVersionChange(version.id)}>
            {version.originalFileName || version.versionKind} · {new Date(version.createdAtMs).toLocaleDateString()} · 打开阅读</button>)
          : <p>当前只有题录/摘要，没有可用全文。不会自动下载或导入。</p>}
        <button onClick={() => props.onOpenPaperPage(paper.id)}>在原文献工作台管理全文</button>
      </article>}
  </div>;
}
