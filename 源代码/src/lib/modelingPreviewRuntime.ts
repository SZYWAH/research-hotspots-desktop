import {
  MODELING_PREVIEW_UI_THROTTLE_MS,
  isTerminalModelingPreview,
  needsModelingPreviewRecovery,
  reduceModelingPreview,
  selectNewerModelingPreview,
  type ModelingPreviewEventKind,
  type SemanticModelingPreviewEventV1,
  type SemanticModelingPreviewSnapshotV1,
} from "./modelingPreview.ts";

export type ModelingPreviewRecoveryState =
  | "subscribing"
  | "live"
  | "recovering"
  | "recovered"
  | "error"
  | "disposed";

export type PreviewSyncReason =
  | "event"
  | "initial-subscription"
  | "periodic-poll"
  | "sequence-gap"
  | "incomplete-checkpoint"
  | "terminal-repair"
  | "explicit-refresh"
  | "operation-start";

export type PreviewUpdateMeta = {
  reason: PreviewSyncReason;
  updateId: number;
  change: "new-run" | "entities" | "checkpoint" | "terminal" | "metadata";
};

export type ModelingPreviewRuntimeState = {
  scopeKey: string;
  snapshot: SemanticModelingPreviewSnapshotV1 | null;
  recoveryState: ModelingPreviewRecoveryState;
  /** Diagnostic only. A query never requests a visual reset or immediate placement. */
  recoveredFromBackend: boolean;
  updateMeta: PreviewUpdateMeta | null;
  recoveryCount: number;
  eventCount: number;
  listenerActive: boolean;
  lastEventKind: ModelingPreviewEventKind | null;
  lastUpdateSource: "event" | "query" | null;
  lastError?: string;
  queryMergeMs?: number;
};

export type ModelingPreviewRuntimeDependencies = {
  querySnapshot: (
    databaseDir: string,
    projectId: string,
  ) => Promise<SemanticModelingPreviewSnapshotV1 | null | undefined>;
  listen: (
    handler: (event: SemanticModelingPreviewEventV1) => void,
  ) => Promise<() => void>;
};

export type ModelingPreviewRuntimeOptions = {
  databaseDir: string;
  projectId: string;
  scopeKey: string;
  uiThrottleMs?: number;
  recoveryIntervalMs?: number;
};

export type ModelingPreviewRuntimeController = {
  getState: () => ModelingPreviewRuntimeState;
  subscribe: (subscriber: (state: ModelingPreviewRuntimeState) => void) => () => void;
  start: () => void;
  queryNow: (reason?: Exclude<PreviewSyncReason, "event">) => Promise<void>;
  /** Compatibility diagnostic wrapper; use queryNow with an explicit reason. */
  recoverNow: (markRecovered?: boolean) => Promise<void>;
  dispose: () => void;
};

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function previewRunIdentity(preview: SemanticModelingPreviewSnapshotV1 | null) {
  return preview ? JSON.stringify([
    preview.databaseIdentity, preview.projectId, preview.operationId,
    preview.generation, preview.inputLibraryRevision,
  ]) : "";
}

function needsTerminalPreviewRepair(preview: SemanticModelingPreviewSnapshotV1 | null) {
  return Boolean(preview && isTerminalModelingPreview(preview)
    && (preview.papers.length < preview.counts.visiblePapers
      || preview.hotspots.length < preview.counts.protoHotspots
      || preview.pendingLayoutCheckpoint));
}

function previewChange(
  current: SemanticModelingPreviewSnapshotV1 | null,
  next: SemanticModelingPreviewSnapshotV1,
): PreviewUpdateMeta["change"] {
  if (!current || previewRunIdentity(current) !== previewRunIdentity(next)) return "new-run";
  if ((current.status !== next.status && isTerminalModelingPreview(next))
    || current.snapshotId !== next.snapshotId) return "terminal";
  if (current.layoutCheckpoint?.id !== next.layoutCheckpoint?.id || current.layouts !== next.layouts) return "checkpoint";
  if (current.papers !== next.papers || current.hotspots !== next.hotspots
    || current.assignments !== next.assignments || current.lineage !== next.lineage) return "entities";
  return "metadata";
}

