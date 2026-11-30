import {
  galaxyBirthRunKey,
  type GalaxyBirthVisualStateV1,
} from "./galaxyBirthVisualState.ts";

export const GALAXY_BIRTH_NARRATIVE_STATE_VERSION = "sidera-galaxy-birth-narrative-v2";
export const GALAXY_BIRTH_NARRATIVE_MIN_ANCHOR_MS = 1_200;
export const GALAXY_BIRTH_NARRATIVE_NOMINAL_ANCHOR_MS = 4_000;
export const GALAXY_BIRTH_NARRATIVE_MAX_ANCHOR_MS = 4_800;
export const GALAXY_BIRTH_NARRATIVE_FAST_RUN_BUDGET_MS = 25_000;
export const GALAXY_BIRTH_NARRATIVE_EXTRA_SETTLE_MS = 4_000;
export const GALAXY_BIRTH_NARRATIVE_CHAOS_MS = 2_500;
export const GALAXY_BIRTH_NARRATIVE_CONDENSING_MS = 6_000;
export const GALAXY_BIRTH_NARRATIVE_SINGLE_FINAL_MS = 12_000;
export const GALAXY_BIRTH_NARRATIVE_STABILIZING_MS = 4_500;

export type GalaxyBirthNarrativeTiming = {
  chaosMs: number; condensingMs: number; singleFinalMs: number; stabilizingMs: number; budgetMs: number;
};
export const GALAXY_BIRTH_ART_SAMPLE_TIMING: GalaxyBirthNarrativeTiming = {
  chaosMs: 4_000, condensingMs: 7_000, singleFinalMs: 17_000, stabilizingMs: 7_000, budgetMs: 35_000,
};
const defaultTiming: GalaxyBirthNarrativeTiming = {
  chaosMs: GALAXY_BIRTH_NARRATIVE_CHAOS_MS, condensingMs: GALAXY_BIRTH_NARRATIVE_CONDENSING_MS,
  singleFinalMs: GALAXY_BIRTH_NARRATIVE_SINGLE_FINAL_MS, stabilizingMs: GALAXY_BIRTH_NARRATIVE_STABILIZING_MS,
  budgetMs: GALAXY_BIRTH_NARRATIVE_FAST_RUN_BUDGET_MS,
};

export type GalaxyBirthNarrativePhase =
  | "chaos"
  | "condensing"
  | "attracting"
  | "stabilizing"
  | "complete";

export type GalaxyBirthNarrativeAnchor = {
  checkpointId: number;
  state: GalaxyBirthVisualStateV1;
  durationMs: number;
  startedAtMs: number;
};

export type GalaxyBirthNarrativeStateV2 = {
  timing: GalaxyBirthNarrativeTiming;
  version: typeof GALAXY_BIRTH_NARRATIVE_STATE_VERSION;
  runKey: string;
  phase: GalaxyBirthNarrativePhase;
  authoritativeCheckpointId: number;
  visualCheckpointId: number;
  authoritativeState: GalaxyBirthVisualStateV1;
  activeAnchor: GalaxyBirthNarrativeAnchor | null;
  queuedAnchors: GalaxyBirthNarrativeAnchor[];
  playbackProgress: number;
  skipped: boolean;
  skipReason: string;
  recoveredWithoutReplay: boolean;
  startedAtMs: number;
  lastAdvancedAtMs: number;
  lastAppliedSequence: number;
  convergenceStartedAtMs: number;
  convergenceCompletedAtMs: number;
  chaosEndsAtMs: number;
  condensingEndsAtMs: number;
  stabilizingEndsAtMs: number;
  visualReadyForHandoff: boolean;
  interpolationMode: "presentation-interpolation";
};

export type GalaxyBirthNarrativeStateV1 = GalaxyBirthNarrativeStateV2;

export type GalaxyBirthNarrativeIngestResult = {
  state: GalaxyBirthNarrativeStateV1;
  applyState: GalaxyBirthVisualStateV1 | null;
  accepted: boolean;
};

