import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { App17GalaxyCanvas, type GalaxyBirthObserverDiagnostics, type GalaxyPerformanceSnapshot, type GalaxyCameraPose } from "./App17GalaxyCanvas";
import { createGalaxyBirthArtReviewFixture } from "../lib/galaxyBirthArtReviewFixture";
import { createGalaxyBirthArtisticLayout, mapGalaxyBirthArtisticPaperPosition, type GalaxyBirthArtLayoutMode } from "../lib/galaxyBirthArtisticLayout";
import { createGalaxyBirthMacroLayout, mapMacroPaperPosition } from "../lib/galaxyBirthMacroLayout";
import { createGalaxyBirthOrganicMacroLayout, createGalaxyBirthOrganicMacroLayoutV3,
  mapOrganicMacroPaperPosition } from "../lib/galaxyBirthOrganicMacroLayout";
import { GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS, normalizeGalaxyBirthOrganicReviewFocus,
  type GalaxyBirthOrganicReviewFocus } from "../lib/galaxyBirthOrganicReviewFocus";
import { reduceGalaxyBirthVisualState, type GalaxyBirthVisualStateV1 } from "../lib/galaxyBirthVisualState";
import { createModelingPreviewRuntimeController } from "../lib/modelingPreviewRuntime";
import type { GalaxyBirthPresentationAdapter } from "../lib/galaxyBirthCanvasState";
import { sampleNebulaBirthPosition } from "../visuals/galaxyBirthNebula/nebulaDensityField";
import "./galaxyBirthArtReview.css";

const noop = () => undefined;
const command = { kind: "fit" as const, nonce: 0 };
const sampleCamera = { center: [0, 0, 0] as [number, number, number], distance: 4, azimuth: Math.PI / 4, elevation: Math.PI / 3 };
const cloneCameraPose = (pose: GalaxyCameraPose): GalaxyCameraPose => ({ ...pose, center: [...pose.center] });
const phaseLabels = { chaos: "星云初生", condensing: "论文凝聚", attracting: "星系形成", stabilizing: "稳定成系", complete: "星系已形成" };

