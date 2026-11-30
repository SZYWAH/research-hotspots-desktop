import type { App17GalaxyPayload, App17GalaxyHotspotPoint, Paper } from "../types.ts";
import { GALAXY_BIRTH_VISUAL_STATE_VERSION, type GalaxyBirthVisualStateV1 } from "./galaxyBirthVisualState.ts";
import type { GalaxyBirthPresentationAdapter } from "./galaxyBirthCanvasState.ts";
import { createGalaxyBirthOrganicMacroLayoutV3, mapOrganicMacroPaperPosition,
  type GalaxyBirthOrganicMacroLayoutV3 } from "./galaxyBirthOrganicMacroLayout.ts";

/** A completed-snapshot view model, not a modeling event or a replay fixture. */
export const GALAXY_RESULT_PRESENTATION_VERSION = "sidera-committed-galaxy-result-v1";
export type GalaxyResultScope = { databaseDir: string; projectId: string; snapshotId: string };
export type GalaxyResultPresentation = {
  version: typeof GALAXY_RESULT_PRESENTATION_VERSION;
  scopeKey: string;
  snapshotId: string;
  payload: App17GalaxyPayload;
  visual: GalaxyBirthVisualStateV1;
  macroLayout: GalaxyBirthOrganicMacroLayoutV3;
  adapter: GalaxyBirthPresentationAdapter;
  hotspots: readonly App17GalaxyHotspotPoint[];
  paperIdsByHotspot: ReadonlyMap<string, readonly string[]>;
  hotspotByPaperId: ReadonlyMap<string, string>;
};

export function galaxyResultScopeKey(scope: GalaxyResultScope) {
  return JSON.stringify([scope.databaseDir.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(),
    scope.projectId, scope.snapshotId]);
}

/** Late loads (including A -> B -> A) are discarded even when their keys match. */
export function createGalaxyResultLoadGuard() {
  let revision = 0;
  let scopeKey = "";
  return {
    begin(key: string) { scopeKey = key; return ++revision; },
    accepts(token: number, key: string) { return revision === token && scopeKey === key; },
    invalidate() { revision += 1; },
  };
}

/** An automatic result mount must not cut short a live observer's presentation. */
export function shouldShowGalaxyResultBrowser(input: {
  intent: "auto" | "open" | "observe";
  snapshotId: string;
  stageRunning: boolean;
  terminalUncommitted: boolean;
  liveRunKey?: string;
  settledRunKey?: string;
}) {
  return input.intent !== "observe" && Boolean(input.snapshotId) && !input.stageRunning
    && !input.terminalUncommitted && (input.intent === "open" || !input.liveRunKey
      || input.liveRunKey === input.settledRunKey);
}

const byId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const topicKey = (field: string, topicId: number) => JSON.stringify([field, topicId]);
const position = (point: { x: number; y: number; z: number }) => {
  if (![point.x, point.y, point.z].every(Number.isFinite)) throw new Error("快照包含无效坐标，请重新载入结果。");
  return { x: point.x, y: point.y, z: point.z };
};