export type GalaxyBirthNarrativeOptions = {
  timing?: GalaxyBirthNarrativeTiming;
  /** Only the new view decides to hydrate; polling provenance is not a reset. */
  mode?: "live-run" | "hydrate-latest";
  recovered?: boolean;
  reduceMotion?: boolean;
};

export type GalaxyBirthNarrativeAdvanceResult = {
  state: GalaxyBirthNarrativeStateV1;
  applyState: GalaxyBirthVisualStateV1 | null;
  anchorCompleted: boolean;
};

function checkpointId(state: GalaxyBirthVisualStateV1) {
  return state.layoutCheckpoint?.id ?? 0;
}

function phaseBeforeLayout(state: GalaxyBirthVisualStateV1): GalaxyBirthNarrativePhase {
  if (state.papers.length === 0) return "chaos";
  if (!state.layoutCheckpoint) return "condensing";
  return state.handoffReady ? "stabilizing" : "attracting";
}

function anchorDurationMs(
  queueLength: number,
  anchor: GalaxyBirthNarrativeAnchor,
  visualCheckpointId: number,
  timing: GalaxyBirthNarrativeTiming,
) {
  if (!anchor.state.layoutCheckpoint?.provisional && visualCheckpointId === 0) {
    return timing.singleFinalMs;
  }
  if (queueLength <= 1) return GALAXY_BIRTH_NARRATIVE_NOMINAL_ANCHOR_MS;
  const budgetShare = timing.budgetMs / queueLength;
  return Math.max(
    GALAXY_BIRTH_NARRATIVE_MIN_ANCHOR_MS,
    Math.min(GALAXY_BIRTH_NARRATIVE_MAX_ANCHOR_MS, budgetShare),
  );
}

function phaseAtTime(
  state: GalaxyBirthNarrativeStateV2,
  visualState: GalaxyBirthVisualStateV1,
  nowMs: number,
) {
  if (nowMs < state.chaosEndsAtMs) return "chaos" as const;
  if (nowMs < state.condensingEndsAtMs) return "condensing" as const;
  if (state.activeAnchor || state.queuedAnchors.length > 0) return "attracting" as const;
  return phaseBeforeLayout(visualState);
}

function directState(
  visualState: GalaxyBirthVisualStateV1,
  nowMs: number,
  recoveredWithoutReplay: boolean,
  skipped: boolean,
  skipReason: string,
): GalaxyBirthNarrativeStateV2 {
  const visualCheckpointId = checkpointId(visualState);
  return {
    timing: defaultTiming,
    version: GALAXY_BIRTH_NARRATIVE_STATE_VERSION,
    runKey: galaxyBirthRunKey(visualState.runKey),
    phase: visualState.handoffReady ? "stabilizing" : phaseBeforeLayout(visualState),
    authoritativeCheckpointId: visualCheckpointId,
    visualCheckpointId,
    authoritativeState: visualState,
    activeAnchor: null,
    queuedAnchors: [],
    playbackProgress: visualCheckpointId > 0 ? 1 : 0,
    skipped,
    skipReason,
    recoveredWithoutReplay,
    startedAtMs: nowMs,
    lastAdvancedAtMs: nowMs,
    lastAppliedSequence: visualState.sequence,
    convergenceStartedAtMs: visualState.handoffReady ? nowMs : 0,
    convergenceCompletedAtMs: 0,
    chaosEndsAtMs: nowMs,
    condensingEndsAtMs: nowMs,
    stabilizingEndsAtMs: nowMs,
    visualReadyForHandoff: recoveredWithoutReplay || skipped,
    interpolationMode: "presentation-interpolation",
  };
}

