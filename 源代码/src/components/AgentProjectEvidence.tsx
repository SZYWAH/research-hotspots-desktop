import { useEffect, useRef, useState } from "react";
import "./agentProjectEvidence.css";
import type { AgentReadingAction, AgentReadingOrigin } from "../lib/agentReadingActions";
import type { AgentReaderRequest } from "../lib/agentResearchWorkspace";
import type { DocumentReaderService, SideraReadingContextScope } from "../lib/documentReaderContract";
import { withDocumentReadingDeadline } from "../lib/documentEvidenceNavigation";
import { desktopProjectEvidenceService } from "../lib/projectSavedEvidenceDesktop";
import { changeEvidencePage, prepareSavedEvidenceScope, projectEvidenceError, resetEvidenceSearch,
  validateProjectEvidenceDetail, validateProjectEvidencePage,
  type AgentEvidenceViewState, type ProjectEvidenceDetail, type ProjectEvidenceItem,
  type ProjectEvidencePage, type ProjectEvidenceService } from "../lib/projectSavedEvidence";

type Operation = "inspect" | "open" | "ask";
type Props = {
  databaseDir: string; projectId: string; view: AgentEvidenceViewState; readingOrigin: AgentReadingOrigin;
  readerService: DocumentReaderService; evidenceService?: ProjectEvidenceService;
  onViewChange: (update: (view: AgentEvidenceViewState) => AgentEvidenceViewState) => void;
  onOpenEvidence: (request: Omit<AgentReaderRequest, "nonce">) => void;
  onPrepareReadingAction: (action: AgentReadingAction, scope: SideraReadingContextScope,
    title: string, origin: AgentReadingOrigin) => void;
};