export function createGalaxyResultPresentation(payload: App17GalaxyPayload, scope: GalaxyResultScope): GalaxyResultPresentation {
  if (!scope.projectId || !scope.snapshotId || !payload.ready || payload.snapshotId !== scope.snapshotId) {
    throw new Error("结果快照未就绪或已切换；请刷新后重试，当前不会显示旧结果。");
  }
  const scopeKey = galaxyResultScopeKey(scope);
  const sourceHotspots = payload.hotspots.slice().sort((a, b) => byId(a.id, b.id));
  const hotspotByTopic = new Map<string, string>();
  const paperIdsByHotspot = new Map<string, string[]>();
  for (const hotspot of sourceHotspots) {
    const key = topicKey(hotspot.field, hotspot.topicId);
    if (!hotspot.id || paperIdsByHotspot.has(hotspot.id) || hotspotByTopic.has(key)
      || !Number.isInteger(hotspot.paperCount) || hotspot.paperCount < 0) {
      throw new Error("快照热点身份、归属或数量异常，不能安全显示结果。");
    }
    position(hotspot);
    hotspotByTopic.set(key, hotspot.id);
    paperIdsByHotspot.set(hotspot.id, []);
  }
  const representativeIds = new Set((payload.hotspotRecords ?? []).flatMap((hotspot) =>
    hotspot.analysis?.evidencePaperIds ?? []));
  const hotspotByPaperId = new Map<string, string>();
  const papers = payload.papers.slice().sort((a, b) => byId(a.rawPaperId, b.rawPaperId)).map((paper, index) => {
    const hotspotId = hotspotByTopic.get(topicKey(paper.field, paper.topicId));
    if (!paper.rawPaperId || hotspotByPaperId.has(paper.rawPaperId) || !hotspotId) {
      throw new Error("快照论文身份重复或缺少真实热点归属，已拒绝混用展示坐标。");
    }
    const raw = position(paper);
    hotspotByPaperId.set(paper.rawPaperId, hotspotId);
    paperIdsByHotspot.get(hotspotId)!.push(paper.rawPaperId);
    return { paperId: paper.rawPaperId, slot: `result:${paper.rawPaperId}`, particleIndex: index,
      embeddingState: "ready", representative: representativeIds.has(paper.rawPaperId),
      phase: "layout-ready" as const, initialPosition: raw, targetPosition: { ...raw }, hotspotId };
  });
  if (payload.paperCount !== papers.length || payload.hotspotCount !== sourceHotspots.length) {
    throw new Error("结果载荷不完整：论文、热点或归属数量不一致。请重试或通过热点列表查看证据。");
  }
  // Historical hotspot paperCount describes its stored summary, not necessarily
  // all final V20 memberships. This result view derives counts from the complete,
  // validated membership set; never overwrite the backend payload or records.
  const hotspots = sourceHotspots.map((hotspot) => ({
    ...hotspot, paperCount: paperIdsByHotspot.get(hotspot.id)!.length,
  }));
  const presentationPayload: App17GalaxyPayload = { ...payload, hotspots };
  // Presentation fingerprint is distinct from backend snapshot identity. No source writes.
  let fingerprint = 2166136261;
  const addFingerprint = (value: unknown) => {
    const text = JSON.stringify(value);
    for (let index = 0; index < text.length; index += 1) fingerprint = Math.imul(fingerprint ^ text.charCodeAt(index), 16777619) >>> 0;
  };
  addFingerprint(scope.snapshotId);
  hotspots.forEach((hotspot) => addFingerprint([hotspot.id, hotspot.paperCount, hotspot.x, hotspot.y, hotspot.z]));
  papers.forEach((paper) => addFingerprint([paper.paperId, paper.hotspotId, paper.targetPosition]));
  const visual: GalaxyBirthVisualStateV1 = {
    version: GALAXY_BIRTH_VISUAL_STATE_VERSION,
    runKey: { databaseIdentity: scopeKey, projectId: scope.projectId,
      operationId: `committed-result:${scope.snapshotId}`, inputLibraryRevision: 0, generation: 0 },
    sequence: 1, stage: "complete", status: "committed", temporary: false, terminal: true,
    handoffReady: true, recoveredFromBackend: false, sourceKind: null, snapshotId: scope.snapshotId,
    counts: { paperTotal: papers.length, paperProcessed: papers.length, paperCached: 0, paperInferred: 0,
      visiblePapers: papers.length, protoHotspots: hotspots.length, assignments: papers.length,
      layouts: papers.length + hotspots.length, lineage: 0, emittedEvents: 0, coalescedLayouts: 0, discardedEvents: 0 },
    papers, hotspots: hotspots.map((hotspot) => ({ hotspotId: hotspot.id,
      label: hotspot.title || hotspot.label || hotspot.id, field: hotspot.field,
      paperCount: hotspot.paperCount, targetPosition: position(hotspot) })),
    lineage: [], diagnostics: { paperEntities: papers.length, hotspotEntities: hotspots.length, lineageEntities: 0,
      identityReplacementCount: 0, duplicatePaperCount: 0, slotConflictCount: 0, recoveryMergeCount: 0 },
  };
  const macroLayout = createGalaxyBirthOrganicMacroLayoutV3(visual.hotspots);
  const adapter: GalaxyBirthPresentationAdapter = {
    mode: "artistic-galaxy", sourceFingerprint: `result-fnv1a32:${fingerprint.toString(16).padStart(8, "0")}`,
    paper: (paperId, hotspotId, raw) => {
      const mapped = mapOrganicMacroPaperPosition(macroLayout, { paperId, hotspotId, targetPosition: raw });
      if (!mapped) throw new Error("论文缺少艺术布局目标。");
      return mapped;
    },
    hotspot: (id) => {
      const mapped = macroLayout.hotspots.get(id);
      if (!mapped) throw new Error("热点缺少艺术布局目标。");
      return { ...mapped.center };
    },
    // Hydration never plays a birth sequence; no synthetic cloud or paper IDs.
    birth: () => ({ x: 0, y: 0, z: 0 }),
  };
  for (const members of paperIdsByHotspot.values()) {
    members.sort((a, b) => Number(representativeIds.has(b)) - Number(representativeIds.has(a)) || byId(a, b));
  }
  return { version: GALAXY_RESULT_PRESENTATION_VERSION, scopeKey, snapshotId: scope.snapshotId,
    payload: presentationPayload, visual, macroLayout, adapter,
    hotspots: hotspots.slice().sort((a, b) => b.paperCount - a.paperCount || byId(a.id, b.id)),
    paperIdsByHotspot, hotspotByPaperId };
}

/** Exact ID navigation bypasses title-search pagination, scoped to its original library/project. */
export type GalaxyResultPaperIntent = { scope: GalaxyResultScope; paper: Paper };
export function resolveGalaxyResultPaperIntent(intent: GalaxyResultPaperIntent | undefined,
  databaseDir: string, projectId: string): Paper | undefined {
  return intent && galaxyResultScopeKey(intent.scope) === galaxyResultScopeKey({ databaseDir, projectId, snapshotId: intent.scope.snapshotId })
    ? intent.paper : undefined;
}
