import { useEffect, useRef, useState } from "react";
import type { DocumentParseSnapshot, DocumentReaderManifest, DocumentReaderService,
  DocumentReaderTarget } from "../lib/documentReaderContract";
import { createNativeTextPreparationOwner, documentRenderIdentity,
  type NativeTextPreparationState } from "../lib/documentNativeTextPreparation";

export function useDocumentNativeTextPreparation(input: {
  enabled: boolean; active?: boolean; ownerKey?: string; target: DocumentReaderTarget;
  manifest?: DocumentReaderManifest; service: DocumentReaderService;
  onPrepared: (manifest: DocumentReaderManifest, snapshot: DocumentParseSnapshot) => void;
}) {
  const [state, setState] = useState<NativeTextPreparationState>({ state: "idle" });
  const latest = useRef(input); latest.current = input;
  const owner = useRef<ReturnType<typeof createNativeTextPreparationOwner> | undefined>(undefined);
  const pendingStart = useRef(false);
  const identity = documentRenderIdentity(input.target, input.manifest);
  useEffect(() => {
    setState({ state: "idle" });
    const current = latest.current;
    if (!current.enabled || !current.manifest) return;
    const ownerKey = current.ownerKey, service = current.service, fileIdentity = identity;
    // Fence callbacks at render time too, before passive effect cleanup runs.
    const isCurrent = () => latest.current.enabled && latest.current.active !== false && latest.current.ownerKey === ownerKey
      && latest.current.service === service
      && documentRenderIdentity(latest.current.target, latest.current.manifest) === fileIdentity;
    const owned = createNativeTextPreparationOwner({ service: current.service,
      target: { ...current.target, versionId: current.manifest.documentVersionId }, manifest: current.manifest,
      onState: (value) => { if (isCurrent()) setState(value); },
      onPrepared: (manifest, snapshot) => { if (isCurrent()) latest.current.onPrepared(manifest, snapshot); } });
    owner.current = owned;
    pendingStart.current = current.active === false;
    if (!pendingStart.current) owned.start();
    return () => { owned.dispose(); if (owner.current === owned) {
      owner.current = undefined; pendingStart.current = false;
    } };
  }, [identity, input.enabled, input.ownerKey, input.service]);
  useEffect(() => {
    if (input.active !== false) {
      if (pendingStart.current) { pendingStart.current = false; owner.current?.start(); }
    } else if (!pendingStart.current && state.state === "preparing") {
      owner.current?.stop();
      setState({ state: "cancelled", message: "阅读工具已收起；可手动重试文字准备。" });
    }
  }, [input.active, identity, input.enabled, input.ownerKey, input.service, state.state]);
  return { ...state, stop: () => { pendingStart.current = false; owner.current?.stop(); },
    retry: () => { if (latest.current.active !== false) { pendingStart.current = false; owner.current?.start(true); } } };
}