/** Read-only project index. Opening it does not mount a PDF or change the question scope. */
export function AgentProjectEvidence(props: Props) {
  const service = props.evidenceService ?? desktopProjectEvidenceService;
  const [searchDraft, setSearchDraft] = useState(props.view.query);
  const [page, setPage] = useState<ProjectEvidencePage>({ items: [], nextCursor: null });
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [titleError, setTitleError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<ProjectEvidenceDetail | null>(null);
  const [itemError, setItemError] = useState("");
  const [busy, setBusy] = useState<{ id: string; operation: Operation } | null>(null);
  const itemRequest = useRef<{ sequence: number; controller?: AbortController }>({ sequence: 0 });
  const retryItem = useRef<{ item: ProjectEvidenceItem; operation: Operation } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const latest = useRef(props); latest.current = props;
  const owner = JSON.stringify(props.readingOrigin);
  const ownerRef = useRef(owner); ownerRef.current = owner;
  const cursor = props.view.cursors.at(-1) ?? null;
  const queryKey = JSON.stringify([props.databaseDir, props.projectId, props.view.query, props.view.paperId, cursor,
    props.view.refreshRevision, owner]);
  const queryRef = useRef(queryKey); queryRef.current = queryKey;

  useEffect(() => { setSearchDraft(props.view.query); }, [props.view.query, owner]);
  useEffect(() => {
    if (searchDraft === props.view.query) return;
    const timer = setTimeout(() => {
      if (ownerRef.current === owner) props.onViewChange((view) => resetEvidenceSearch(view, searchDraft.trim()));
    }, 250);
    return () => clearTimeout(timer);
  }, [searchDraft, props.view.query, owner]);

  useEffect(() => {
    let disposed = false;
    let frame: number | undefined;
    const controller = new AbortController();
    const input = { databaseDir: props.databaseDir, projectId: props.projectId, query: props.view.query,
      paperId: props.view.paperId || undefined, limit: 30, cursor };
    setLoading(true); setError(""); setTitleError(""); setDetail(null);
    setPage({ items: [], nextCursor: null }); setTitles({});
    itemRequest.current.sequence++; itemRequest.current.controller?.abort(); setBusy(null); setItemError(""); retryItem.current = null;
    void withDocumentReadingDeadline(async (signal) => {
      const result = validateProjectEvidencePage(await service.query(input, signal), input);
      let names: Record<string, string> = {};
      let namesError = "";
      try { names = await service.titles({ ...input, ids: result.items.map((item) => item.paperId) }, signal); }
      catch { namesError = "论文题录读取失败或不可用，不能确认来源。请刷新；原文记录仍可查看。"; }
      return { result, names, namesError };
    }, controller, 15_000).then(({ result, names, namesError }) => {
      if (disposed || ownerRef.current !== owner) return;
      setPage(result); setTitles(names); setTitleError(namesError);
      frame = requestAnimationFrame(() => {
        if (!disposed && list.current && ownerRef.current === owner) list.current.scrollTop = latest.current.view.scrollOffset;
      });
    }).catch((failure) => {
      if (!disposed && ownerRef.current === owner) setError(failure instanceof Error && failure.message.includes("超时")
        ? "证据列表读取超时（15 秒），请重试当前项目。" : projectEvidenceError(failure, "证据列表读取失败，请重试。"));
    }).finally(() => { if (!disposed && ownerRef.current === owner) setLoading(false); });
    return () => { disposed = true; controller.abort(); if (frame !== undefined) cancelAnimationFrame(frame); };
  }, [queryKey, service]);

  useEffect(() => () => { itemRequest.current.sequence++; itemRequest.current.controller?.abort(); }, []);

  const cancelPreparation = () => {
    itemRequest.current.sequence++; itemRequest.current.controller?.abort(); setBusy(null); setItemError(""); retryItem.current = null;
  };
  const runItem = async (item: ProjectEvidenceItem, operation: Operation) => {
    const sequence = ++itemRequest.current.sequence;
    itemRequest.current.controller?.abort();
    const controller = new AbortController(); itemRequest.current.controller = controller;
    const origin = { ...props.readingOrigin };
    const owns = () => itemRequest.current.sequence === sequence && ownerRef.current === owner && queryRef.current === queryKey;
    const isCurrent = () => owns() && !controller.signal.aborted;
    retryItem.current = { item, operation }; setBusy({ id: item.id, operation }); setItemError("");
    try {
      if (operation !== "inspect" && !titles[item.paperId]) throw new Error("当前项目无法确认该论文题录，请刷新后重试；不会换用其他论文。");
      const original = await withDocumentReadingDeadline(async (signal) => validateProjectEvidenceDetail(
        await service.get({ databaseDir: props.databaseDir, projectId: props.projectId, evidenceId: item.id }, signal),
        item, props.projectId), controller, 15_000);
      if (!isCurrent()) return;
      setDetail(original);
      props.onViewChange((view) => ({ ...view, selectedId: item.id }));
      if (operation === "open") {
        props.onOpenEvidence({ paperId: original.paperId, title: titles[original.paperId],
          versionId: original.documentVersionId, anchor: original.anchor });
      } else if (operation === "ask") {
        const scope = await withDocumentReadingDeadline((signal) => prepareSavedEvidenceScope(original,
          { databaseDir: props.databaseDir, projectId: props.projectId }, props.readerService, signal, isCurrent), controller);
        if (scope && isCurrent()) props.onPrepareReadingAction("ask-saved-evidence", scope, titles[original.paperId], origin);
      }
    } catch (failure) {
      if (owns()) setItemError(projectEvidenceError(failure, "证据读取或核对失败，请重试同一条证据。"));
    } finally { if (owns()) setBusy(null); }
  };
  const refresh = () => props.onViewChange((view) => ({ ...view, refreshRevision: view.refreshRevision + 1 }));
  return <section className="agent-project-evidence" aria-label="项目已保存原文证据">
    <header><h2>已保存原文</h2><p>当前库与项目 · 用户手动保存 · 不代表本轮模型已读取或核验</p>
      <div className="agent-project-evidence__controls">
        <input aria-label="搜索已保存原文、标签或备注" placeholder="搜索原文、标签或备注" maxLength={200}
          value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
        <button onClick={refresh} disabled={loading}>刷新</button>
      </div>
      {props.view.paperId && <p>仅看：{props.view.paperTitle || props.view.paperId}
        <button onClick={() => props.onViewChange((view) => resetEvidenceSearch(view, view.query, "", ""))}>清除筛选</button></p>}
      {titleError && <p role="alert">{titleError}</p>}
      {busy && <p role="status">{busy.operation === "ask" ? "正在核对原文并准备问题…" : "正在读取已保存原文…"}
        <button onClick={cancelPreparation}>取消准备</button></p>}
      {itemError && <div role="alert"><p>{itemError}</p><button onClick={() => {
        const request = retryItem.current; if (request) void runItem(request.item, request.operation);
      }} disabled={Boolean(busy)}>重试同一证据</button></div>}
    </header>
    <div ref={list} className="agent-project-evidence__list" onScroll={(event) => {
      // Clearing the loading page can clamp the DOM scrollTop to zero; do not
      // overwrite the retained reading position with that transient event.
      if (loading) return;
      const scrollOffset = event.currentTarget.scrollTop;
      props.onViewChange((view) => ({ ...view, scrollOffset }));
    }}>
      {loading ? <p role="status">正在读取证据列表…</p> : error ? <div role="alert"><p>{error}</p><button onClick={refresh}>重试列表</button></div>
        : !page.items.length ? <p>当前条件下没有已保存原文。可在阅读工具选中原文，使用已有“保存证据”入口。</p>
        : page.items.map((item) => <article key={item.id} data-selected={props.view.selectedId === item.id}>
          <h3>{titles[item.paperId] || `论文题录不可用 · ${item.paperId}`}</h3>
          <p className="agent-project-evidence__source">第 {item.pageLabel || (item.pageIndex !== null ? item.pageIndex + 1 : "未知")} 页
            · 版本 {item.documentVersionId} · 保存于 {new Date(item.createdAtMs).toLocaleString()}</p>
          {item.anchorState === "corrupt" ? <p role="alert">锚点损坏，无法打开；不会影响其他记录。</p>
            : <blockquote>{detail?.id === item.id ? detail.anchor.quote : item.quotePreview}</blockquote>}
          {(item.label || item.noteText) && <p className="agent-project-evidence__note">用户记录：{item.label} {item.noteText}</p>}
          <div className="agent-project-evidence__actions">
            <button disabled={Boolean(busy) || item.anchorState !== "stored"} onClick={() => void runItem(item, "inspect")}>展开原文</button>
            <button disabled={Boolean(busy) || item.anchorState !== "stored" || !titles[item.paperId]} onClick={() => void runItem(item, "open")}>查看原文</button>
            <button disabled={Boolean(busy) || item.anchorState !== "stored" || !titles[item.paperId]} onClick={() => void runItem(item, "ask")}>以此证据提问</button>
            <button onClick={() => props.onViewChange((view) => resetEvidenceSearch(view, view.query, item.paperId, titles[item.paperId] || item.paperId))}>仅看这篇论文</button>
          </div>
        </article>)}
    </div>
    <footer><span>第 {props.view.cursors.length} 页 · 本页 {page.items.length} 条{page.nextCursor ? " · 还有下一页" : ""}</span>
      <button disabled={loading || props.view.cursors.length < 2} onClick={() => props.onViewChange((view) => changeEvidencePage(view, null, "previous"))}>上一页</button>
      <button disabled={loading || !page.nextCursor} onClick={() => props.onViewChange((view) => changeEvidencePage(view, page.nextCursor, "next"))}>下一页</button>
    </footer>
  </section>;
}