/** DEV-only real geometry sample. Never mounts App or invokes the user's database. */
export default function GalaxyBirthArtReview({ staticGate = false }: { staticGate?: boolean }) {
  const [run, setRun] = useState(1);
  const [mode, setMode] = useState<GalaxyBirthArtLayoutMode>(staticGate ? "artistic-galaxy" : "artistic-spiral");
  const [baseline, setBaseline] = useState(false);
  const [clarity, setClarity] = useState<"before" | "after">("after");
  const [macroVariant, setMacroVariant] = useState<"organic-v3" | "organic-v2" | "legacy">("organic-v3");
  const [fixedCameraPose, setFixedCameraPose] = useState<GalaxyCameraPose | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [mountMode, setMountMode] = useState<"live-run" | "hydrate-latest">(staticGate ? "hydrate-latest" : "live-run");
  const [paused, setPaused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [framing, setFraming] = useState<"auto" | "global" | "primary">(staticGate ? "global" : "auto");
  const [organicFocus, setOrganicFocus] = useState<GalaxyBirthOrganicReviewFocus>(GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS);
  const [softLayers, setSoftLayers] = useState({ dust: true, optical: true, clouds: true,
    macro: true, background: true });
  const [fitNonce, setFitNonce] = useState(0);
  const [skipNonce, setSkipNonce] = useState(0);
  const [visual, setVisual] = useState<GalaxyBirthVisualStateV1 | null>(null);
  const [diagnostics, setDiagnostics] = useState<GalaxyBirthObserverDiagnostics | null>(null);
  const [performanceSnapshot, setPerformanceSnapshot] = useState<GalaxyPerformanceSnapshot | null>(null);
  const [inspect, setInspect] = useState(false);
  const [queries, setQueries] = useState(0);
  const [runtimeError, setRuntimeError] = useState("");
  const [toolbarAwake, setToolbarAwake] = useState(true);
  const holdAtRef = useRef<number | null>(null);
  const holdAtPhaseRef = useRef<string | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const latestCameraPoseRef = useRef<GalaxyCameraPose | null>(null);
  const fixture = useMemo(() => createGalaxyBirthArtReviewFixture(run), [run]);
  const finalVisual = useMemo(() => reduceGalaxyBirthVisualState(null, { snapshot: fixture.complete })!, [fixture]);
  const layout = useMemo(() => createGalaxyBirthArtisticLayout(finalVisual.hotspots), [finalVisual]);
  const organicMacroV3 = useMemo(() => staticGate ? createGalaxyBirthOrganicMacroLayoutV3(finalVisual.hotspots) : null,
    [staticGate, finalVisual]);
  const organicMacroV2 = useMemo(() => staticGate ? createGalaxyBirthOrganicMacroLayout(finalVisual.hotspots) : null,
    [staticGate, finalVisual]);
  const legacyMacro = useMemo(() => staticGate ? createGalaxyBirthMacroLayout(finalVisual.hotspots) : null,
    [staticGate, finalVisual]);
  const organicMacro = macroVariant === "organic-v3" ? organicMacroV3 : organicMacroV2;
  const macroLayout = macroVariant === "legacy" ? legacyMacro : organicMacro;
  const organicReview = staticGate && mode === "artistic-galaxy" && macroVariant !== "legacy" && Boolean(organicMacro);
  const resolvedOrganicFocus = organicReview && organicMacro
    ? normalizeGalaxyBirthOrganicReviewFocus(organicFocus, organicMacro.hotspots)
    : GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS;
  const focusedHotspotId = resolvedOrganicFocus.mode === "hotspot" ? resolvedOrganicFocus.hotspotId : "";
  const reviewHotspots = useMemo(() => finalVisual.hotspots.slice()
    .sort((left, right) => right.paperCount - left.paperCount || left.hotspotId.localeCompare(right.hotspotId)), [finalVisual]);
  const focusedHotspot = reviewHotspots.find((hotspot) => hotspot.hotspotId === focusedHotspotId);
  const chooseOrganicHotspot = useCallback((hotspotId: string) => {
    setOrganicFocus(organicMacro?.hotspots.has(hotspotId)
      ? { mode: "hotspot", hotspotId } : GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS);
  }, [organicMacro]);
  const changeLayout = useCallback((next: GalaxyBirthArtLayoutMode) => {
    setOrganicFocus(GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS);
    if (mode === "artistic-galaxy" || next === "artistic-galaxy") setFraming("global");
    setMode(next);
  }, [mode]);
  const artDirection = useMemo(() => staticGate ? {
    gate: "static-A" as const, revision: "macro-gate-A" as const,
    descriptors: Array.from((mode === "artistic-galaxy" && macroLayout ? macroLayout : layout).morphologyDescriptors.values()),
    macroLayout: mode === "artistic-galaxy" ? macroLayout : null,
    clarity, softLayers,
  } : undefined, [staticGate, layout, macroLayout, mode, clarity, softLayers]);
  const adapter = useMemo<GalaxyBirthPresentationAdapter>(() => ({
    mode, sourceFingerprint: fixture.metadata.geometryFingerprintSha256,
    paper: (paperId, hotspotId, raw) => mode === "artistic-galaxy" && macroLayout
      ? "kind" in macroLayout
        ? mapOrganicMacroPaperPosition(macroLayout, { paperId, hotspotId, targetPosition: raw })!
        : mapMacroPaperPosition(macroLayout, { paperId, hotspotId, targetPosition: raw })!
      : mapGalaxyBirthArtisticPaperPosition(layout, { paperId, hotspotId, targetPosition: raw }, mode) ?? raw,
    hotspot: (id, raw) => {
      if (mode !== "artistic-galaxy" || !macroLayout) return { ...raw };
      const entry = macroLayout.hotspots.get(id);
      if (!entry) throw new RangeError(`Unknown artistic-galaxy hotspot: ${id}`);
      return { ...entry.center };
    },
    birth: (paperId) => { const p = sampleNebulaBirthPosition(paperId); return { x: p[0], y: p[1], z: p[2] }; },
  }), [fixture, layout, macroLayout, mode]);

  useEffect(() => {
    let disposed = false;
    let current: GalaxyBirthVisualStateV1 | null = null;
    let authority = mountMode === "hydrate-latest" ? fixture.complete : fixture.base;
    let queryCount = 0;
    setVisual(null); setDiagnostics(null); setQueries(0); setRuntimeError("");
    const runtime = createModelingPreviewRuntimeController({
      databaseDir: "in-memory://anonymous-art-review", projectId: fixture.base.projectId,
      scopeKey: fixture.base.operationId, recoveryIntervalMs: 2_000,
    }, {
      querySnapshot: async () => { if (!disposed) setQueries(++queryCount); return authority; },
      listen: async () => () => undefined,
    });
    const unsubscribe = runtime.subscribe((state) => {
      if (disposed) return;
      const next = reduceGalaxyBirthVisualState(current, {
        snapshot: state.snapshot, updateMeta: state.updateMeta, lastEventKind: state.lastEventKind,
      });
      if (current !== next) { current = next; setVisual(next); }
    });
    runtime.start();
    // This is an explicitly labelled completed-data replay, not simulated backend work.
    const publishFinal = setTimeout(() => { authority = fixture.complete; void runtime.queryNow("explicit-refresh"); }, 800);
    const poll = setInterval(() => { void runtime.queryNow("periodic-poll"); }, 2_000);
    return () => { disposed = true; clearTimeout(publishFinal); clearInterval(poll); unsubscribe(); runtime.dispose(); };
  }, [fixture, mountMode]);

  useEffect(() => {
    if (!expanded) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const exit = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", exit);
    return () => { document.body.style.overflow = oldOverflow; window.removeEventListener("keydown", exit); expandButton.current?.focus(); };
  }, [expanded]);
  useEffect(() => () => { if (idleTimer.current) clearTimeout(idleTimer.current); }, []);

  const wakeToolbar = useCallback(() => {
    setToolbarAwake(true);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setToolbarAwake(false), 4_000);
  }, []);
  const replay = useCallback((hold: number | null = null, hydrate = false) => {
    holdAtRef.current = hold; holdAtPhaseRef.current = null;
    latestCameraPoseRef.current = null; setCameraReady(false); setFixedCameraPose(null);
    setMountMode(staticGate || hydrate ? "hydrate-latest" : "live-run");
    setOrganicFocus(GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS);
    setPaused(false); setFraming(staticGate ? "global" : "auto"); setSkipNonce(0); setRun((value) => value + 1);
  }, [staticGate]);
  const onDiagnostics = useCallback((next: GalaxyBirthObserverDiagnostics) => {
    setDiagnostics(next);
    if ((holdAtRef.current !== null && next.playbackTimeMs >= holdAtRef.current)
      || (holdAtPhaseRef.current !== null && next.narrativePhase === holdAtPhaseRef.current)) {
      holdAtRef.current = null; holdAtPhaseRef.current = null; setPaused(true);
    }
  }, []);
  const onCameraPoseChange = useCallback((pose: GalaxyCameraPose) => {
    latestCameraPoseRef.current = cloneCameraPose(pose);
    setCameraReady(true);
  }, []);
  const changeBaseline = useCallback(() => {
    const currentPose = fixedCameraPose ?? latestCameraPoseRef.current;
    if (!currentPose) return;
    // Both branches hydrate the same completed geometry under one captured
    // rendered viewpoint. Never compare two independently fitted replays.
    setFixedCameraPose(cloneCameraPose(currentPose));
    holdAtRef.current = null; holdAtPhaseRef.current = null;
    setCameraReady(false); setBaseline((value) => !value);
    setMountMode("hydrate-latest"); setPaused(false); setSkipNonce(0);
    setFraming(diagnostics?.cameraFramingMode === "primary" ? "primary" : "global");
    setRun((value) => value + 1);
  }, [fixedCameraPose, diagnostics?.cameraFramingMode]);
  const releaseFixedCamera = useCallback(() => {
    setFixedCameraPose(null);
    setFitNonce((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const review = {
      label: staticGate ? "开发静态样片 · 门 A · 运动尚未接入" : "开发样片 · 已完成数据回放 · 非实时建模", size: fixture.size,
      sourceFingerprint: fixture.metadata.geometryFingerprintSha256,
      diagnostics, performanceSnapshot, queries, paused, expanded, mode, baseline, fixedCameraPose, clarity, softLayers,
      layoutFingerprint: mode === "artistic-galaxy" ? macroLayout?.layoutFingerprint : null,
      replay, holdAt: (ms: number) => { holdAtRef.current = ms; },
      pause: setPaused, setExpanded, setFraming, setMode, setClarity, setSoftLayers,
      compareCompleted: changeBaseline, releaseFixedCamera,
      skip: () => setSkipNonce((value) => value + 1),
    };
    const target = window as Window & { __sideraBirthArtReview?: typeof review };
    target.__sideraBirthArtReview = review;
    return () => { if (target.__sideraBirthArtReview === review) delete target.__sideraBirthArtReview; };
  }, [staticGate, fixture, diagnostics, performanceSnapshot, queries, paused, expanded, mode, baseline, fixedCameraPose, clarity, softLayers, macroLayout, replay, changeBaseline, releaseFixedCamera]);

  return <main className={`birth-art-review ${expanded ? "is-expanded" : ""} ${toolbarAwake ? "toolbar-awake" : ""}`}
    onPointerMove={wakeToolbar} onFocusCapture={wakeToolbar}>
    <div className="birth-art-heading"><span>SIDERA / VISUAL LAB</span><strong>{staticGate ? "整体知识星河 · 静态质感门 A" : "星系诞生 · 美术评审"}</strong>
      <small>{staticGate ? "静态待确认 · 门 B/C 尚未实施 · 不接真实流水线" : "开发样片 · 已完成数据回放 · 非实时建模"}</small></div>
    <section className="birth-art-stage">
      <div className="birth-art-canvas">
        {visual?.runKey.generation === run && <App17GalaxyCanvas key={`${run}-${baseline}`} active payload={fixture.payload}
          selectedId="" visualMode="galaxy" presentationMode="birth-observer" birthVisualState={visual}
          birthMountMode={mountMode} birthHandoffPayload={visual.handoffReady ? fixture.payload : null}
          birthPresentationAdapter={baseline ? undefined : adapter}
          birthReviewFixedCameraPose={fixedCameraPose}
          birthReviewArtDirection={artDirection}
          birthMotionPaused={paused} birthCameraFitNonce={fitNonce} birthSkipNonce={skipNonce}
          birthObserverExpanded={expanded} birthObserverFramingMode={organicReview ? focusedHotspotId ? "primary" : "global" : framing}
          birthReviewFocusHotspotId={organicReview ? focusedHotspotId : ""}
          onBirthDiagnostics={onDiagnostics} onPerformanceSnapshot={setPerformanceSnapshot}
          onCameraPoseChange={onCameraPoseChange}
          onRuntimeError={setRuntimeError} detailedAssetMode="native" command={command}
          onSelect={organicReview ? chooseOrganicHotspot : noop} onClearSelection={noop}
          initialCameraPose={fixedCameraPose ?? sampleCamera}
          labelsVisible={false} />}
      </div>
      <header className="birth-art-toolbar">
        {!staticGate && <><button onClick={() => replay()}>重新播放</button>
          <button aria-pressed={paused} onClick={() => setPaused((value) => !value)}>{paused ? "继续画面" : "暂停画面"}</button>
          <button onClick={() => setSkipNonce((value) => value + 1)}>立即完成</button></>}
        <select aria-label="展示布局" value={mode} disabled={baseline} onChange={(event) => changeLayout(event.target.value as GalaxyBirthArtLayoutMode)}>
          {staticGate && <><option value="artistic-galaxy">艺术星河 · 宽阔四臂</option><option value="artistic-morphology">原多形态布局</option></>}
          {(!staticGate || mode === "artistic-spiral") && <option value="artistic-spiral">{staticGate ? "旧双旋臂对照" : "艺术星系"}</option>}<option value="semantic">真实语义布局</option>
        </select>
        {organicReview && <select aria-label="选择热点" value={focusedHotspotId}
          onChange={(event) => chooseOrganicHotspot(event.target.value)}>
          <option value="">选择热点 · 全局</option>
          {reviewHotspots.map((hotspot) => <option key={hotspot.hotspotId} value={hotspot.hotspotId}>
            {hotspot.label} · {hotspot.paperCount} 篇</option>)}
        </select>}
        <button disabled={Boolean(fixedCameraPose)} onClick={() => organicReview
          ? chooseOrganicHotspot(focusedHotspotId ? "" : organicMacro?.primaryHotspotId ?? "")
          : setFraming(diagnostics?.cameraFramingMode === "primary" ? "global" : "primary")}>
          {organicReview ? focusedHotspotId ? "查看全局" : "进入主热点"
            : diagnostics?.cameraFramingMode === "primary" ? "查看全局" : "进入主热点"}</button>
        <button onClick={releaseFixedCamera}>{fixedCameraPose ? "解除同机位 · 适配当前" : "适配当前"}</button>
        {staticGate && <button aria-pressed={clarity === "after"}
          onClick={() => setClarity((value) => value === "after" ? "before" : "after")}>
          {clarity === "after" ? "清晰星核：新配置" : "清晰星核：前版配置"}</button>}
        {!staticGate && <button disabled={!cameraReady} aria-pressed={baseline} onClick={changeBaseline}>{baseline ? "同机位看新样片" : "同机位看旧效果"}</button>}
        <button ref={expandButton} className="always-visible" onClick={() => setExpanded((value) => !value)}>{expanded ? "退出铺满 Esc" : "铺满观测"}</button>
      </header>
      {runtimeError && <div role="alert" className="birth-art-error">样片错误：{runtimeError}<button onClick={() => replay()}>重试</button></div>}
      <div className="birth-art-caption">
        <span className="birth-art-eyebrow">{staticGate ? "GATE A / STATIC ART REVIEW" : fixedCameraPose ? "同机位完成态对照" : baseline ? "上一版观测站展示 · 同一真实数据" : "NEBULA / A REAL LIBRARY, AN ARTISTIC JOURNEY"}</span>
        <h1>{staticGate ? organicReview && focusedHotspot ? `${focusedHotspot.label} · 近景`
          : diagnostics?.cameraFramingMode === "primary" ? "主星系 · 近景"
            : mode === "artistic-galaxy" ? macroVariant === "legacy" ? "知识星河 · 旧四臂对照"
              : macroVariant === "organic-v2" ? "知识星河 · 旧整体对照" : "知识星河 · 整体全局"
              : "深空 · 全局" : phaseLabels[diagnostics?.narrativePhase ?? "chaos"]}</h1>
        <p>{baseline ? "旧版展示含尺度展开，不等同于原始 V20 语义距离"
          : (diagnostics?.presentationMode ?? mode) === "artistic-galaxy" ? "艺术展示 · 空间位置与旋臂分区不代表语义距离或研究关联"
          : (diagnostics?.presentationMode ?? mode).startsWith("artistic-") ? "艺术展示 · 星系内部位置不代表语义距离" : "真实语义布局 · 论文位置来自固定 V20 快照"}</p>
        {organicReview ? <p>{focusedHotspot
          ? `聚焦 ${focusedHotspot.label} · 仅展示其所属论文星；其他热点为低亮远景。`
          : "全局数据星点仅为 160 颗真实热点星，论文星不显示；热点光晕轻微参考真实论文数。纤维光丝、云气与背景均为不可拾取的非数据环境。"}</p>
          : staticGate && <p>背景、臂间细星、星河中心、云气与盘面光场为装饰，不计入论文数量；本门不播放环绕、自转或汇入。</p>}
        {!baseline && paused && diagnostics && diagnostics.presentationMode !== mode && <p>布局切换已排队，继续画面后生效。</p>}
        {fixedCameraPose && <p>机位已固定；解除后可旋转、缩放并重新适配。</p>}
        <p className="birth-art-counts">25,463 篇文献 <i/> 160 个真实热点 <i/> 当前显示 {diagnostics?.visiblePaperCount.toLocaleString() ?? 0} 颗论文星</p>
        {!staticGate && <div className="birth-art-stages" aria-label="固定画面评审">
          <button onClick={() => replay(2_000)}>01 星云</button><button onClick={() => replay(8_000)}>02 凝聚</button>
          <button onClick={() => replay(22_000)}>03 汇入</button><button onClick={() => replay(null, true)}>04 近景</button>
        </div>}
      </div>
      <footer className="birth-art-footer"><span>固定真实快照 · 6,401 预览实体 · {staticGate ? "静态审美待确认" : paused ? "画面暂停" : "实时渲染"}</span>
        <button onClick={() => setInspect((value) => !value)}>{inspect ? "收起诊断" : "展开诊断"}</button></footer>
      {inspect && <div className="birth-art-diagnostics">
        {staticGate && <fieldset><legend>软层隔离 · 不改变布局与机位</legend>
          {([['dust', '微尘'], ['optical', '热点聚合光晕／近景盘面'], ['clouds', '局部云片'],
            ['macro', '星河纤维光丝'], ['background', '深空背景']] as const).map(([key, label]) =>
            <label key={key}><input type="checkbox" checked={softLayers[key]} onChange={(event) => setSoftLayers((previous) => ({ ...previous, [key]: event.target.checked }))}/>{label}　</label>)}
          <button onClick={() => changeLayout("artistic-spiral")}>旧双旋臂布局对照</button>
          <button aria-pressed={macroVariant === "organic-v2"} onClick={() => { setOrganicFocus(GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS); setFraming("global"); setMacroVariant((value) => value === "organic-v2" ? "organic-v3" : "organic-v2"); setMode("artistic-galaxy"); }}>
            {macroVariant === "organic-v2" ? "返回新版整体星河" : "查看旧整体星河"}</button>
          <button aria-pressed={macroVariant === "legacy"} onClick={() => { setOrganicFocus(GALAXY_BIRTH_ORGANIC_GLOBAL_FOCUS); setFraming("global"); setMacroVariant((value) => value === "legacy" ? "organic-v3" : "legacy"); setMode("artistic-galaxy"); }}>
            {macroVariant === "legacy" ? "返回新版整体星河" : "查看旧等距四臂"}</button>
          {organicReview && <p>热点目录 {diagnostics?.macroArt?.hotspotCatalogCount ?? 160} · 视口内 {diagnostics?.macroArt?.hotspotInFrustumCount ?? "待测"} · 投影重叠组 {diagnostics?.macroArt?.hotspotOverlapGroupCount ?? "待测"} · 可见论文 {diagnostics?.visiblePaperCount ?? 0}</p>}
          <p>清晰星核配置切换保持机位；不同全局布局为相同占屏目标的构图对照，不是同坐标对照。静态门不播放任何自动运动。</p>
        </fieldset>}
        <pre>{JSON.stringify({ metadata: fixture.metadata, macroVariant, organicFocus: resolvedOrganicFocus,
          layoutVersion: mode === "artistic-galaxy" ? macroLayout?.version : null,
          layoutFingerprint: mode === "artistic-galaxy" ? macroLayout?.layoutFingerprint : null,
          diagnostics, queries, performanceSnapshot, fixedCameraPose, softLayers }, null, 2)}</pre>
      </div>}
    </section>
    <p className="birth-art-note">{staticGate ? organicReview
      ? "开发静态样片 · 固定匿名真实快照，不连接数据库。艺术星河全局只显示真实热点星；选择任意热点后静态切入仅显示其论文星。确认门 A 后才实施连续靠近与渐显。"
      : "开发静态样片 · 固定匿名真实快照，不连接数据库。原多形态和真实语义布局保留旧可见性规则，仅用于对照。"
      : "本页只读取匿名几何夹具，不连接数据库、不发起建模。先确认四个关键画面与完整播放效果，再接入正式流水线。前三个阶段按钮重播后暂停，近景按钮直接装载完成态。"}</p>
  </main>;
}