export function createModelingPreviewRuntimeController(
  options: ModelingPreviewRuntimeOptions,
  dependencies: ModelingPreviewRuntimeDependencies,
): ModelingPreviewRuntimeController {
  const uiThrottleMs = options.uiThrottleMs ?? MODELING_PREVIEW_UI_THROTTLE_MS;
  const recoveryIntervalMs = options.recoveryIntervalMs ?? 2000;
  const subscribers = new Set<(state: ModelingPreviewRuntimeState) => void>();
  let state: ModelingPreviewRuntimeState = {
    scopeKey: options.scopeKey,
    snapshot: null,
    recoveryState: "subscribing",
    recoveredFromBackend: false,
    updateMeta: null,
    recoveryCount: 0,
    eventCount: 0,
    listenerActive: false,
    lastEventKind: null,
    lastUpdateSource: null,
  };
  let started = false;
  let disposed = false;
  let unlisten: (() => void) | undefined;
  let publishTimer: ReturnType<typeof setTimeout> | undefined;
  let recoveryTimer: ReturnType<typeof setInterval> | undefined;
  let recoveryInFlight: Promise<void> | null = null;
  let queuedQueryReason: Exclude<PreviewSyncReason, "event"> | null = null;
  let runEpoch = 0;
  let lastObservedStartIdentity = "";
  let terminalRepairRun = "";
  let terminalRepairAttempts = 0;

  const publish = (immediate = false) => {
    if (disposed) return;
    if (immediate || uiThrottleMs <= 0) {
      if (publishTimer) clearTimeout(publishTimer);
      publishTimer = undefined;
      subscribers.forEach((subscriber) => subscriber(state));
      return;
    }
    if (publishTimer) return;
    publishTimer = setTimeout(() => {
      publishTimer = undefined;
      if (!disposed) subscribers.forEach((subscriber) => subscriber(state));
    }, uiThrottleMs);
  };

  const updateState = (
    patch: Partial<ModelingPreviewRuntimeState>,
    immediate = false,
  ) => {
    state = { ...state, ...patch };
    publish(immediate);
  };

  const snapshotPatch = (
    snapshot: SemanticModelingPreviewSnapshotV1 | null,
    reason: PreviewSyncReason,
  ): Partial<ModelingPreviewRuntimeState> => {
    if (!snapshot || snapshot === state.snapshot) return { snapshot };
    return {
      snapshot,
      updateMeta: {
        reason,
        updateId: (state.updateMeta?.updateId ?? 0) + 1,
        change: previewChange(state.snapshot, snapshot),
      },
    };
  };

  const queryNow = (
    reason: Exclude<PreviewSyncReason, "event"> = "explicit-refresh",
  ): Promise<void> => {
    if (disposed) return Promise.resolve();
    if (recoveryInFlight) {
      // Coalesce periodic polls; a new operation or a gap still requires a
      // follow-up query after an older in-flight request has finished.
      if (reason !== "periodic-poll") queuedQueryReason = reason;
      return recoveryInFlight;
    }
    if (reason === "terminal-repair") {
      if (!needsTerminalPreviewRepair(state.snapshot)) return Promise.resolve();
      const currentRun = previewRunIdentity(state.snapshot);
      if (terminalRepairRun !== currentRun) {
        terminalRepairRun = currentRun;
        terminalRepairAttempts = 0;
      }
      // Terminal runs normally stop polling. Repair a missed final batch with
      // a bounded number of authority reads, never a perpetual 2-second loop.
      if (terminalRepairAttempts >= 3) return Promise.resolve();
      terminalRepairAttempts += 1;
    }
    const requestedRunEpoch = runEpoch;
    updateState({ recoveryState: "recovering" });
    const task = Promise.resolve().then(async () => {
      try {
        const incoming = await dependencies.querySnapshot(options.databaseDir, options.projectId);
        if (disposed) return;
        if (requestedRunEpoch !== runEpoch) {
          queuedQueryReason = "operation-start";
          return;
        }
        const mergeStartedAt = performance.now();
        const validIncoming = incoming?.projectId === options.projectId
          && (!state.snapshot || incoming.databaseIdentity === state.snapshot.databaseIdentity)
            ? incoming : null;
        const snapshot = validIncoming
          ? selectNewerModelingPreview(state.snapshot, validIncoming)
          : state.snapshot;
        updateState({
          ...snapshotPatch(snapshot, reason),
          recoveryState: validIncoming ? "recovered" : "live",
          recoveredFromBackend: Boolean(validIncoming),
          recoveryCount: state.recoveryCount + 1,
          lastUpdateSource: validIncoming ? "query" : state.lastUpdateSource,
          lastError: undefined,
          queryMergeMs: performance.now() - mergeStartedAt,
        }, true);
      } catch (error) {
        if (!disposed) {
          updateState({
            recoveryState: "error",
            recoveryCount: state.recoveryCount + 1,
            lastError: errorMessage(error),
          }, true);
        }
      } finally {
        recoveryInFlight = null;
        if (!disposed && queuedQueryReason) {
          const queued = queuedQueryReason;
          queuedQueryReason = null;
          void queryNow(queued);
        }
      }
    });
    recoveryInFlight = task;
    return task;
  };

  const recoverNow = (markRecovered = true) => queryNow(markRecovered ? "explicit-refresh" : "operation-start");

  const handleEvent = (event: SemanticModelingPreviewEventV1) => {
    if (disposed || event.projectId !== options.projectId) return;
    if (event.kind === "start") {
      const current = state.snapshot;
      const canAcceptStart = current
        && current.databaseIdentity === event.databaseIdentity;
      const snapshot = canAcceptStart ? reduceModelingPreview(current, event) : current;
      const startIdentity = previewRunIdentity(event);
      if ((!current || (snapshot && previewRunIdentity(snapshot) !== previewRunIdentity(current)))
        && startIdentity !== lastObservedStartIdentity) {
        runEpoch += 1;
        lastObservedStartIdentity = startIdentity;
      }
      updateState({
        ...snapshotPatch(snapshot, "event"),
        recoveryState: "live",
        recoveredFromBackend: false,
        eventCount: state.eventCount + 1,
        lastEventKind: event.kind,
        lastUpdateSource: "event",
        lastError: undefined,
      }, true);
      void queryNow("operation-start");
      return;
    }

    const current = state.snapshot;
    if (needsModelingPreviewRecovery(current, event)) {
      void queryNow("sequence-gap");
    }
    if (!current || event.databaseIdentity !== current.databaseIdentity) return;
    const snapshot = reduceModelingPreview(current, event);
    if (!snapshot) return;
    const checkpointEndedIncomplete = Boolean(
      event.layoutCheckpoint
      && event.layoutCheckpoint.batchIndex === event.layoutCheckpoint.batchCount - 1
      && snapshot.pendingLayoutCheckpoint?.checkpoint.id === event.layoutCheckpoint.id,
    );
    if (checkpointEndedIncomplete) {
      // The backend snapshot only exposes complete checkpoints, so a query is
      // the recovery authority when one or more delta batches were missed.
      void queryNow("incomplete-checkpoint");
    }
    const terminal = event.kind === "commit"
      || event.kind === "cancelled"
      || event.kind === "failed";
    updateState({
      ...snapshotPatch(snapshot, "event"),
      recoveryState: "live",
      recoveredFromBackend: false,
      eventCount: state.eventCount + 1,
      lastEventKind: event.kind,
      lastUpdateSource: "event",
      lastError: undefined,
    }, terminal);
    if (terminal && needsTerminalPreviewRepair(snapshot)) void queryNow("terminal-repair");
  };

  const start = () => {
    if (started || disposed) return;
    started = true;
    updateState({ recoveryState: "subscribing" }, true);
    recoveryTimer = setInterval(() => {
      if (!disposed && !isTerminalModelingPreview(state.snapshot)) {
        void queryNow("periodic-poll");
      } else if (!disposed && needsTerminalPreviewRepair(state.snapshot)) {
        void queryNow("terminal-repair");
      }
    }, recoveryIntervalMs);
    void dependencies.listen(handleEvent).then((disposeListener) => {
      if (disposed) {
        disposeListener();
        return;
      }
      unlisten = disposeListener;
      updateState({ listenerActive: true, recoveryState: "live" }, true);
      // Subscribe first so no event can slip between the initial query and listener.
      void queryNow("initial-subscription");
    }).catch((error) => {
      if (!disposed) {
        updateState({ recoveryState: "error", lastError: errorMessage(error) }, true);
        // Snapshot queries remain authoritative even if the event channel failed.
        void queryNow("initial-subscription");
      }
    });
  };

  const subscribe = (subscriber: (next: ModelingPreviewRuntimeState) => void) => {
    if (disposed) return () => undefined;
    subscribers.add(subscriber);
    subscriber(state);
    return () => subscribers.delete(subscriber);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (publishTimer) clearTimeout(publishTimer);
    if (recoveryTimer) clearInterval(recoveryTimer);
    publishTimer = undefined;
    recoveryTimer = undefined;
    unlisten?.();
    unlisten = undefined;
    state = {
      ...state,
      recoveryState: "disposed",
      listenerActive: false,
    };
    subscribers.clear();
  };

  return {
    getState: () => state,
    subscribe,
    start,
    queryNow,
    recoverNow,
    dispose,
  };
}
