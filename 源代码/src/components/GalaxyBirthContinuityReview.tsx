import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { App17GalaxyCanvas, type GalaxyBirthObserverDiagnostics, type GalaxyPerformanceSnapshot } from "./App17GalaxyCanvas";
import { createGalaxyBirthContinuityReviewFixture } from "../lib/galaxyBirthContinuityReviewFixture";
import { createModelingPreviewRuntimeController, type ModelingPreviewRuntimeController } from "../lib/modelingPreviewRuntime";
import { reduceGalaxyBirthVisualState, type GalaxyBirthVisualStateV1 } from "../lib/galaxyBirthVisualState";
import type { GalaxyBirthNarrativePhase } from "../lib/galaxyBirthNarrativeState";

const noop = () => undefined;
const command = { kind: "fit" as const, nonce: 0 };
const buttonStyle: CSSProperties = { background: "#14222e", color: "#d8e7f5", border: "1px solid #314757", borderRadius: 7, padding: "7px 11px", cursor: "pointer" };

/** Deliberately isolated: no App mount, Tauri invocation, database or network IO. */
export default function GalaxyBirthContinuityReview() {
  const [run, setRun] = useState(1);
  const [mountMode, setMountMode] = useState<"live-run" | "hydrate-latest">("live-run");
  const [paused, setPaused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [framing, setFraming] = useState<"auto" | "global" | "primary">("auto");
  const [fitNonce, setFitNonce] = useState(0);
  const [skipNonce, setSkipNonce] = useState(0);
  const [visual, setVisual] = useState<GalaxyBirthVisualStateV1 | null>(null);
  const [diagnostics, setDiagnostics] = useState<GalaxyBirthObserverDiagnostics | null>(null);
  const [performanceSnapshot, setPerformanceSnapshot] = useState<GalaxyPerformanceSnapshot | null>(null);
  const [queryCount, setQueryCount] = useState(0);
  const [updateId, setUpdateId] = useState(0);
  const [queryMergeMs, setQueryMergeMs] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [stallCount, setStallCount] = useState(0);
  const [freezeAt, setFreezeAt] = useState<GalaxyBirthNarrativePhase | "">("");
  const [inspectOpen, setInspectOpen] = useState(false);
  const fixture = useMemo(() => createGalaxyBirthContinuityReviewFixture(run), [run]);
  const runtimeRef = useRef<ModelingPreviewRuntimeController | null>(null);
  const authorityRef = useRef(fixture.base);
  const freezeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const freezeAtRef = useRef(freezeAt);
  freezeAtRef.current = freezeAt;

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let disposed = false;
    let queries = 0;
    let nextVisual: GalaxyBirthVisualStateV1 | null = null;
    const startedAt = performance.now();
    authorityRef.current = mountMode === "hydrate-latest" ? fixture.complete : fixture.base;
    setVisual(null);
    setDiagnostics(null);
    setPerformanceSnapshot(null);
    setQueryCount(0);
    setUpdateId(0);
    const runtime = createModelingPreviewRuntimeController({
      databaseDir: "in-memory://development-review", projectId: fixture.base.projectId,
      scopeKey: fixture.base.operationId, recoveryIntervalMs: 2_000,
    }, {
      querySnapshot: async () => {
        queries += 1;
        if (!disposed) setQueryCount(queries);
        return authorityRef.current;
      },
      listen: async () => () => undefined,
    });
    runtimeRef.current = runtime;
    const unsubscribe = runtime.subscribe((state) => {
      if (disposed) return;
      const next = reduceGalaxyBirthVisualState(nextVisual, {
        snapshot: state.snapshot, updateMeta: state.updateMeta,
        recoveredFromBackend: state.recoveredFromBackend, lastEventKind: state.lastEventKind,
      });
      if (next !== nextVisual) {
        nextVisual = next;
        setVisual(next);
      }
      setUpdateId(state.updateMeta?.updateId ?? 0);
      setQueryMergeMs(state.queryMergeMs ?? 0);
    });
    runtime.start();
    const completed = mountMode === "live-run" ? setTimeout(() => {
      authorityRef.current = fixture.complete;
      void runtime.queryNow("periodic-poll");
    }, 2_500) : null;
    // Continue querying after synthetic commit while its 25s visual timeline is
    // still playing. Alternate unchanged queries and same-checkpoint metadata.
    let metadataTick = 0;
    const queryTimer = setInterval(() => {
      if (authorityRef.current.status === "committed") {
        metadataTick += 1;
        if (metadataTick % 2 === 0) authorityRef.current = {
          ...authorityRef.current,
          sequence: authorityRef.current.sequence + 1,
          updatedAtMs: metadataTick * 2_000,
          terminalReason: `development metadata ${metadataTick}`,
        };
        void runtime.queryNow("periodic-poll");
      }
      if (!disposed) setElapsedMs(Math.round(performance.now() - startedAt));
    }, 2_000);
    return () => {
      disposed = true;
      if (completed) clearTimeout(completed);
      clearInterval(queryTimer);
      if (freezeTimerRef.current) clearTimeout(freezeTimerRef.current);
      freezeTimerRef.current = null;
      unsubscribe();
      runtime.dispose();
      if (runtimeRef.current === runtime) runtimeRef.current = null;
    };
  }, [fixture, mountMode]);

  useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const exit = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", exit);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", exit); };
  }, [expanded]);

  const replay = useCallback((mode: "live-run" | "hydrate-latest" = "live-run", phase: GalaxyBirthNarrativePhase | "" = "") => {
    setMountMode(mode); setFreezeAt(phase); setPaused(false); setFraming("auto"); setSkipNonce(0); setElapsedMs(0);
    setRun((value) => value + 1);
  }, []);
  const onDiagnostics = useCallback((next: GalaxyBirthObserverDiagnostics) => {
    setDiagnostics(next);
    if (freezeAtRef.current && next.narrativePhase === freezeAtRef.current && !freezeTimerRef.current) {
      freezeTimerRef.current = setTimeout(() => {
        freezeTimerRef.current = null;
        freezeAtRef.current = "";
        setFreezeAt("");
        setPaused(true);
      }, next.narrativePhase === "chaos" ? 350 : 1_200);
    }
  }, []);
  const injectLongFrame = useCallback(() => {
    if (!import.meta.env.DEV) return;
    setStallCount((value) => value + 1);
    const end = performance.now() + 2_000;
    // Explicit developer-only fault injection, never used by the actual task.
    while (performance.now() < end) { /* 2s main-thread long frame */ }
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const data = {
      label: "开发回放，非实时建模；确定性合成数据，未访问用户库",
      fixtureSize: fixture.size, diagnostics, performanceSnapshot,
      queryCount, updateId, elapsedMs, paused, expanded, framing, stallCount,
      canvasCount: document.querySelectorAll("canvas").length,
      replay: () => replay("live-run"), hydrateFinal: () => replay("hydrate-latest"),
      pause: (value: boolean) => setPaused(value), skip: () => setSkipNonce((value) => value + 1),
      setFraming, setExpanded, injectLongFrame,
      query: () => runtimeRef.current?.queryNow("explicit-refresh"),
    };
    const target = window as Window & { __sideraBirthReview?: typeof data };
    target.__sideraBirthReview = data;
    return () => { if (target.__sideraBirthReview === data) delete target.__sideraBirthReview; };
  }, [fixture, diagnostics, performanceSnapshot, queryCount, updateId, elapsedMs, paused, expanded, framing, stallCount, replay, injectLongFrame]);

  if (!import.meta.env.DEV) return null;
  return <main style={{ minHeight: "100vh", background: "#020508", color: "#dce8f2", padding: expanded ? 0 : 20, fontFamily: "system-ui" }}>
    <section style={expanded ? { position: "fixed", inset: 0, zIndex: 1000, background: "#020508", display: "flex", flexDirection: "column" } : { display: "flex", flexDirection: "column", border: "1px solid #263947", borderRadius: 12, overflow: "hidden" }}>
      <header style={{ padding: "10px 14px", background: "#0a1118", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <strong style={{ color: "#8fc7ee", marginRight: 14 }}>开发回放 · 非实时建模</strong>
        <button style={buttonStyle} onClick={() => replay()}>重播 live-run</button>
        <button style={buttonStyle} onClick={() => replay("hydrate-latest")}>恢复最终状态</button>
        <button style={buttonStyle} onClick={() => setPaused((value) => !value)}>{paused ? "继续画面" : "暂停画面"}</button>
        <button style={buttonStyle} onClick={() => setSkipNonce((value) => value + 1)}>立即完成动画</button>
        <button style={buttonStyle} onClick={() => setFraming(framing === "global" ? "primary" : "global")}>{framing === "global" ? "返回主热点" : "查看全局"}</button>
        <button style={buttonStyle} onClick={() => setFitNonce((value) => value + 1)}>适配当前</button>
        <button style={buttonStyle} onClick={() => setExpanded((value) => !value)}>{expanded ? "退出铺满" : "铺满观测"}</button>
        <button style={buttonStyle} onClick={injectLongFrame}>注入 2 秒长帧</button>
        <button style={buttonStyle} onClick={() => setInspectOpen((value) => !value)}>{inspectOpen ? "收起诊断" : "诊断 JSON"}</button>
        <select aria-label="重播并暂停在阶段" value={freezeAt} style={buttonStyle}
          onChange={(event) => replay("live-run", event.target.value as GalaxyBirthNarrativePhase | "")}>
          <option value="">重播并停在阶段…</option><option value="chaos">环境尘埃</option>
          <option value="condensing">论文凝聚</option><option value="attracting">多中心牵引</option>
          <option value="stabilizing">稳定近景</option><option value="complete">最终结果</option>
        </select>
      </header>
      <div style={{ padding: "5px 14px", color: "#90a5b5", fontSize: 12 }}>
        合成夹具：25,463 篇 / 160 热点 / 6,401 预览实体。两秒查询 {queryCount} 次，有效更新 {updateId} 次；回放墙钟 {(elapsedMs / 1_000).toFixed(1)}s。{paused ? "画面已暂停" : "画面播放中"}
      </div>
      <div style={{ position: "relative", width: "100%", minHeight: 420, height: expanded ? undefined : "70vh", flex: expanded ? 1 : undefined }}>
        {visual && visual.runKey.generation === run && <App17GalaxyCanvas key={run} active payload={fixture.payload} selectedId="" visualMode="galaxy"
          presentationMode="birth-observer" birthVisualState={visual} birthMountMode={mountMode}
          birthHandoffPayload={visual.handoffReady ? fixture.payload : null} birthMotionPaused={paused}
          birthCameraFitNonce={fitNonce} birthSkipNonce={skipNonce} birthObserverExpanded={expanded}
          birthObserverFramingMode={framing} onBirthDiagnostics={onDiagnostics} onPerformanceSnapshot={setPerformanceSnapshot}
          detailedAssetMode="native" command={command} onSelect={noop} onClearSelection={noop} labelsVisible={false} />}
        {inspectOpen && <pre style={{ position: "absolute", right: 10, top: 10, maxHeight: "70%", width: 380, overflow: "auto", background: "#06101dea", padding: 12, fontSize: 10, pointerEvents: "auto" }}>
          {JSON.stringify({ diagnostics, queryCount, updateId, queryMergeMs, performanceSnapshot }, null, 2)}
        </pre>}
      </div>
      <footer style={{ padding: "7px 14px", fontSize: 12, color: "#9fb7c8" }}>
        阶段 {diagnostics?.narrativePhase ?? "准备"} · 视觉检查点 {diagnostics?.visualCheckpointId ?? 0} · 队列 {diagnostics?.narrativeQueueLength ?? 0} · 可见 {diagnostics?.visiblePaperCount ?? 0} · 镜头 {diagnostics?.cameraFramingMode ?? "global"} · 身份替换 {diagnostics?.identityReplacementCount ?? 0}
      </footer>
    </section>
  </main>;
}