export function createGalaxyBirthNarrativeState(
  visualState: GalaxyBirthVisualStateV1,
  nowMs: number,
  options: GalaxyBirthNarrativeOptions = {},
): GalaxyBirthNarrativeIngestResult {
  const hydrate = options.mode === "hydrate-latest" || Boolean(options.recovered);
  const direct = directState(
    visualState,
    nowMs,
    hydrate,
    Boolean(options.reduceMotion),
    options.reduceMotion ? "reduced-motion" : hydrate ? "snapshot-recovery" : "",
  );
  direct.timing = options.timing ?? defaultTiming;
  if (!hydrate && !options.reduceMotion) {
    direct.phase = visualState.papers.length > 0 ? "chaos" : phaseBeforeLayout(visualState);
    direct.chaosEndsAtMs = nowMs + direct.timing.chaosMs;
    direct.condensingEndsAtMs = direct.chaosEndsAtMs + direct.timing.condensingMs;
    direct.stabilizingEndsAtMs = 0;
    direct.visualReadyForHandoff = false;
    direct.visualCheckpointId = 0;
    if (checkpointId(visualState) > 0) {
      direct.queuedAnchors = [{
        checkpointId: checkpointId(visualState),
        state: visualState,
        durationMs: 0,
        startedAtMs: 0,
      }];
      // A cache-fast run can arrive first through a query with its final layout.
      // Register identities now, but do not start its path before condensation.
      return {
        state: direct,
        applyState: {
          ...visualState,
          layoutCheckpoint: undefined,
          papers: visualState.papers.map((paper) => ({ ...paper, targetPosition: undefined })),
          hotspots: visualState.hotspots.map((hotspot) => ({ ...hotspot, targetPosition: undefined })),
        },
        accepted: true,
      };
    }
  }
  return { state: direct, applyState: visualState, accepted: true };
}

export function ingestGalaxyBirthNarrativeState(
  current: GalaxyBirthNarrativeStateV1,
  visualState: GalaxyBirthVisualStateV1,
  nowMs: number,
  options: GalaxyBirthNarrativeOptions = {},
): GalaxyBirthNarrativeIngestResult {
  const incomingRunKey = galaxyBirthRunKey(visualState.runKey);
  if (incomingRunKey !== current.runKey) {
    return createGalaxyBirthNarrativeState(visualState, nowMs, options);
  }
  if (visualState.sequence < current.authoritativeState.sequence) {
    return { state: current, applyState: null, accepted: false };
  }
  const incomingCheckpointId = checkpointId(visualState);
  if (incomingCheckpointId < current.authoritativeCheckpointId) {
    return { state: current, applyState: null, accepted: false };
  }
  if (visualState.terminal && !visualState.handoffReady) {
    return {
      state: {
        ...current,
        authoritativeState: visualState,
        activeAnchor: null,
        queuedAnchors: [],
        visualReadyForHandoff: false,
      },
      applyState: visualState,
      accepted: true,
    };
  }
  // Recovery is a one-time view initialization. A same-run query, including
  // an explicit refresh, must never consume or clear the visual queue.
  if (options.reduceMotion || current.skipped) {
    const next = directState(visualState, nowMs, false, true,
      options.reduceMotion ? "reduced-motion" : current.skipReason);
    next.timing = current.timing;
    return { state: next, applyState: visualState, accepted: true };
  }

  const next: GalaxyBirthNarrativeStateV2 = {
    ...current,
    authoritativeState: visualState,
    authoritativeCheckpointId: Math.max(current.authoritativeCheckpointId, incomingCheckpointId),
    activeAnchor: current.activeAnchor?.checkpointId === incomingCheckpointId
      ? { ...current.activeAnchor, state: visualState }
      : current.activeAnchor,
    queuedAnchors: current.queuedAnchors.map((anchor) => anchor.checkpointId === incomingCheckpointId
      ? { ...anchor, state: visualState }
      : anchor),
    phase: current.phase === "complete"
      ? "complete"
      : phaseAtTime(current, visualState, nowMs),
  };

  const knownCheckpointIds = new Set([
    current.visualCheckpointId,
    current.activeAnchor?.checkpointId ?? -1,
    ...current.queuedAnchors.map((anchor) => anchor.checkpointId),
  ]);
  if (incomingCheckpointId > 0 && !knownCheckpointIds.has(incomingCheckpointId)) {
    const queuedAnchors = [
      ...current.queuedAnchors,
      {
        checkpointId: incomingCheckpointId,
        state: visualState,
        durationMs: 0,
        startedAtMs: 0,
      },
    ].sort((left, right) => left.checkpointId - right.checkpointId);
    return {
      state: {
        ...next,
        phase: nowMs < current.condensingEndsAtMs ? "condensing" : "attracting",
        queuedAnchors,
        recoveredWithoutReplay: false,
        convergenceStartedAtMs: current.convergenceStartedAtMs
          || (visualState.handoffReady ? nowMs : 0),
      },
      applyState: null,
      accepted: true,
    };
  }

  const targetAlreadyVisible = incomingCheckpointId <= current.visualCheckpointId
    || incomingCheckpointId === current.activeAnchor?.checkpointId;
  return {
    state: next,
    applyState: targetAlreadyVisible ? visualState : null,
    accepted: true,
  };
}

