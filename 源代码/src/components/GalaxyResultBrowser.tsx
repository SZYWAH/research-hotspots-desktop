import { useCallback, useEffect, useMemo, useRef, useState, type Ref } from "react";
import type { App17GalaxyPayload, Paper } from "../types";
import { getPapersByIds } from "../lib/desktop";
import { createGalaxyResultLoadGuard, createGalaxyResultPresentation, galaxyResultScopeKey,
  type GalaxyResultScope, type GalaxyResultPresentation } from "../lib/galaxyResultPresentation";
import { App17GalaxyCanvas, type GalaxyBirthObserverDiagnostics } from "./App17GalaxyCanvas";
import "./galaxyResultBrowser.css";
import type { AgentHotspotViewState } from "../lib/agentResearchWorkspace";

const PAGE_SIZE = 24;
const command = { kind: "fit" as const, nonce: 0 };
const noop = () => undefined;
const initialCamera = { center: [0, 0, 0] as [number, number, number], distance: 4, azimuth: Math.PI / 4, elevation: Math.PI / 3 };
type Props = {
  scope: GalaxyResultScope;
  expanded: boolean;
  expandButtonRef?: Ref<HTMLButtonElement>;
  loadPayload: (snapshotId: string) => Promise<App17GalaxyPayload>;
  onToggleExpanded: () => void;
  onOpenHotspot: (hotspotId: string) => void;
  onOpenPaper: (paper: Paper) => void;
  onOpenSemantic: () => void;
  onRefresh: () => Promise<void>;
  onObserve?: () => void;
  onUseHotspot?: (hotspotId: string, label: string) => void;
  initialViewState?: AgentHotspotViewState;
  onViewStateChange?: (state: AgentHotspotViewState) => void;
  focusRequest?: { hotspotId: string; nonce: number } | null;
  onFocusRequestHandled?: (nonce: number) => void;
};

/** The production entry consumes only the current project's exact committed snapshot. */
export function GalaxyResultBrowser(props: Props) {
  return <GalaxyResultSession key={galaxyResultScopeKey(props.scope)} {...props} />;
}

