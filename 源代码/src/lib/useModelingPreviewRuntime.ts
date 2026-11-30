import { useEffect, useState } from "react";

import {
  getSemanticModelingPreview,
  isDesktopRuntime,
  listenSemanticModelingPreview,
} from "./desktop";
import {
  createModelingPreviewRuntimeController,
  type ModelingPreviewRuntimeController,
  type ModelingPreviewRuntimeState,
} from "./modelingPreviewRuntime";

export type UseModelingPreviewRuntimeOptions = {
  databaseDir?: string;
  projectId?: string;
  enabled?: boolean;
};

export type UseModelingPreviewRuntimeResult = ModelingPreviewRuntimeState & {
  enabled: boolean;
};

type RuntimeLease = {
  controller: ModelingPreviewRuntimeController;
  consumers: number;
  disposeTimer?: ReturnType<typeof setTimeout>;
};

const runtimeLeases = new Map<string, RuntimeLease>();

function normalizeDatabaseIdentity(databaseDir: string) {
  return databaseDir.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLocaleLowerCase("en-US");
}

export function modelingPreviewRuntimeScopeKey(databaseDir: string, projectId: string) {
  return JSON.stringify([normalizeDatabaseIdentity(databaseDir), projectId.trim()]);
}

function disabledState(scopeKey = ""): UseModelingPreviewRuntimeResult {
  return {
    enabled: false,
    scopeKey,
    snapshot: null,
    recoveryState: "disposed",
    recoveredFromBackend: false,
    updateMeta: null,
    recoveryCount: 0,
    eventCount: 0,
    listenerActive: false,
    lastEventKind: null,
    lastUpdateSource: null,
  };
}

function acquireRuntime(databaseDir: string, projectId: string, scopeKey: string) {
  let lease = runtimeLeases.get(scopeKey);
  if (!lease) {
    lease = {
      controller: createModelingPreviewRuntimeController({
        databaseDir,
        projectId,
        scopeKey,
      }, {
        querySnapshot: getSemanticModelingPreview,
        listen: listenSemanticModelingPreview,
      }),
      consumers: 0,
    };
    runtimeLeases.set(scopeKey, lease);
  }
  if (lease.disposeTimer) clearTimeout(lease.disposeTimer);
  lease.disposeTimer = undefined;
  lease.consumers += 1;
  lease.controller.start();
  return lease;
}

function releaseRuntime(scopeKey: string, lease: RuntimeLease) {
  lease.consumers = Math.max(0, lease.consumers - 1);
  if (lease.consumers > 0 || lease.disposeTimer) return;
  // Defer disposal through the StrictMode cleanup/remount window. A remount in
  // the same turn reacquires this lease without creating a second listener.
  lease.disposeTimer = setTimeout(() => {
    lease.disposeTimer = undefined;
    if (lease.consumers > 0 || runtimeLeases.get(scopeKey) !== lease) return;
    lease.controller.dispose();
    runtimeLeases.delete(scopeKey);
  }, 0);
}

export function useModelingPreviewRuntime({
  databaseDir,
  projectId,
  enabled = true,
}: UseModelingPreviewRuntimeOptions): UseModelingPreviewRuntimeResult {
  const normalizedDatabaseDir = databaseDir?.trim() ?? "";
  const normalizedProjectId = projectId?.trim() ?? "";
  const scopeKey = normalizedDatabaseDir && normalizedProjectId
    ? modelingPreviewRuntimeScopeKey(normalizedDatabaseDir, normalizedProjectId)
    : "";
  const active = enabled
    && Boolean(scopeKey)
    && isDesktopRuntime();
  const [runtimeState, setRuntimeState] = useState<UseModelingPreviewRuntimeResult>(() => (
    active ? { ...disabledState(scopeKey), enabled: true, recoveryState: "subscribing" } : disabledState(scopeKey)
  ));

  useEffect(() => {
    if (!active) {
      setRuntimeState(disabledState(scopeKey));
      return undefined;
    }
    const lease = acquireRuntime(normalizedDatabaseDir, normalizedProjectId, scopeKey);
    const unsubscribe = lease.controller.subscribe((state) => {
      setRuntimeState({ ...state, enabled: true });
    });
    return () => {
      unsubscribe();
      releaseRuntime(scopeKey, lease);
    };
  }, [active, normalizedDatabaseDir, normalizedProjectId, scopeKey]);

  return runtimeState;
}