export function advanceGalaxyBirthNarrative(
  current: GalaxyBirthNarrativeStateV1,
  nowMs: number,
  paused: boolean,
): GalaxyBirthNarrativeAdvanceResult {
  if (current.authoritativeState.terminal && !current.authoritativeState.handoffReady) {
    return { state: current, applyState: null, anchorCompleted: false };
  }
  if (current.skipped || current.recoveredWithoutReplay) {
    return {
      state: { ...current, lastAdvancedAtMs: nowMs },
      applyState: null,
      anchorCompleted: false,
    };
  }
  if (paused) {
    const pausedDuration = Math.max(0, nowMs - current.lastAdvancedAtMs);
    return {
      state: {
        ...current,
        activeAnchor: current.activeAnchor
          ? { ...current.activeAnchor, startedAtMs: current.activeAnchor.startedAtMs + pausedDuration }
          : null,
        chaosEndsAtMs: current.chaosEndsAtMs > current.lastAdvancedAtMs
          ? current.chaosEndsAtMs + pausedDuration
          : current.chaosEndsAtMs,
        condensingEndsAtMs: current.condensingEndsAtMs > current.lastAdvancedAtMs
          ? current.condensingEndsAtMs + pausedDuration
          : current.condensingEndsAtMs,
        stabilizingEndsAtMs: current.stabilizingEndsAtMs > current.lastAdvancedAtMs
          ? current.stabilizingEndsAtMs + pausedDuration
          : current.stabilizingEndsAtMs,
        lastAdvancedAtMs: nowMs,
      },
      applyState: null,
      anchorCompleted: false,
    };
  }

  let next = current;
  let applyState: GalaxyBirthVisualStateV1 | null = null;
  let anchorCompleted = false;

  if (current.phase === "complete") {
    return {
      state: { ...current, lastAdvancedAtMs: nowMs },
      applyState: null,
      anchorCompleted: false,
    };
  }

  if (nowMs < current.chaosEndsAtMs) {
    return {
      state: {
        ...current,
        phase: "chaos",
        playbackProgress: Math.max(0, Math.min(1, 1 - (current.chaosEndsAtMs - nowMs) / current.timing.chaosMs)),
        lastAdvancedAtMs: nowMs,
      },
      applyState: null,
      anchorCompleted: false,
    };
  }
  if (nowMs < current.condensingEndsAtMs) {
    return {
      state: {
        ...current,
        phase: "condensing",
        playbackProgress: Math.max(0, Math.min(1, 1 - (current.condensingEndsAtMs - nowMs) / current.timing.condensingMs)),
        lastAdvancedAtMs: nowMs,
      },
      applyState: null,
      anchorCompleted: false,
    };
  }

  if (!current.activeAnchor && current.queuedAnchors.length > 0) {
    const firstQueued = current.queuedAnchors[0];
    const sharedDurationMs = anchorDurationMs(
      current.queuedAnchors.length,
      firstQueued,
      current.visualCheckpointId,
      current.timing,
    );
    const normalizedQueue = current.queuedAnchors.map((anchor) => (
      anchor.durationMs > 0 ? anchor : { ...anchor, durationMs: sharedDurationMs }
    ));
    const [first, ...rest] = normalizedQueue;
    const activeAnchor = { ...first, startedAtMs: nowMs };
    next = {
      ...current,
      phase: "attracting",
      activeAnchor,
      queuedAnchors: rest,
      visualCheckpointId: activeAnchor.checkpointId,
      playbackProgress: 0,
      lastAppliedSequence: activeAnchor.state.sequence,
      lastAdvancedAtMs: nowMs,
    };
    applyState = activeAnchor.state;
  } else if (current.activeAnchor) {
    const activeAnchor = current.activeAnchor;
    const playbackProgress = Math.max(
      0,
      Math.min(1, (nowMs - activeAnchor.startedAtMs) / Math.max(1, activeAnchor.durationMs)),
    );
    if (playbackProgress >= 1) {
      anchorCompleted = true;
      const queueEmpty = current.queuedAnchors.length === 0;
      next = {
        ...current,
        activeAnchor: null,
        playbackProgress: 1,
        phase: queueEmpty && current.authoritativeState.handoffReady
          ? "stabilizing"
          : queueEmpty
            ? phaseBeforeLayout(current.authoritativeState)
            : "attracting",
        convergenceStartedAtMs: current.convergenceStartedAtMs
          || (current.authoritativeState.handoffReady ? nowMs : 0),
        stabilizingEndsAtMs: queueEmpty && current.authoritativeState.handoffReady
          ? nowMs + current.timing.stabilizingMs
          : current.stabilizingEndsAtMs,
        visualReadyForHandoff: false,
        lastAdvancedAtMs: nowMs,
      };
    } else {
      next = {
        ...current,
        activeAnchor,
        playbackProgress,
        lastAdvancedAtMs: nowMs,
      };
    }
  } else {
    const awaitingHandoff = current.authoritativeState.handoffReady;
    const stabilizingEndsAtMs = awaitingHandoff
      ? current.stabilizingEndsAtMs || nowMs + current.timing.stabilizingMs
      : 0;
    const visualReadyForHandoff = awaitingHandoff
      && nowMs >= stabilizingEndsAtMs;
    next = {
      ...current,
      phase: awaitingHandoff ? "stabilizing" : phaseBeforeLayout(current.authoritativeState),
      stabilizingEndsAtMs,
      visualReadyForHandoff,
      playbackProgress: awaitingHandoff
        ? Math.max(0, Math.min(1, 1 - (stabilizingEndsAtMs - nowMs) / current.timing.stabilizingMs))
        : current.playbackProgress,
      lastAdvancedAtMs: nowMs,
    };
  }

  return { state: next, applyState, anchorCompleted };
}