function GalaxyResultSession({ scope, expanded, expandButtonRef, loadPayload, onToggleExpanded, onOpenHotspot,
  onOpenPaper, onOpenSemantic, onRefresh, onObserve, onUseHotspot, initialViewState, onViewStateChange, focusRequest, onFocusRequestHandled }: Props) {
  const [presentation, setPresentation] = useState<GalaxyResultPresentation | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const initialView = useRef(initialViewState);
  const [focusId, setFocusId] = useState(initialViewState?.focusId ?? "");
  const [hotspotQuery, setHotspotQuery] = useState(initialViewState?.query ?? "");
  const [page, setPage] = useState(initialViewState?.page ?? 0);
  const [selectedPaperId, setSelectedPaperId] = useState(initialViewState?.selectedPaperId ?? "");
  const viewChangeRef = useRef(onViewStateChange);
  viewChangeRef.current = onViewStateChange;
  useEffect(() => { viewChangeRef.current?.({ focusId, page, query: hotspotQuery, selectedPaperId }); },
    [focusId, page, hotspotQuery, selectedPaperId]);
  const [paperRetry, setPaperRetry] = useState(0);
  const [paperPage, setPaperPage] = useState<{ key: string; rows: Paper[]; error: string } | null>(null);
  const [fitNonce, setFitNonce] = useState(0);
  const [canvasError, setCanvasError] = useState("");
  const [canvasRetry, setCanvasRetry] = useState(0);
  const [diagnostics, setDiagnostics] = useState<GalaxyBirthObserverDiagnostics | null>(null);
  const handledFocusRequest = useRef<number | undefined>(undefined);
  const loadRef = useRef(loadPayload);
  loadRef.current = loadPayload;
  const guard = useRef(createGalaxyResultLoadGuard());
  const selectedRowRef = useRef<HTMLLIElement | null>(null);
  const scopeKey = galaxyResultScopeKey(scope);
  useEffect(() => {
    const token = guard.current.begin(scopeKey);
    const currentGuard = guard.current;
    setPresentation(null); setError(""); setDiagnostics(null); setCanvasError("");
    if (!initialView.current) setFocusId("");
    void loadRef.current(scope.snapshotId).then((payload) => {
      if (!currentGuard.accepts(token, scopeKey)) return;
      const next = createGalaxyResultPresentation(payload, scope);
      setPresentation(next);
      if (initialView.current && !next.paperIdsByHotspot.has(initialView.current.focusId)) { setFocusId(""); setPage(0); }
      initialView.current = undefined;
    }).catch((reason: unknown) => {
      if (currentGuard.accepts(token, scopeKey)) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => currentGuard.invalidate();
  }, [scopeKey, retry]);

  const focused = presentation?.hotspots.find((hotspot) => hotspot.id === focusId);
  const paperIds = useMemo(() => presentation?.paperIdsByHotspot.get(focusId) ?? [], [presentation, focusId]);
  const paperPageKey = JSON.stringify([scopeKey, focusId, page, retry, paperRetry]);
  useEffect(() => {
    let disposed = false;
    if (!focused) { setPaperPage(null); return; }
    const ids = paperIds.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    void getPapersByIds(scope.databaseDir, scope.projectId, ids).then((rows) => {
      if (disposed) return;
      const requested = new Set(ids);
      const byId = new Map(rows.filter((paper) => requested.has(paper.id)).map((paper) => [paper.id, paper]));
      const ordered = ids.flatMap((id) => byId.has(id) ? [byId.get(id)!] : []);
      setPaperPage({ key: paperPageKey, rows: ordered,
        error: ordered.length < ids.length ? "部分论文已不可用。这里只展示能按真实 ID 读取的文献；请刷新结果。" : "" });
    }).catch((reason: unknown) => {
      if (!disposed) setPaperPage({ key: paperPageKey, rows: [], error: reason instanceof Error ? reason.message : String(reason) });
    });
    return () => { disposed = true; };
  }, [scopeKey, presentation, focusId, page, paperRetry]);
  const currentPage = paperPage?.key === paperPageKey ? paperPage : null;
  useEffect(() => {
    if (selectedPaperId && currentPage) selectedRowRef.current?.scrollIntoView({ block: "nearest", behavior: "auto" });
  }, [selectedPaperId, currentPage]);
  const pageCount = Math.max(1, Math.ceil(paperIds.length / PAGE_SIZE));
  const chooseHotspot = useCallback((id: string) => {
    setFocusId(presentation?.paperIdsByHotspot.has(id) ? id : "");
    setPage(0); setSelectedPaperId(""); setDiagnostics(null);
  }, [presentation]);
  useEffect(() => {
    if (!presentation || !focusRequest || handledFocusRequest.current === focusRequest.nonce) return;
    handledFocusRequest.current = focusRequest.nonce;
    chooseHotspot(focusRequest.hotspotId);
    onFocusRequestHandled?.(focusRequest.nonce);
  }, [presentation, focusRequest, chooseHotspot, onFocusRequestHandled]);
  const choosePaper = useCallback((id: string) => {
    const index = paperIds.indexOf(id);
    if (index < 0) return;
    setSelectedPaperId(id); setPage(Math.floor(index / PAGE_SIZE));
  }, [paperIds]);
  const matchingHotspots = presentation?.hotspots.filter((hotspot) => hotspot.id === focusId
    || `${hotspot.title} ${hotspot.label} ${hotspot.field} ${hotspot.keywords.join(" ")}`.toLocaleLowerCase()
      .includes(hotspotQuery.trim().toLocaleLowerCase())) ?? [];
  const refreshSnapshot = () => {
    const currentGuard = guard.current;
    const token = currentGuard.begin(scopeKey);
    void onRefresh().then(() => {
      if (currentGuard.accepts(token, scopeKey)) setRetry((value) => value + 1);
    }).catch((reason: unknown) => {
      if (currentGuard.accepts(token, scopeKey)) setError(reason instanceof Error ? reason.message : String(reason));
    });
  };

  return <div className="galaxy-result-browser" data-galaxy-result-snapshot={scope.snapshotId}>
    <header className="pipeline-birth-observer-header">
      <div><div className="panel-title">建模结果 · 知识星河</div>
        <p>先选择热点，再阅读该热点的论文和证据；这里展示已提交结果，不播放建模动画。</p></div>
      <div className="galaxy-result-actions">
        <button className="secondary-action h-8 px-3" onClick={onOpenSemantic}>原有语义星图</button>
        <button className="secondary-action h-8 px-3" onClick={() => onOpenHotspot(focusId)}>热点证据列表</button>
        <button ref={expandButtonRef} className="secondary-action h-8 px-3" aria-pressed={expanded} onClick={onToggleExpanded}>
          {expanded ? "退出铺满" : "铺满查看"}</button>
      </div>
    </header>
    {!presentation ? <div className="galaxy-result-message" role="status">
      <p>{error || "正在读取并校验当前项目的正式快照…"}</p>
      {error && <div className="galaxy-result-actions">
        <button className="secondary-action h-8 px-3" onClick={() => setRetry((value) => value + 1)}>重试载入</button>
        <button className="secondary-action h-8 px-3" onClick={refreshSnapshot}>刷新项目快照</button>
      </div>}
    </div> : <>
      <div className="galaxy-result-controls">
        <input className="field-control" aria-label="搜索结果热点" placeholder="搜索热点名称、关键词或领域"
          value={hotspotQuery} onChange={(event) => setHotspotQuery(event.target.value)} />
        <select className="field-control" aria-label="选择结果热点" value={focusId} onChange={(event) => chooseHotspot(event.target.value)}>
          <option value="">全局 · {presentation.hotspots.length} 个真实热点</option>
          {matchingHotspots.map((hotspot) => <option key={hotspot.id} value={hotspot.id}>
            {hotspot.title || hotspot.label || hotspot.id} · {hotspot.paperCount.toLocaleString()} 篇</option>)}
        </select>
        <button className="secondary-action h-8 px-3" onClick={() => chooseHotspot("")} disabled={!focusId}>查看全局</button>
        <button className="secondary-action h-8 px-3" onClick={() => setFitNonce((value) => value + 1)}>适配当前</button>
      </div>
      <div className={`galaxy-result-content ${focused ? "has-focus" : ""}`}>
        <div className="galaxy-result-viewport">
          {!canvasError ? <App17GalaxyCanvas key={canvasRetry} active payload={presentation.payload}
            selectedId="" visualMode="galaxy" presentationMode="birth-observer"
            birthVisualState={presentation.visual} birthMountMode="hydrate-latest"
            birthHandoffPayload={presentation.payload} resultPresentation={presentation}
            birthObserverFramingMode={focusId ? "primary" : "global"} birthReviewFocusHotspotId={focusId}
            birthObserverExpanded={expanded} birthCameraFitNonce={fitNonce}
            initialCameraPose={initialCamera} command={command} detailedAssetMode="native" labelsVisible={false}
            onSelect={chooseHotspot} onSelectPaper={choosePaper} onClearSelection={noop}
            onBirthDiagnostics={setDiagnostics} onRuntimeError={setCanvasError} />
            : <div className="galaxy-result-message" role="alert"><p>星河暂时不可用：{canvasError}</p>
              <p>热点选择、论文列表与阅读入口仍可使用。</p>
              <button className="secondary-action h-8 px-3" onClick={() => { setCanvasError(""); setCanvasRetry((value) => value + 1); }}>重试星河</button></div>}
          <div className="galaxy-result-caption">
            <strong>{focused ? focused.title || focused.label : "选择一个热点，查看它的论文"}</strong>
            <span>艺术展示 · 空间位置与旋臂分区不代表语义距离或研究关联</span>
            <span>光晕与背景为非数据装饰；热点大小和亮度轻微参考真实论文数。</span>
          </div>
        </div>
        {focused && <aside className="galaxy-result-papers" aria-label="所选热点论文">
          <h3>{focused.title || focused.label}</h3>
          <p>{focused.field} · {focused.paperCount.toLocaleString()} 篇真实归属论文</p>
          {onUseHotspot && <button className="primary-action h-8 px-3" onClick={() => onUseHotspot(focused.id, focused.title || focused.label || focused.id)}>以此热点提问</button>}
          {focused.summary && <p className="galaxy-result-summary">{focused.summary}</p>}
          {focused.keywords.length > 0 && <p>{focused.keywords.slice(0, 6).join(" · ")}</p>}
          <button className="secondary-action h-8 px-3" onClick={() => onOpenHotspot(focused.id)}>查看热点结论与证据</button>
          <p className="galaxy-result-list-hint">星点按密度显示；完整成员可在下方分页阅读。点击论文星可定位到对应条目。</p>
          {!currentPage ? <p role="status">正在读取论文标题…</p> : <>
            {currentPage.error && <div role="alert"><p>{currentPage.error}</p><button className="secondary-action h-8 px-3"
              onClick={() => setPaperRetry((value) => value + 1)}>重试论文列表</button></div>}
            <ol className="galaxy-result-paper-list">
              {currentPage.rows.map((paper) => <li key={paper.id}
                ref={paper.id === selectedPaperId ? selectedRowRef : undefined}
                className={paper.id === selectedPaperId ? "is-selected" : ""}>
                <button onClick={() => onOpenPaper(paper)} title="打开文献详情与阅读入口">
                  <strong>{paper.title || paper.id}</strong><span>{paper.year ?? "年份未知"} · {paper.source} · 详情 / 阅读 →</span>
                </button>
              </li>)}
            </ol>
          </>}
          <div className="galaxy-result-pagination">
            <button className="secondary-action h-8 px-3" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>上一页</button>
            <span>{page + 1} / {pageCount}</span>
            <button className="secondary-action h-8 px-3" disabled={page + 1 >= pageCount} onClick={() => setPage((value) => value + 1)}>下一页</button>
          </div>
        </aside>}
      </div>
      <footer className="galaxy-result-footer">
        <span>快照文献 {presentation.payload.paperCount.toLocaleString()} · 真实热点 {presentation.hotspots.length}
          {` · 当前可见论文 ${focusId ? diagnostics?.visiblePaperCount.toLocaleString() ?? "计算中" : "0"}`}</span>
        <details><summary>结果信息</summary>
          <p>快照：{scope.snapshotId}</p><p>来源：{presentation.payload.source || "V20"} · {presentation.payload.generatedAt}</p>
          <p>成员数量按该快照的完整论文归属统计，不以历史热点摘要计数作为成员总数。</p>
          <p>身份替换：{diagnostics?.identityReplacementCount ?? 0}；不修改 V20 坐标或归属。</p>
          {onObserve && <button className="secondary-action h-8 px-3" onClick={onObserve}>查看原建模观测记录</button>}
        </details>
      </footer>
    </>}
  </div>;
}
