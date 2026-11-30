export type GalaxyDetailedVisualTarget = {
  paperId?: string;
  canonicalId?: string;
  hotspotId: string;
};

export type GalaxyDetailedVisualRequest = GalaxyDetailedVisualTarget & {
  requestSequence: number;
};

export function nextGalaxyDetailedVisualRequest(
  previous: GalaxyDetailedVisualRequest | null,
  target: GalaxyDetailedVisualTarget,
): GalaxyDetailedVisualRequest {
  return {
    ...target,
    requestSequence: (previous?.requestSequence ?? 0) + 1,
  };
}

export function isGalaxyDetailedVisualRequestCurrent(
  current: GalaxyDetailedVisualRequest | null,
  candidate: GalaxyDetailedVisualRequest | null,
): boolean {
  if (!current || !candidate) return false;
  return current.requestSequence === candidate.requestSequence
    && current.hotspotId === candidate.hotspotId
    && (current.paperId ?? "") === (candidate.paperId ?? "")
    && (current.canonicalId ?? "") === (candidate.canonicalId ?? "");
}

export function isGalaxyDetailedAssetGenerationCurrent(
  currentGeneration: number,
  completionGeneration: number,
  disposed: boolean,
): boolean {
  return !disposed && currentGeneration === completionGeneration;
}