export function skipGalaxyBirthNarrative(
  current: GalaxyBirthNarrativeStateV1,
  nowMs: number,
  reason = "user-skip",
): GalaxyBirthNarrativeIngestResult {
  const state = directState(current.authoritativeState, nowMs, false, true, reason);
  state.timing = current.timing;
  state.phase = current.authoritativeState.handoffReady ? "stabilizing" : phaseBeforeLayout(current.authoritativeState);
  state.convergenceStartedAtMs = current.convergenceStartedAtMs || nowMs;
  return { state, applyState: current.authoritativeState, accepted: true };
}

export function completeGalaxyBirthNarrative(
  current: GalaxyBirthNarrativeStateV1,
  nowMs: number,
): GalaxyBirthNarrativeStateV2 {
  return {
    ...current,
    phase: "complete",
    playbackProgress: 1,
    convergenceCompletedAtMs: nowMs,
    visualReadyForHandoff: true,
    lastAdvancedAtMs: nowMs,
  };
}

export function galaxyBirthNarrativeReadyForHandoff(state: GalaxyBirthNarrativeStateV1) {
  return state.authoritativeState.handoffReady
    && state.activeAnchor === null
    && state.queuedAnchors.length === 0
    && state.visualCheckpointId >= state.authoritativeCheckpointId
    && state.visualReadyForHandoff;
}
